#include "PluginProcessor.h"
#include "PluginEditor.h"
#include <cmath>
#include <memory>
#include <string>
#include <vector>

namespace {
  constexpr std::array<float, 12> kEqFreqs = {
    32.f, 64.f, 125.f, 250.f, 500.f, 1000.f, 2000.f, 4000.f, 6000.f, 8000.f, 12000.f, 16000.f
  };
}

TheCEOAudioProcessor::TheCEOAudioProcessor()
  : AudioProcessor(BusesProperties()
      .withInput("Input", juce::AudioChannelSet::stereo(), true)
      .withOutput("Output", juce::AudioChannelSet::stereo(), true)),
    apvts(*this, nullptr, "CEO_STATE", createParameterLayout())
{}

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

  // Output
  params.push_back(std::make_unique<juce::AudioParameterBool>("output_on", "Output On", true));
  params.push_back(std::make_unique<juce::AudioParameterBool>("output_bypass", "Output Bypass", false));
  params.push_back(std::make_unique<juce::AudioParameterFloat>("output_master", "Output Master", -60.0f, 12.0f, 0.00f));
  params.push_back(std::make_unique<juce::AudioParameterFloat>("output_pan", "Output Balance", -100.0f, 100.0f, 0.00f));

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

void TheCEOAudioProcessor::prepareToPlay(double sampleRate, int samplesPerBlock) {
  currentSampleRate = sampleRate;
  juce::dsp::ProcessSpec spec {
    sampleRate,
    static_cast<juce::uint32>(samplesPerBlock),
    static_cast<juce::uint32>(getTotalNumOutputChannels())
  };
  inputGain.prepare(spec);
  outputGain.prepare(spec);
  comp1.prepare(spec);
  comp2.prepare(spec);
  limiter.prepare(spec);
  noiseGate.prepare(spec);
  resonantFilter.prepare(spec);
  reverb.prepare(spec);
  delayLine.prepare(spec);
  echoLine.prepare(spec);
  for (auto& band : eqBands) band.prepare(spec);
}

void TheCEOAudioProcessor::releaseResources() {}

bool TheCEOAudioProcessor::isBusesLayoutSupported(const BusesLayout& layouts) const {
  return layouts.getMainOutputChannelSet() == juce::AudioChannelSet::stereo();
}

