#include "PluginProcessor.h"
#include "PluginEditor.h"
#include <algorithm>
#include <cmath>
#include <cstring>
#include <memory>
#include <vector>

namespace {
  constexpr std::array<float, 12> kEqFreqs = {
    32.f, 64.f, 125.f, 250.f, 500.f, 1000.f, 2000.f, 4000.f, 6000.f, 8000.f, 12000.f, 16000.f
  };

  float measureBufferRmsDb(const juce::AudioBuffer<float>& buf, int numSamples) noexcept {
    const int numCh = buf.getNumChannels();
    if (numCh <= 0 || numSamples <= 0) return -60.0f;
    float maxRms = 0.0f;
    for (int ch = 0; ch < numCh; ++ch) {
      maxRms = juce::jmax(maxRms, buf.getRMSLevel(ch, 0, numSamples));
    }
    return juce::jlimit(-60.0f, 6.0f, juce::Decibels::gainToDecibels(maxRms, -60.0f));
  }

  float measureBufferPeakDb(const juce::AudioBuffer<float>& buf, int numSamples) noexcept {
    const int numCh = buf.getNumChannels();
    if (numCh <= 0 || numSamples <= 0) return -60.0f;
    float maxPk = 0.0f;
    for (int ch = 0; ch < numCh; ++ch) {
      maxPk = juce::jmax(maxPk, buf.getMagnitude(ch, 0, numSamples));
    }
    return juce::jlimit(-60.0f, 6.0f, juce::Decibels::gainToDecibels(maxPk, -60.0f));
  }
}

TheCEOAudioProcessor::TheCEOAudioProcessor()
  : AudioProcessor(BusesProperties()
      .withInput("Input", juce::AudioChannelSet::stereo(), true)
      .withOutput("Output", juce::AudioChannelSet::stereo(), true)),
    juce::Thread("TheCEORecWriter"),
    apvts(*this, nullptr, "CEO_STATE", createParameterLayout()),
    recRingL(kRecFifoSize, 0.0f),
    recRingR(kRecFifoSize, 0.0f),
    recDrainL(4096, 0.0f),
    recDrainR(4096, 0.0f)
{
  for (auto& s : eqScopeRing)  s.store(0.0f, std::memory_order_relaxed);
  for (auto& s : outScopeRing) s.store(0.0f, std::memory_order_relaxed);
  cacheParameterPointers();
}

TheCEOAudioProcessor::~TheCEOAudioProcessor() {
  stopRecording();
  stopThread(1000);
}

void TheCEOAudioProcessor::cacheParameterPointers() {
  pInputOn      = apvts.getRawParameterValue("input_on");
  pInputBypass  = apvts.getRawParameterValue("input_bypass");
  pInputGain    = apvts.getRawParameterValue("input_gain");
  pInputTrim    = apvts.getRawParameterValue("input_trim");

  pComp1On      = apvts.getRawParameterValue("comp1_on");
  pComp1Bypass  = apvts.getRawParameterValue("comp1_bypass");
  pComp1Thresh  = apvts.getRawParameterValue("comp1_thresh");
  pComp1Ratio   = apvts.getRawParameterValue("comp1_ratio");
  pComp1Limiter = apvts.getRawParameterValue("comp1_limiter");
  pComp1Attack  = apvts.getRawParameterValue("comp1_attack");

  pEqOn         = apvts.getRawParameterValue("eq_on");
  pEqBypass     = apvts.getRawParameterValue("eq_bypass");
  for (size_t i = 0; i < 12; ++i) {
    pEqBand[i] = apvts.getRawParameterValue("eq_band_" + std::to_string(i));
  }

  pAmpOn        = apvts.getRawParameterValue("amp_on");
  pAmpBypass    = apvts.getRawParameterValue("amp_bypass");
  pAmpDrive     = apvts.getRawParameterValue("amp_drive");
  pAmpBias      = apvts.getRawParameterValue("amp_bias");

  pExciterOn        = apvts.getRawParameterValue("exciter_on");
  pExciterBypass    = apvts.getRawParameterValue("exciter_bypass");
  pExciterHarmonics = apvts.getRawParameterValue("exciter_harmonics");
  pExciterFreq      = apvts.getRawParameterValue("exciter_freq");
  pExciterGate      = apvts.getRawParameterValue("exciter_gate");

  pOutputOn      = apvts.getRawParameterValue("output_on");
  pOutputBypass  = apvts.getRawParameterValue("output_bypass");
  pOutputMaster  = apvts.getRawParameterValue("output_master");
  pOutputPan     = apvts.getRawParameterValue("output_pan");
  pAntiAliasMode = apvts.getRawParameterValue("anti_alias_mode");

  pAdsrOn       = apvts.getRawParameterValue("adsr_on");

  pComp2On      = apvts.getRawParameterValue("comp2_on");
  pComp2Thresh  = apvts.getRawParameterValue("comp2_thresh");
  pComp2Ratio   = apvts.getRawParameterValue("comp2_ratio");
  pComp2Mix     = apvts.getRawParameterValue("comp2_mix");
  pComp2Makeup  = apvts.getRawParameterValue("comp2_makeup");

  pFilterOn        = apvts.getRawParameterValue("filter_on");
  pFilterCutoff    = apvts.getRawParameterValue("filter_cutoff");
  pFilterResonance = apvts.getRawParameterValue("filter_resonance");

  pDelayOn       = apvts.getRawParameterValue("delay_on");
  pDelayTime     = apvts.getRawParameterValue("delay_time");
  pDelayFeedback = apvts.getRawParameterValue("delay_feedback");
  pDelayMix      = apvts.getRawParameterValue("delay_mix");

  pEchoOn      = apvts.getRawParameterValue("echo_on");
  pEchoTime    = apvts.getRawParameterValue("echo_time");
  pEchoRepeats = apvts.getRawParameterValue("echo_repeats");
  pEchoMix     = apvts.getRawParameterValue("echo_mix");

  pReverbOn   = apvts.getRawParameterValue("reverb_on");
  pReverbSize = apvts.getRawParameterValue("reverb_size");
  pReverbMix  = apvts.getRawParameterValue("reverb_mix");
}

juce::AudioProcessorValueTreeState::ParameterLayout TheCEOAudioProcessor::createParameterLayout() {
  std::vector<std::unique_ptr<juce::RangedAudioParameter>> params;

  // Input
  params.push_back(std::make_unique<juce::AudioParameterBool>("input_on", "Input On", true));
  params.push_back(std::make_unique<juce::AudioParameterBool>("input_bypass", "Input Bypass", false));
  params.push_back(std::make_unique<juce::AudioParameterFloat>("input_gain", "Input Gain", -24.0f, 24.0f, 0.00f));
  params.push_back(std::make_unique<juce::AudioParameterFloat>("input_trim", "Input Trim", -12.0f, 12.0f, 0.00f));

  // Compressor & Limiter
  params.push_back(std::make_unique<juce::AudioParameterBool>("comp1_on", "Comp 1 On", true));
  params.push_back(std::make_unique<juce::AudioParameterBool>("comp1_bypass", "Comp 1 Bypass", false));
  params.push_back(std::make_unique<juce::AudioParameterFloat>("comp1_thresh", "Comp 1 Threshold", -50.0f, 0.0f, -18.00f));
  params.push_back(std::make_unique<juce::AudioParameterFloat>("comp1_ratio", "Comp 1 Ratio", 1.0f, 20.0f, 4.00f));
  params.push_back(std::make_unique<juce::AudioParameterFloat>("comp1_limiter", "Limiter Ceiling", -12.0f, 0.0f, -1.00f));
  params.push_back(std::make_unique<juce::AudioParameterFloat>("comp1_attack", "Comp 1 Attack", 1.0f, 100.0f, 12.00f));

  // 12-Channel Equalizer
  params.push_back(std::make_unique<juce::AudioParameterBool>("eq_on", "EQ On", true));
  params.push_back(std::make_unique<juce::AudioParameterBool>("eq_bypass", "EQ Bypass", false));
    params.push_back(std::make_unique<juce::AudioParameterFloat>("eq_band_0", "EQ 32Hz", -12.0f, 12.0f, 1.50f));
    params.push_back(std::make_unique<juce::AudioParameterFloat>("eq_band_1", "EQ 64Hz", -12.0f, 12.0f, 2.00f));
    params.push_back(std::make_unique<juce::AudioParameterFloat>("eq_band_2", "EQ 125Hz", -12.0f, 12.0f, 0.50f));
    params.push_back(std::make_unique<juce::AudioParameterFloat>("eq_band_3", "EQ 250Hz", -12.0f, 12.0f, -1.00f));
    params.push_back(std::make_unique<juce::AudioParameterFloat>("eq_band_4", "EQ 500Hz", -12.0f, 12.0f, -0.50f));
    params.push_back(std::make_unique<juce::AudioParameterFloat>("eq_band_5", "EQ 1000Hz", -12.0f, 12.0f, 0.00f));
    params.push_back(std::make_unique<juce::AudioParameterFloat>("eq_band_6", "EQ 2000Hz", -12.0f, 12.0f, 1.00f));
    params.push_back(std::make_unique<juce::AudioParameterFloat>("eq_band_7", "EQ 4000Hz", -12.0f, 12.0f, 2.00f));
    params.push_back(std::make_unique<juce::AudioParameterFloat>("eq_band_8", "EQ 6000Hz", -12.0f, 12.0f, 1.50f));
    params.push_back(std::make_unique<juce::AudioParameterFloat>("eq_band_9", "EQ 8000Hz", -12.0f, 12.0f, 1.00f));
    params.push_back(std::make_unique<juce::AudioParameterFloat>("eq_band_10", "EQ 12000Hz", -12.0f, 12.0f, 2.00f));
    params.push_back(std::make_unique<juce::AudioParameterFloat>("eq_band_11", "EQ 16000Hz", -12.0f, 12.0f, 1.50f));

  // Amplifier
  params.push_back(std::make_unique<juce::AudioParameterBool>("amp_on", "Amp On", true));
  params.push_back(std::make_unique<juce::AudioParameterBool>("amp_bypass", "Amp Bypass", false));
  params.push_back(std::make_unique<juce::AudioParameterFloat>("amp_drive", "Amp Drive", 0.0f, 100.0f, 26.00f));
  params.push_back(std::make_unique<juce::AudioParameterFloat>("amp_bias", "Tube Bias", -50.0f, 50.0f, 8.00f));

  // Exciter + Noise Gate
  params.push_back(std::make_unique<juce::AudioParameterBool>("exciter_on", "Exciter On", true));
  params.push_back(std::make_unique<juce::AudioParameterBool>("exciter_bypass", "Exciter Bypass", false));
  params.push_back(std::make_unique<juce::AudioParameterFloat>("exciter_harmonics", "Exciter Harmonics", 0.0f, 100.0f, 32.00f));
  params.push_back(std::make_unique<juce::AudioParameterFloat>("exciter_freq", "Exciter Freq", 1500.0f, 10000.0f, 3800.00f));
  params.push_back(std::make_unique<juce::AudioParameterFloat>("exciter_gate", "Noise Gate", -70.0f, -10.0f, -62.00f));

  // Output + Anti-Aliasing
  params.push_back(std::make_unique<juce::AudioParameterBool>("output_on", "Output On", true));
  params.push_back(std::make_unique<juce::AudioParameterBool>("output_bypass", "Output Bypass", false));
  params.push_back(std::make_unique<juce::AudioParameterFloat>("output_master", "Output Master", -60.0f, 12.0f, 0.00f));
  params.push_back(std::make_unique<juce::AudioParameterFloat>("output_pan", "Output Balance", -100.0f, 100.0f, 0.00f));
  params.push_back(std::make_unique<juce::AudioParameterInt>("anti_alias_mode", "Anti-Alias Oversampling", 0, 2, 2));

  // FX: ADSR, Comp II, Filter, Delay, Echo, Reverb
  params.push_back(std::make_unique<juce::AudioParameterBool>("adsr_on", "ADSR On", false));
  params.push_back(std::make_unique<juce::AudioParameterFloat>("adsr_attack", "ADSR Attack", 5.0f, 800.0f, 35.00f));
  params.push_back(std::make_unique<juce::AudioParameterFloat>("adsr_decay", "ADSR Decay", 20.0f, 1500.0f, 280.00f));
  params.push_back(std::make_unique<juce::AudioParameterFloat>("adsr_sustain", "ADSR Sustain", 0.0f, 100.0f, 78.00f));
  params.push_back(std::make_unique<juce::AudioParameterFloat>("adsr_release", "ADSR Release", 20.0f, 2000.0f, 320.00f));

  params.push_back(std::make_unique<juce::AudioParameterBool>("comp2_on", "Comp II On", true));
  params.push_back(std::make_unique<juce::AudioParameterFloat>("comp2_thresh", "Comp II Thresh", -45.0f, 0.0f, -22.00f));
  params.push_back(std::make_unique<juce::AudioParameterFloat>("comp2_ratio", "Comp II Ratio", 1.5f, 12.0f, 3.00f));
  params.push_back(std::make_unique<juce::AudioParameterFloat>("comp2_mix", "Comp II Mix", 0.0f, 100.0f, 45.00f));
  params.push_back(std::make_unique<juce::AudioParameterFloat>("comp2_makeup", "Comp II Makeup", 0.0f, 18.0f, 3.00f));

  params.push_back(std::make_unique<juce::AudioParameterBool>("filter_on", "Filter On", false));
  params.push_back(std::make_unique<juce::AudioParameterFloat>("filter_cutoff", "Filter Cutoff", 40.0f, 18000.0f, 14500.00f));
  params.push_back(std::make_unique<juce::AudioParameterFloat>("filter_resonance", "Filter Resonance", 0.5f, 18.0f, 1.40f));

  params.push_back(std::make_unique<juce::AudioParameterBool>("delay_on", "Delay On", false));
  params.push_back(std::make_unique<juce::AudioParameterFloat>("delay_time", "Delay Time", 20.0f, 1000.0f, 280.00f));
  params.push_back(std::make_unique<juce::AudioParameterFloat>("delay_feedback", "Delay Feedback", 0.0f, 85.0f, 34.00f));
  params.push_back(std::make_unique<juce::AudioParameterFloat>("delay_mix", "Delay Mix", 0.0f, 100.0f, 25.00f));

  params.push_back(std::make_unique<juce::AudioParameterBool>("echo_on", "Echo On", false));
  params.push_back(std::make_unique<juce::AudioParameterFloat>("echo_time", "Echo Time", 60.0f, 1200.0f, 420.00f));
  params.push_back(std::make_unique<juce::AudioParameterFloat>("echo_repeats", "Echo Repeats", 0.0f, 88.0f, 42.00f));
  params.push_back(std::make_unique<juce::AudioParameterFloat>("echo_mix", "Echo Mix", 0.0f, 100.0f, 22.00f));

  params.push_back(std::make_unique<juce::AudioParameterBool>("reverb_on", "Reverb On", true));
  params.push_back(std::make_unique<juce::AudioParameterFloat>("reverb_size", "Reverb Size", 0.3f, 4.5f, 1.60f));
  params.push_back(std::make_unique<juce::AudioParameterFloat>("reverb_mix", "Reverb Mix", 0.0f, 100.0f, 18.00f));

  return { params.begin(), params.end() };
}