void TheCEOAudioProcessor::processBlock(juce::AudioBuffer<float>& buffer, juce::MidiBuffer& midiMessages) {
  juce::ScopedNoDenormals noDenormals;
  juce::ignoreUnused(midiMessages);

  const int numSamples = buffer.getNumSamples();
  const int numCh = buffer.getNumChannels();

  // 1. Input Gain
  const bool inOn = *apvts.getRawParameterValue("input_on") > 0.5f;
  const bool inByp = *apvts.getRawParameterValue("input_bypass") > 0.5f;
  const float inDb = !inOn ? -96.0f : (inByp ? 0.0f : (*apvts.getRawParameterValue("input_gain") + *apvts.getRawParameterValue("input_trim")));
  inputGain.setGainDecibels(inDb);

  juce::dsp::AudioBlock<float> block(buffer);
  juce::dsp::ProcessContextReplacing<float> context(block);
  inputGain.process(context);
  inputLevelDb.store(juce::Decibels::gainToDecibels(buffer.getRMSLevel(0, 0, numSamples), -60.0f));

  // 2. Comp 1 & Limiter
  if (*apvts.getRawParameterValue("comp1_on") > 0.5f && *apvts.getRawParameterValue("comp1_bypass") < 0.5f) {
    comp1.setThreshold(*apvts.getRawParameterValue("comp1_thresh"));
    comp1.setRatio(*apvts.getRawParameterValue("comp1_ratio"));
    comp1.setAttack(*apvts.getRawParameterValue("comp1_attack"));
    comp1.setRelease(140.0f);
    comp1.process(context);

    limiter.setThreshold(*apvts.getRawParameterValue("comp1_limiter"));
    limiter.setRelease(50.0f);
    limiter.process(context);
  }

  // 3. Comp II
  if (*apvts.getRawParameterValue("comp2_on") > 0.5f) {
    comp2.setThreshold(*apvts.getRawParameterValue("comp2_thresh"));
    comp2.setRatio(*apvts.getRawParameterValue("comp2_ratio"));
    comp2.setAttack(10.0f);
    comp2.setRelease(180.0f);
    comp2.process(context);
  }

  // 4. 12-Channel Equalizer
  if (*apvts.getRawParameterValue("eq_on") > 0.5f && *apvts.getRawParameterValue("eq_bypass") < 0.5f) {
    for (size_t i = 0; i < 12; ++i) {
      const float gainDb = *apvts.getRawParameterValue("eq_band_" + std::to_string(i));
      const float gainLinear = juce::Decibels::decibelsToGain(gainDb);
      *eqBands[i].state = *juce::dsp::IIR::Coefficients<float>::makePeakFilter(currentSampleRate, kEqFreqs[i], 1.45f, gainLinear);
      eqBands[i].process(context);
    }
  }

  // 5. Resonant Filter
  if (*apvts.getRawParameterValue("filter_on") > 0.5f) {
    resonantFilter.setCutoffFrequency(*apvts.getRawParameterValue("filter_cutoff"));
    resonantFilter.setResonance(*apvts.getRawParameterValue("filter_resonance"));
    resonantFilter.process(context);
  }

  // 6. Tube Amplifier Stage
  if (*apvts.getRawParameterValue("amp_on") > 0.5f && *apvts.getRawParameterValue("amp_bypass") < 0.5f) {
    const float drive = 1.0f + (*apvts.getRawParameterValue("amp_drive") / 100.0f) * 6.0f;
    const float bias = (*apvts.getRawParameterValue("amp_bias") / 100.0f) * 0.25f;
    for (int ch = 0; ch < numCh; ++ch) {
      float* data = buffer.getWritePointer(ch);
      for (int s = 0; s < numSamples; ++s) {
        data[s] = std::tanh((data[s] + bias) * drive) / std::sqrt(drive);
      }
    }
  }
  ampVuDb.store(juce::jlimit(-20.0f, 3.0f, juce::Decibels::gainToDecibels(buffer.getRMSLevel(0, 0, numSamples), -60.0f) + 12.0f));

  // 7. Exciter & Noise Gate
  if (*apvts.getRawParameterValue("exciter_on") > 0.5f && *apvts.getRawParameterValue("exciter_bypass") < 0.5f) {
    noiseGate.setThreshold(*apvts.getRawParameterValue("exciter_gate"));
    noiseGate.setRatio(10.0f);
    noiseGate.setAttack(5.0f);
    noiseGate.setRelease(80.0f);
    noiseGate.process(context);
  }

  // 8. Delay
  if (*apvts.getRawParameterValue("delay_on") > 0.5f) {
    const float delaySamples = (*apvts.getRawParameterValue("delay_time") / 1000.0f) * static_cast<float>(currentSampleRate);
    const float fb = *apvts.getRawParameterValue("delay_feedback") / 100.0f;
    const float mix = *apvts.getRawParameterValue("delay_mix") / 100.0f;
    for (int ch = 0; ch < numCh; ++ch) {
      float* data = buffer.getWritePointer(ch);
      for (int s = 0; s < numSamples; ++s) {
        const float delayed = delayLine.popSample(ch, delaySamples);
        delayLine.pushSample(ch, data[s] + delayed * fb);
        data[s] = data[s] + delayed * mix;
      }
    }
  }

  // 9. Tape Echo
  if (*apvts.getRawParameterValue("echo_on") > 0.5f) {
    const float echoSamples = (*apvts.getRawParameterValue("echo_time") / 1000.0f) * static_cast<float>(currentSampleRate);
    const float repeats = *apvts.getRawParameterValue("echo_repeats") / 100.0f;
    const float mix = *apvts.getRawParameterValue("echo_mix") / 100.0f;
    for (int ch = 0; ch < numCh; ++ch) {
      float* data = buffer.getWritePointer(ch);
      for (int s = 0; s < numSamples; ++s) {
        const float echoed = echoLine.popSample(ch, echoSamples);
        echoLine.pushSample(ch, data[s] + echoed * repeats);
        data[s] = data[s] + echoed * mix;
      }
    }
  }

  // 10. Convolution/Algorithmic Reverb
  if (*apvts.getRawParameterValue("reverb_on") > 0.5f) {
    juce::dsp::Reverb::Parameters rp;
    rp.roomSize = juce::jlimit(0.1f, 0.98f, *apvts.getRawParameterValue("reverb_size") / 4.5f);
    rp.wetLevel = *apvts.getRawParameterValue("reverb_mix") / 100.0f;
    rp.dryLevel = 1.0f - rp.wetLevel * 0.35f;
    reverb.setParameters(rp);
    reverb.process(context);
  }

  // 11. Master Output
  const bool outOn = *apvts.getRawParameterValue("output_on") > 0.5f;
  const bool outByp = *apvts.getRawParameterValue("output_bypass") > 0.5f;
  const float outDb = !outOn ? -96.0f : (outByp ? 0.0f : *apvts.getRawParameterValue("output_master"));
  outputGain.setGainDecibels(outDb);
  outputGain.process(context);
  outputLevelDb.store(juce::Decibels::gainToDecibels(buffer.getRMSLevel(0, 0, numSamples), -60.0f));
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