void TheCEOAudioProcessor::updateEqBandInPlace(size_t index, float gainDb) noexcept {
  if (index >= eqBands.size() || eqBands[index].state == nullptr) return;
  auto& coeffArray = eqBands[index].state->coefficients;
  if (coeffArray.size() < 5) return;

  const float maxSafeFreq = static_cast<float>(currentSampleRate * 0.45);
  const float freq = juce::jlimit(20.0f, maxSafeFreq, kEqFreqs[index]);
  const float gainLinear = juce::Decibels::decibelsToGain(gainDb);
  const float a = std::sqrt(juce::jmax(0.01f, gainLinear));
  const float omega = juce::MathConstants<float>::twoPi * freq / static_cast<float>(currentSampleRate);
  const float sinW = std::sin(omega);
  const float cosW = std::cos(omega);
  const float alpha = sinW / (2.0f * 1.45f);

  const float b0 = 1.0f + alpha * a;
  const float b1 = -2.0f * cosW;
  const float b2 = 1.0f - alpha * a;
  const float a0 = 1.0f + alpha / a;
  const float a1 = -2.0f * cosW;
  const float a2 = 1.0f - alpha / a;
  const float invA0 = 1.0f / a0;

  float* raw = coeffArray.getRawDataPointer();
  raw[0] = b0 * invA0;
  raw[1] = b1 * invA0;
  raw[2] = b2 * invA0;
  raw[3] = a1 * invA0;
  raw[4] = a2 * invA0;
}

bool TheCEOAudioProcessor::startRecording() {
  if (isRecording.load()) return true;

  auto downloads = juce::File::getSpecialLocation(juce::File::userHomeDirectory).getChildFile("Downloads");
  if (!downloads.isDirectory()) {
    downloads = juce::File::getSpecialLocation(juce::File::userMusicDirectory);
  }
  auto folder = downloads.getChildFile("The CEO Recordings");
  folder.createDirectory();

  const auto stamp = juce::Time::getCurrentTime().formatted("%Y%m%d_%H%M%S");
  auto targetFile = folder.getNonexistentChildFile("TheCEO_Master_" + stamp, ".wav");

  auto stream = std::make_unique<juce::FileOutputStream>(targetFile);
  if (!stream->openedOk()) return false;

  juce::WavAudioFormat wavFormat;
  const double sr = currentSampleRate > 1000.0 ? currentSampleRate : 44100.0;
  auto* rawWriter = wavFormat.createWriterFor(stream.get(), sr, 2, 24, {}, 0);
  if (rawWriter == nullptr) return false;
  stream.release();

  {
    const juce::ScopedLock sl(writerLock);
    activeWriter.reset(rawWriter);
    lastRecordedPath = targetFile.getFullPathName();
  }

  recFifo.reset();
  recordedFrames.store(0, std::memory_order_relaxed);
  isRecording.store(true, std::memory_order_release);

  if (!isThreadRunning()) {
    startThread();
  }
  return true;
}

juce::String TheCEOAudioProcessor::stopRecording() {
  if (!isRecording.exchange(false, std::memory_order_acq_rel)) {
    const juce::ScopedLock sl(writerLock);
    return lastRecordedPath;
  }

  stopThread(1500);
  drainRecordingFifo();

  const juce::ScopedLock sl(writerLock);
  activeWriter.reset();
  return lastRecordedPath;
}

double TheCEOAudioProcessor::getRecordedSeconds() const noexcept {
  const double sr = currentSampleRate > 1000.0 ? currentSampleRate : 44100.0;
  return static_cast<double>(recordedFrames.load(std::memory_order_relaxed)) / sr;
}

juce::String TheCEOAudioProcessor::getLastRecordedFileName() const {
  const juce::ScopedLock sl(writerLock);
  if (lastRecordedPath.isEmpty()) return {};
  return juce::File(lastRecordedPath).getFileName();
}

void TheCEOAudioProcessor::drainRecordingFifo() {
  const int avail = recFifo.getNumReady();
  if (avail <= 0) return;

  const int chunk = juce::jmin(avail, static_cast<int>(recDrainL.size()));
  const auto scope = recFifo.read(chunk);
  if (scope.blockSize1 > 0) {
    std::memcpy(recDrainL.data(), recRingL.data() + scope.startIndex1, static_cast<size_t>(scope.blockSize1) * sizeof(float));
    std::memcpy(recDrainR.data(), recRingR.data() + scope.startIndex1, static_cast<size_t>(scope.blockSize1) * sizeof(float));
  }
  if (scope.blockSize2 > 0) {
    std::memcpy(recDrainL.data() + scope.blockSize1, recRingL.data() + scope.startIndex2, static_cast<size_t>(scope.blockSize2) * sizeof(float));
    std::memcpy(recDrainR.data() + scope.blockSize1, recRingR.data() + scope.startIndex2, static_cast<size_t>(scope.blockSize2) * sizeof(float));
  }

  const int totalRead = scope.blockSize1 + scope.blockSize2;
  if (totalRead > 0) {
    const juce::ScopedLock sl(writerLock);
    if (activeWriter != nullptr) {
      const float* chans[2] = { recDrainL.data(), recDrainR.data() };
      activeWriter->writeFromFloatArrays(chans, 2, totalRead);
    }
  }
}

void TheCEOAudioProcessor::run() {
  while (!threadShouldExit()) {
    if (recFifo.getNumReady() > 0) {
      drainRecordingFifo();
    } else {
      wait(20);
    }
  }
  drainRecordingFifo();
}

void TheCEOAudioProcessor::prepareToPlay(double sampleRate, int samplesPerBlock) {
  currentSampleRate = sampleRate > 1000.0 ? sampleRate : 44100.0;
  const int safeBlock = juce::jmax(1, samplesPerBlock);
  const int safeCh = juce::jmax(1, getTotalNumOutputChannels());

  juce::dsp::ProcessSpec spec {
    currentSampleRate,
    static_cast<juce::uint32>(safeBlock),
    static_cast<juce::uint32>(safeCh)
  };

  inputGain.prepare(spec);
  outputGain.prepare(spec);
  inputGain.setRampDurationSeconds(0.015);
  outputGain.setRampDurationSeconds(0.015);
  inputGain.reset();
  outputGain.reset();

  comp1.prepare(spec);
  comp2.prepare(spec);
  limiter.prepare(spec);
  noiseGate.prepare(spec);
  comp1.reset();
  comp2.reset();
  limiter.reset();
  noiseGate.reset();

  resonantFilter.prepare(spec);
  resonantFilter.setType(juce::dsp::StateVariableTPTFilterType::lowpass);
  resonantFilter.reset();

  exciterHpf.prepare(spec);
  exciterHpf.setType(juce::dsp::StateVariableTPTFilterType::highpass);
  exciterHpf.reset();

  reverb.prepare(spec);
  reverb.reset();

  delayLine.prepare(spec);
  echoLine.prepare(spec);
  const int maxDelaySamp = juce::jmax(48000, static_cast<int>(currentSampleRate * 2.5));
  delayLine.setMaximumDelayInSamples(maxDelaySamp);
  echoLine.setMaximumDelayInSamples(maxDelaySamp);
  delayLine.reset();
  echoLine.reset();

  const float maxSafeFreq = static_cast<float>(currentSampleRate * 0.45);
  for (size_t i = 0; i < eqBands.size(); ++i) {
    eqBands[i].prepare(spec);
    const float safeFreq = juce::jlimit(20.0f, maxSafeFreq, kEqFreqs[i]);
    *eqBands[i].state = *juce::dsp::IIR::Coefficients<float>::makePeakFilter(currentSampleRate, safeFreq, 1.45f, 1.0f);
    eqBands[i].reset();
    lastEqGainDb[i] = 0.0f;
    updateEqBandInPlace(i, pEqBand[i]->load());
    lastEqGainDb[i] = pEqBand[i]->load();
  }

  comp2DryBuffer.setSize(safeCh, safeBlock, false, true, true);
  exciterScratchBuffer.setSize(safeCh, safeBlock, false, true, true);

  osChannels = safeCh;
  osMaxBlockSize = juce::jmax(safeBlock, 2048);
  ampOs2x = std::make_unique<juce::dsp::Oversampling<float>>(
    static_cast<size_t>(safeCh), 1, juce::dsp::Oversampling<float>::filterHalfBandPolyphaseIIR, true, false);
  ampOs4x = std::make_unique<juce::dsp::Oversampling<float>>(
    static_cast<size_t>(safeCh), 2, juce::dsp::Oversampling<float>::filterHalfBandPolyphaseIIR, true, false);
  excOs2x = std::make_unique<juce::dsp::Oversampling<float>>(
    static_cast<size_t>(safeCh), 1, juce::dsp::Oversampling<float>::filterHalfBandPolyphaseIIR, true, false);
  excOs4x = std::make_unique<juce::dsp::Oversampling<float>>(
    static_cast<size_t>(safeCh), 2, juce::dsp::Oversampling<float>::filterHalfBandPolyphaseIIR, true, false);
  ampOs2x->initProcessing(static_cast<size_t>(osMaxBlockSize));
  ampOs4x->initProcessing(static_cast<size_t>(osMaxBlockSize));
  excOs2x->initProcessing(static_cast<size_t>(osMaxBlockSize));
  excOs4x->initProcessing(static_cast<size_t>(osMaxBlockSize));
  ampOs2x->reset();
  ampOs4x->reset();
  excOs2x->reset();
  excOs4x->reset();

  const float aaCornerHz = juce::jmin(20000.0f, static_cast<float>(currentSampleRate * 0.435));
  aaLpf1.prepare(spec);
  aaLpf2.prepare(spec);
  *aaLpf1.state = *juce::dsp::IIR::Coefficients<float>::makeLowPass(currentSampleRate, aaCornerHz, 0.5411961f);
  *aaLpf2.state = *juce::dsp::IIR::Coefficients<float>::makeLowPass(currentSampleRate, aaCornerHz, 1.3065630f);
  aaLpf1.reset();
  aaLpf2.reset();

  panSmoothed.reset(currentSampleRate, 0.02);
  ampMixSmoothed.reset(currentSampleRate, 0.02);
  ampDriveSmoothed.reset(currentSampleRate, 0.02);
  ampBiasSmoothed.reset(currentSampleRate, 0.02);
  comp2MixSmoothed.reset(currentSampleRate, 0.02);
  comp2MakeupSmoothed.reset(currentSampleRate, 0.02);
  exciterMixSmoothed.reset(currentSampleRate, 0.02);
  filterCutoffSmoothed.reset(currentSampleRate, 0.02);
  delaySampSmoothed.reset(currentSampleRate, 0.03);
  delayMixSmoothed.reset(currentSampleRate, 0.02);
  echoSampSmoothed.reset(currentSampleRate, 0.03);
  echoMixSmoothed.reset(currentSampleRate, 0.02);

  panSmoothed.setCurrentAndTargetValue(pOutputPan->load() / 100.0f);
  ampMixSmoothed.setCurrentAndTargetValue((pAmpOn->load() > 0.5f && pAmpBypass->load() < 0.5f) ? 1.0f : 0.0f);
  ampDriveSmoothed.setCurrentAndTargetValue(pAmpDrive->load());
  ampBiasSmoothed.setCurrentAndTargetValue(pAmpBias->load());
  comp2MixSmoothed.setCurrentAndTargetValue(pComp2On->load() > 0.5f ? pComp2Mix->load() / 100.0f : 0.0f);
  comp2MakeupSmoothed.setCurrentAndTargetValue(juce::Decibels::decibelsToGain(pComp2Makeup->load()));
  exciterMixSmoothed.setCurrentAndTargetValue((pExciterOn->load() > 0.5f && pExciterBypass->load() < 0.5f) ? (pExciterHarmonics->load() / 100.0f) * 0.45f : 0.0f);
  filterCutoffSmoothed.setCurrentAndTargetValue(juce::jlimit(20.0f, maxSafeFreq, pFilterCutoff->load()));
  delaySampSmoothed.setCurrentAndTargetValue(juce::jlimit(1.0f, static_cast<float>(maxDelaySamp - 1), (pDelayTime->load() / 1000.0f) * static_cast<float>(currentSampleRate)));
  delayMixSmoothed.setCurrentAndTargetValue(pDelayOn->load() > 0.5f ? pDelayMix->load() / 100.0f : 0.0f);
  echoSampSmoothed.setCurrentAndTargetValue(juce::jlimit(1.0f, static_cast<float>(maxDelaySamp - 1), (pEchoTime->load() / 1000.0f) * static_cast<float>(currentSampleRate)));
  echoMixSmoothed.setCurrentAndTargetValue(pEchoOn->load() > 0.5f ? pEchoMix->load() / 100.0f : 0.0f);

  lastReverbSize = -1.0f;
  lastReverbMix  = -1.0f;
  lastAaMode     = juce::jlimit(0, 2, static_cast<int>(std::lround(pAntiAliasMode->load())));
  aaWasActive    = lastAaMode > 0;
  filterWasActive = pFilterOn->load() > 0.5f;
  delayWasActive = pDelayOn->load() > 0.5f;
  echoWasActive  = pEchoOn->load() > 0.5f;
}

void TheCEOAudioProcessor::releaseResources() {}

bool TheCEOAudioProcessor::isBusesLayoutSupported(const BusesLayout& layouts) const {
  const auto& mainOut = layouts.getMainOutputChannelSet();
  const auto& mainIn  = layouts.getMainInputChannelSet();
  if (mainOut != juce::AudioChannelSet::mono() && mainOut != juce::AudioChannelSet::stereo())
    return false;
  return mainIn == mainOut;
}

void TheCEOAudioProcessor::copyLatestScopes(float* eqDest, float* outDest, int numSamples) const noexcept {
  const int count = juce::jlimit(1, kScopeSize, numSamples);
  const uint32_t eqHead  = eqScopeWritePos.load(std::memory_order_acquire);
  const uint32_t outHead = outScopeWritePos.load(std::memory_order_acquire);
  for (int i = 0; i < count; ++i) {
    const uint32_t eqIdx  = (eqHead  - static_cast<uint32_t>(count - i)) & static_cast<uint32_t>(kScopeSize - 1);
    const uint32_t outIdx = (outHead - static_cast<uint32_t>(count - i)) & static_cast<uint32_t>(kScopeSize - 1);
    eqDest[i]  = eqScopeRing[eqIdx].load(std::memory_order_relaxed);
    outDest[i] = outScopeRing[outIdx].load(std::memory_order_relaxed);
  }
}

void TheCEOAudioProcessor::processBlock(juce::AudioBuffer<float>& buffer, juce::MidiBuffer& midiMessages) {
  juce::ScopedNoDenormals noDenormals;
  juce::ignoreUnused(midiMessages);

  const int numSamples = buffer.getNumSamples();
  const int numCh = buffer.getNumChannels();
  if (numSamples <= 0 || numCh <= 0) return;

  if (comp2DryBuffer.getNumChannels() < numCh || comp2DryBuffer.getNumSamples() < numSamples) {
    comp2DryBuffer.setSize(numCh, numSamples, false, false, true);
  }
  if (exciterScratchBuffer.getNumChannels() < numCh || exciterScratchBuffer.getNumSamples() < numSamples) {
    exciterScratchBuffer.setSize(numCh, numSamples, false, false, true);
  }

  auto calcRmsDb = [&](const juce::AudioBuffer<float>& b) noexcept -> float {
    float maxR = 0.0f;
    for (int ch = 0; ch < b.getNumChannels(); ++ch) maxR = juce::jmax(maxR, b.getRMSLevel(ch, 0, numSamples));
    return juce::jlimit(-60.0f, 6.0f, juce::Decibels::gainToDecibels(maxR, -60.0f));
  };
  auto calcPkDb = [&](const juce::AudioBuffer<float>& b) noexcept -> float {
    float maxP = 0.0f;
    for (int ch = 0; ch < b.getNumChannels(); ++ch) maxP = juce::jmax(maxP, b.getMagnitude(ch, 0, numSamples));
    return juce::jlimit(-60.0f, 6.0f, juce::Decibels::gainToDecibels(maxP, -60.0f));
  };

  // 1. Input Gain
  const bool inOn  = pInputOn->load() > 0.5f;
  const bool inByp = pInputBypass->load() > 0.5f;
  const float inDb = !inOn ? -96.0f : (inByp ? 0.0f : (pInputGain->load() + pInputTrim->load()));
  inputGain.setGainDecibels(inDb);

  juce::dsp::AudioBlock<float> block(buffer);
  juce::dsp::ProcessContextReplacing<float> context(block);
  inputGain.process(context);

  const float inRmsDb = calcRmsDb(buffer);
  meterInputDb.store(inRmsDb, std::memory_order_relaxed);
  meterAdsrDb.store(inRmsDb, std::memory_order_relaxed);

  // 2. Comp 1 & Limiter
  const float preComp1Db = inRmsDb;
  if (pComp1On->load() > 0.5f && pComp1Bypass->load() < 0.5f) {
    comp1.setThreshold(pComp1Thresh->load());
    comp1.setRatio(pComp1Ratio->load());
    comp1.setAttack(pComp1Attack->load());
    comp1.setRelease(140.0f);
    comp1.process(context);

    limiter.setThreshold(pComp1Limiter->load());
    limiter.setRelease(50.0f);
    limiter.process(context);
  }
  const float postComp1Db = calcRmsDb(buffer);
  meterComp1Db.store(postComp1Db, std::memory_order_relaxed);
  comp1RedDb.store(juce::jlimit(0.0f, 24.0f, preComp1Db - postComp1Db), std::memory_order_relaxed);

  // 3. Parallel Comp II
  const bool c2Active = pComp2On->load() > 0.5f;
  comp2MixSmoothed.setTargetValue(c2Active ? juce::jlimit(0.0f, 1.0f, pComp2Mix->load() / 100.0f) : 0.0f);
  comp2MakeupSmoothed.setTargetValue(juce::Decibels::decibelsToGain(pComp2Makeup->load()));

  const float preComp2Db = postComp1Db;
  if (c2Active || comp2MixSmoothed.isSmoothing()) {
    for (int ch = 0; ch < numCh; ++ch) {
      comp2DryBuffer.copyFrom(ch, 0, buffer, ch, 0, numSamples);
    }
    comp2.setThreshold(pComp2Thresh->load());
    comp2.setRatio(pComp2Ratio->load());
    comp2.setAttack(10.0f);
    comp2.setRelease(180.0f);
    comp2.process(context);

    for (int s = 0; s < numSamples; ++s) {
      const float mix = comp2MixSmoothed.getNextValue();
      const float mk  = comp2MakeupSmoothed.getNextValue();
      for (int ch = 0; ch < numCh; ++ch) {
        const float dry = comp2DryBuffer.getSample(ch, s);
        const float wet = buffer.getSample(ch, s) * mk;
        buffer.setSample(ch, s, dry * (1.0f - mix) + wet * mix);
      }
    }
  }
  const float postComp2Db = calcRmsDb(buffer);
  meterComp2Db.store(postComp2Db, std::memory_order_relaxed);
  comp2RedDb.store(c2Active ? juce::jlimit(0.0f, 24.0f, preComp2Db - postComp2Db) : 0.0f, std::memory_order_relaxed);

  // 4. 12-Channel Equalizer (zero audio-thread heap allocations)
  if (pEqOn->load() > 0.5f && pEqBypass->load() < 0.5f) {
    for (size_t i = 0; i < 12; ++i) {
      const float gainDb = pEqBand[i]->load();
      if (std::abs(gainDb - lastEqGainDb[i]) > 1e-3f) {
        updateEqBandInPlace(i, gainDb);
        lastEqGainDb[i] = gainDb;
      }
      eqBands[i].process(context);
    }
  }
  meterEqDb.store(calcRmsDb(buffer), std::memory_order_relaxed);

  {
    uint32_t pos = eqScopeWritePos.load(std::memory_order_relaxed);
    const float* ch0 = buffer.getReadPointer(0);
    const float* ch1 = numCh >= 2 ? buffer.getReadPointer(1) : ch0;
    for (int s = 0; s < numSamples; ++s) {
      const float mono = 0.5f * (ch0[s] + ch1[s]);
      eqScopeRing[pos & static_cast<uint32_t>(kScopeSize - 1)].store(mono, std::memory_order_relaxed);
      ++pos;
    }
    eqScopeWritePos.store(pos, std::memory_order_release);
  }

  // 5. Resonant Filter
  if (pFilterOn->load() > 0.5f) {
    filterWasActive = true;
    const float maxSafeCutoff = static_cast<float>(currentSampleRate * 0.45);
    filterCutoffSmoothed.setTargetValue(juce::jlimit(20.0f, maxSafeCutoff, pFilterCutoff->load()));
    resonantFilter.setCutoffFrequency(filterCutoffSmoothed.skip(numSamples));
    resonantFilter.setResonance(juce::jlimit(0.5f, 12.0f, pFilterResonance->load()));
    resonantFilter.process(context);
  } else if (filterWasActive) {
    resonantFilter.reset();
    filterWasActive = false;
  }
  meterFilterDb.store(calcRmsDb(buffer), std::memory_order_relaxed);

  // 6. Tube Amplifier Stage (DC-offset compensated + Polyphase Oversampling)
  const int aaMode = juce::jlimit(0, 2, static_cast<int>(std::lround(pAntiAliasMode->load())));
  if (aaMode != lastAaMode) {
    if (ampOs2x != nullptr) ampOs2x->reset();
    if (ampOs4x != nullptr) ampOs4x->reset();
    if (excOs2x != nullptr) excOs2x->reset();
    if (excOs4x != nullptr) excOs4x->reset();
    lastAaMode = aaMode;
  }

  const bool canOversample = (aaMode > 0 && numCh == osChannels && numSamples <= osMaxBlockSize);
  juce::dsp::Oversampling<float>* activeAmpOs = canOversample ? (aaMode == 2 ? ampOs4x.get() : ampOs2x.get()) : nullptr;
  juce::dsp::Oversampling<float>* activeExcOs = canOversample ? (aaMode == 2 ? excOs4x.get() : excOs2x.get()) : nullptr;

  const bool ampActive = pAmpOn->load() > 0.5f && pAmpBypass->load() < 0.5f;
  ampMixSmoothed.setTargetValue(ampActive ? 1.0f : 0.0f);
  ampDriveSmoothed.setTargetValue(pAmpDrive->load());
  ampBiasSmoothed.setTargetValue(pAmpBias->load());

  if (ampActive || ampMixSmoothed.isSmoothing()) {
    if (activeAmpOs != nullptr) {
      auto osBlock = activeAmpOs->processSamplesUp(block);
      const size_t factor = activeAmpOs->getOversamplingFactor();
      const size_t osSamples = osBlock.getNumSamples();
      for (int baseS = 0; baseS < numSamples; ++baseS) {
        const float mix   = ampMixSmoothed.getNextValue();
        const float drive = 1.0f + (ampDriveSmoothed.getNextValue() / 100.0f) * 6.0f;
        const float bias  = (ampBiasSmoothed.getNextValue() / 100.0f) * 0.25f;
        const float dcOffset = std::tanh(bias * drive);
        const float normInv  = 1.0f / std::sqrt(drive);
        for (size_t sub = 0; sub < factor; ++sub) {
          const size_t osIdx = static_cast<size_t>(baseS) * factor + sub;
          if (osIdx >= osSamples) break;
          for (int ch = 0; ch < numCh; ++ch) {
            float* data = osBlock.getChannelPointer(static_cast<size_t>(ch));
            const float dry = data[osIdx];
            const float sat = (std::tanh((dry + bias) * drive) - dcOffset) * normInv;
            data[osIdx] = dry * (1.0f - mix) + sat * mix;
          }
        }
      }
      activeAmpOs->processSamplesDown(block);
    } else {
      for (int s = 0; s < numSamples; ++s) {
        const float mix   = ampMixSmoothed.getNextValue();
        const float drive = 1.0f + (ampDriveSmoothed.getNextValue() / 100.0f) * 6.0f;
        const float bias  = (ampBiasSmoothed.getNextValue() / 100.0f) * 0.25f;
        const float dcOffset = std::tanh(bias * drive);
        const float normInv  = 1.0f / std::sqrt(drive);
        for (int ch = 0; ch < numCh; ++ch) {
          float* data = buffer.getWritePointer(ch);
          const float dry = data[s];
          const float sat = (std::tanh((dry + bias) * drive) - dcOffset) * normInv;
          data[s] = dry * (1.0f - mix) + sat * mix;
        }
      }
    }
  }
  const float ampRmsDb = calcRmsDb(buffer);
  meterAmpDb.store(ampRmsDb, std::memory_order_relaxed);
  ampVuDb.store(juce::jlimit(-20.0f, 3.0f, ampRmsDb + 12.0f), std::memory_order_relaxed);

  // 7. Exciter Harmonics (Polyphase Oversampled) & Noise Gate
  const bool excActive = pExciterOn->load() > 0.5f && pExciterBypass->load() < 0.5f;
  exciterMixSmoothed.setTargetValue(excActive ? (pExciterHarmonics->load() / 100.0f) * 0.45f : 0.0f);

  if (excActive || exciterMixSmoothed.isSmoothing()) {
    for (int ch = 0; ch < numCh; ++ch) {
      exciterScratchBuffer.copyFrom(ch, 0, buffer, ch, 0, numSamples);
    }
    const float maxSafeFreq = static_cast<float>(currentSampleRate * 0.45);
    exciterHpf.setCutoffFrequency(juce::jlimit(1000.0f, maxSafeFreq, pExciterFreq->load()));
    exciterHpf.setResonance(0.707f);
    juce::dsp::AudioBlock<float> excBlock(exciterScratchBuffer.getArrayOfWritePointers(), static_cast<size_t>(numCh), static_cast<size_t>(numSamples));
    juce::dsp::ProcessContextReplacing<float> excCtx(excBlock);
    exciterHpf.process(excCtx);

    if (activeExcOs != nullptr) {
      auto osExcBlock = activeExcOs->processSamplesUp(excBlock);
      const size_t osExcSamples = osExcBlock.getNumSamples();
      for (int ch = 0; ch < numCh; ++ch) {
        float* excData = osExcBlock.getChannelPointer(static_cast<size_t>(ch));
        for (size_t s = 0; s < osExcSamples; ++s) {
          excData[s] = std::tanh(excData[s] * 3.5f);
        }
      }
      activeExcOs->processSamplesDown(excBlock);
      for (int s = 0; s < numSamples; ++s) {
        const float wetAmt = exciterMixSmoothed.getNextValue();
        for (int ch = 0; ch < numCh; ++ch) {
          buffer.addSample(ch, s, exciterScratchBuffer.getSample(ch, s) * wetAmt);
        }
      }
    } else {
      for (int s = 0; s < numSamples; ++s) {
        const float wetAmt = exciterMixSmoothed.getNextValue();
        for (int ch = 0; ch < numCh; ++ch) {
          const float hp = exciterScratchBuffer.getSample(ch, s);
          const float excSat = std::tanh(hp * 3.5f);
          buffer.addSample(ch, s, excSat * wetAmt);
        }
      }
    }

    if (excActive) {
      const float gateThresh = pExciterGate->load();
      const bool gateOpen = ampRmsDb >= gateThresh;
      gateOpenFlag.store(gateOpen, std::memory_order_relaxed);
      if (gateThresh > -69.5f) {
        noiseGate.setThreshold(gateThresh);
        noiseGate.setRatio(8.0f);
        noiseGate.setAttack(8.0f);
        noiseGate.setRelease(140.0f);
        noiseGate.process(context);
      }
    } else {
      gateOpenFlag.store(true, std::memory_order_relaxed);
    }
  } else {
    gateOpenFlag.store(true, std::memory_order_relaxed);
  }

  // 7b. Steep 4th-Order (24 dB/oct) Butterworth Anti-Aliasing LPF Reconstruction Stage
  if (aaMode > 0) {
    aaWasActive = true;
    aaLpf1.process(context);
    aaLpf2.process(context);
  } else if (aaWasActive) {
    aaLpf1.reset();
    aaLpf2.reset();
    aaWasActive = false;
  }
  meterExciterDb.store(calcRmsDb(buffer), std::memory_order_relaxed);

  // 8. Delay
  const bool delayActive = pDelayOn->load() > 0.5f;
  const float maxD = static_cast<float>(juce::jmax(1, delayLine.getMaximumDelayInSamples() - 1));
  delaySampSmoothed.setTargetValue(juce::jlimit(1.0f, maxD, (pDelayTime->load() / 1000.0f) * static_cast<float>(currentSampleRate)));
  delayMixSmoothed.setTargetValue(delayActive ? pDelayMix->load() / 100.0f : 0.0f);

  if (delayActive || delayMixSmoothed.isSmoothing()) {
    delayWasActive = true;
    const float fb = juce::jlimit(0.0f, 0.85f, pDelayFeedback->load() / 100.0f);
    for (int s = 0; s < numSamples; ++s) {
      const float dSamp = delaySampSmoothed.getNextValue();
      const float mix   = delayMixSmoothed.getNextValue();
      for (int ch = 0; ch < numCh; ++ch) {
        float* data = buffer.getWritePointer(ch);
        const float delayed = delayLine.popSample(ch, dSamp);
        delayLine.pushSample(ch, data[s] + delayed * fb);
        data[s] = data[s] + delayed * mix;
      }
    }
  } else if (delayWasActive) {
    delayLine.reset();
    delayWasActive = false;
  }
  meterDelayDb.store(calcRmsDb(buffer), std::memory_order_relaxed);

  // 9. Tape Echo
  const bool echoActive = pEchoOn->load() > 0.5f;
  const float maxE = static_cast<float>(juce::jmax(1, echoLine.getMaximumDelayInSamples() - 1));
  echoSampSmoothed.setTargetValue(juce::jlimit(1.0f, maxE, (pEchoTime->load() / 1000.0f) * static_cast<float>(currentSampleRate)));
  echoMixSmoothed.setTargetValue(echoActive ? pEchoMix->load() / 100.0f : 0.0f);

  if (echoActive || echoMixSmoothed.isSmoothing()) {
    echoWasActive = true;
    const float repeats = juce::jlimit(0.0f, 0.88f, pEchoRepeats->load() / 100.0f);
    for (int s = 0; s < numSamples; ++s) {
      const float eSamp = echoSampSmoothed.getNextValue();
      const float mix   = echoMixSmoothed.getNextValue();
      for (int ch = 0; ch < numCh; ++ch) {
        float* data = buffer.getWritePointer(ch);
        const float echoed = echoLine.popSample(ch, eSamp);
        echoLine.pushSample(ch, data[s] + echoed * repeats);
        data[s] = data[s] + echoed * mix;
      }
    }
  } else if (echoWasActive) {
    echoLine.reset();
    echoWasActive = false;
  }
  meterEchoDb.store(calcRmsDb(buffer), std::memory_order_relaxed);

  // 10. Reverb
  if (pReverbOn->load() > 0.5f) {
    const float roomSize = juce::jlimit(0.1f, 0.98f, pReverbSize->load() / 4.5f);
    const float wetMix   = juce::jlimit(0.0f, 1.0f, pReverbMix->load() / 100.0f);
    if (std::abs(roomSize - lastReverbSize) > 0.002f || std::abs(wetMix - lastReverbMix) > 0.002f) {
      juce::dsp::Reverb::Parameters rp;
      rp.roomSize = roomSize;
      rp.wetLevel = wetMix;
      rp.dryLevel = 1.0f - wetMix * 0.35f;
      reverb.setParameters(rp);
      lastReverbSize = roomSize;
      lastReverbMix  = wetMix;
    }
    reverb.process(context);
  }
  meterReverbDb.store(calcRmsDb(buffer), std::memory_order_relaxed);

  // 11. Master Output, Smooth Balance, and Soft Clip / NaN Guard
  const bool outOn  = pOutputOn->load() > 0.5f;
  const bool outByp = pOutputBypass->load() > 0.5f;
  const float outDb = !outOn ? -96.0f : (outByp ? 0.0f : pOutputMaster->load());
  outputGain.setGainDecibels(outDb);
  outputGain.process(context);

  panSmoothed.setTargetValue((outOn && !outByp) ? (pOutputPan->load() / 100.0f) : 0.0f);
  if (numCh >= 2 && (std::abs(panSmoothed.getTargetValue()) > 1e-4f || panSmoothed.isSmoothing())) {
    float* left  = buffer.getWritePointer(0);
    float* right = buffer.getWritePointer(1);
    for (int s = 0; s < numSamples; ++s) {
      const float p = panSmoothed.getNextValue();
      left[s]  *= (p > 0.0f ? (1.0f - p) : 1.0f);
      right[s] *= (p < 0.0f ? (1.0f + p) : 1.0f);
    }
  } else {
    panSmoothed.skip(numSamples);
  }

  for (int ch = 0; ch < numCh; ++ch) {
    float* data = buffer.getWritePointer(ch);
    for (int s = 0; s < numSamples; ++s) {
      float x = data[s];
      if (!std::isfinite(x)) x = 0.0f;
      const float ax = std::abs(x);
      if (ax > 0.96f) {
        const float sign = x >= 0.0f ? 1.0f : -1.0f;
        x = sign * (0.96f + 0.039f * std::tanh((ax - 0.96f) * 20.0f));
      }
      data[s] = x;
    }
  }

  meterOutputDb.store(calcRmsDb(buffer), std::memory_order_relaxed);
  outputPeakDb.store(calcPkDb(buffer), std::memory_order_relaxed);

  {
    uint32_t pos = outScopeWritePos.load(std::memory_order_relaxed);
    const float* ch0 = buffer.getReadPointer(0);
    const float* ch1 = numCh >= 2 ? buffer.getReadPointer(1) : ch0;
    for (int s = 0; s < numSamples; ++s) {
      const float mono = 0.5f * (ch0[s] + ch1[s]);
      outScopeRing[pos & static_cast<uint32_t>(kScopeSize - 1)].store(mono, std::memory_order_relaxed);
      ++pos;
    }
    outScopeWritePos.store(pos, std::memory_order_release);
  }

  if (isRecording.load(std::memory_order_relaxed)) {
    const float* ch0 = buffer.getReadPointer(0);
    const float* ch1 = numCh >= 2 ? buffer.getReadPointer(1) : ch0;
    const auto scope = recFifo.write(numSamples);
    if (scope.blockSize1 > 0) {
      std::memcpy(recRingL.data() + scope.startIndex1, ch0, static_cast<size_t>(scope.blockSize1) * sizeof(float));
      std::memcpy(recRingR.data() + scope.startIndex1, ch1, static_cast<size_t>(scope.blockSize1) * sizeof(float));
    }
    if (scope.blockSize2 > 0) {
      std::memcpy(recRingL.data() + scope.startIndex2, ch0 + scope.blockSize1, static_cast<size_t>(scope.blockSize2) * sizeof(float));
      std::memcpy(recRingR.data() + scope.startIndex2, ch1 + scope.blockSize1, static_cast<size_t>(scope.blockSize2) * sizeof(float));
    }
    recordedFrames.fetch_add(static_cast<uint64_t>(scope.blockSize1 + scope.blockSize2), std::memory_order_relaxed);
  }
}

void TheCEOAudioProcessor::getStateInformation(juce::MemoryBlock& destData) {
  auto state = apvts.copyState();
  std::unique_ptr<juce::XmlElement> xml(state.createXml());
  copyXmlToBinary(*xml, destData);
}

void TheCEOAudioProcessor::setStateInformation(const void* data, int sizeInBytes) {
  std::unique_ptr<juce::XmlElement> xml(getXmlFromBinary(data, sizeInBytes));
  if (xml && xml->hasTagName(apvts.state.getType())) {
    apvts.replaceState(juce::ValueTree::fromXml(*xml));
  }
}

juce::AudioProcessorEditor* TheCEOAudioProcessor::createEditor() {
  return new TheCEOAudioProcessorEditor(*this);
}

juce::AudioProcessor* JUCE_CALLTYPE createPluginFilter() {
  return new TheCEOAudioProcessor();
}
