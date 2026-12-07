import { CeoRackState, EQ_FREQUENCIES } from '../types/dsp';
import { ZipFileEntry } from '../utils/zipBuilder';

export function generateVst3ProjectFiles(
  rack: CeoRackState,
  bpm: number
): ZipFileEntry[] {
  const eqBandDefs = EQ_FREQUENCIES.map(
    (freq, idx) =>
      `    params.push_back(std::make_unique<juce::AudioParameterFloat>("eq_band_${idx}", "EQ ${freq}Hz", -12.0f, 12.0f, ${rack.eq.bands[idx].toFixed(2)}f));`
  ).join('\n');

  const cmakeLists = `cmake_minimum_required(VERSION 3.22)
project(TheCEO VERSION 1.0.0)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

if(MSVC)
  add_compile_options(/utf-8 /MP)
  add_compile_definitions(NOMINMAX WIN32_LEAN_AND_MEAN _CRT_SECURE_NO_WARNINGS)
endif()

include(FetchContent)
FetchContent_Declare(
  JUCE
  GIT_REPOSITORY https://github.com/juce-framework/JUCE.git
  GIT_TAG 8.0.4
)
FetchContent_MakeAvailable(JUCE)

juce_add_plugin(TheCEO
  COMPANY_NAME "CEO Audio"
  IS_SYNTH FALSE
  NEEDS_MIDI_INPUT TRUE
  NEEDS_MIDI_OUTPUT FALSE
  IS_MIDI_EFFECT FALSE
  EDITOR_WANTS_KEYBOARD_FOCUS TRUE
  COPY_PLUGIN_AFTER_BUILD FALSE
  PLUGIN_MANUFACTURER_CODE CeoA
  PLUGIN_CODE Ceo1
  FORMATS VST3 Standalone
  PRODUCT_NAME "The CEO"
)

target_sources(TheCEO PRIVATE
  Source/PluginProcessor.cpp
  Source/PluginProcessor.h
  Source/PluginEditor.cpp
  Source/PluginEditor.h
)

target_compile_definitions(TheCEO PUBLIC
  JUCE_WEB_BROWSER=1
  JUCE_USE_CURL=0
  JUCE_VST3_CAN_REPLACE_VST2=0
)

if(WIN32)
  target_compile_definitions(TheCEO PUBLIC
    JUCE_USE_WIN_WEBVIEW2=1
    JUCE_USE_WIN_WEBVIEW2_WITH_STATIC_LINKING=1
  )
endif()

target_link_libraries(TheCEO PRIVATE
  juce::juce_audio_utils
  juce::juce_dsp
  juce::juce_gui_extra
PUBLIC
  juce::juce_recommended_config_flags
  juce::juce_recommended_lto_flags
  juce::juce_recommended_warning_flags
)
`;

  const processorH = `#pragma once
#include <JuceHeader.h>
#include <array>
#include <atomic>

class TheCEOAudioProcessor : public juce::AudioProcessor {
public:
  TheCEOAudioProcessor();
  ~TheCEOAudioProcessor() override = default;

  void prepareToPlay(double sampleRate, int samplesPerBlock) override;
  void releaseResources() override;
  bool isBusesLayoutSupported(const BusesLayout& layouts) const override;
  void processBlock(juce::AudioBuffer<float>&, juce::MidiBuffer&) override;

  juce::AudioProcessorEditor* createEditor() override;
  bool hasEditor() const override { return true; }

  const juce::String getName() const override { return "The CEO"; }
  bool acceptsMidi() const override { return true; }
  bool producesMidi() const override { return false; }
  bool isMidiEffect() const override { return false; }
  double getTailLengthSeconds() const override { return 2.5; }

  int getNumPrograms() override { return 1; }
  int getCurrentProgram() override { return 0; }
  void setCurrentProgram(int) override {}
  const juce::String getProgramName(int) override { return "Default"; }
  void changeProgramName(int, const juce::String&) override {}

  void getStateInformation(juce::MemoryBlock& destData) override;
  void setStateInformation(const void* data, int sizeInBytes) override;

  juce::AudioProcessorValueTreeState apvts;
  std::atomic<float> inputLevelDb { -60.0f };
  std::atomic<float> outputLevelDb { -60.0f };
  std::atomic<float> ampVuDb { -20.0f };

private:
  static juce::AudioProcessorValueTreeState::ParameterLayout createParameterLayout();

  juce::dsp::Gain<float> inputGain, outputGain;
  juce::dsp::Compressor<float> comp1, comp2;
  juce::dsp::Limiter<float> limiter;
  juce::dsp::NoiseGate<float> noiseGate;
  juce::dsp::StateVariableTPTFilter<float> resonantFilter;
  juce::dsp::Reverb reverb;
  juce::dsp::DelayLine<float, juce::dsp::DelayLineInterpolationTypes::Linear> delayLine { 96000 };
  juce::dsp::DelayLine<float, juce::dsp::DelayLineInterpolationTypes::Linear> echoLine { 120000 };

  using IIRFilter = juce::dsp::ProcessorDuplicator<juce::dsp::IIR::Filter<float>, juce::dsp::IIR::Coefficients<float>>;
  std::array<IIRFilter, 12> eqBands;

  double currentSampleRate = 44100.0;

  JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR(TheCEOAudioProcessor)
};
`;

  const processorCpp = `#include "PluginProcessor.h"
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
  params.push_back(std::make_unique<juce::AudioParameterBool>("input_on", "Input On", ${rack.input.on}));
  params.push_back(std::make_unique<juce::AudioParameterBool>("input_bypass", "Input Bypass", ${rack.input.bypass}));
  params.push_back(std::make_unique<juce::AudioParameterFloat>("input_gain", "Input Gain", -24.0f, 24.0f, ${rack.input.gainDb.toFixed(2)}f));
  params.push_back(std::make_unique<juce::AudioParameterFloat>("input_trim", "Input Trim", -12.0f, 12.0f, ${rack.input.trimDb.toFixed(2)}f));

  // Compressor & Limiter
  params.push_back(std::make_unique<juce::AudioParameterBool>("comp1_on", "Comp 1 On", ${rack.comp1.on}));
  params.push_back(std::make_unique<juce::AudioParameterBool>("comp1_bypass", "Comp 1 Bypass", ${rack.comp1.bypass}));
  params.push_back(std::make_unique<juce::AudioParameterFloat>("comp1_thresh", "Comp 1 Threshold", -50.0f, 0.0f, ${rack.comp1.thresholdDb.toFixed(2)}f));
  params.push_back(std::make_unique<juce::AudioParameterFloat>("comp1_ratio", "Comp 1 Ratio", 1.0f, 20.0f, ${rack.comp1.ratio.toFixed(2)}f));
  params.push_back(std::make_unique<juce::AudioParameterFloat>("comp1_limiter", "Limiter Ceiling", -12.0f, 0.0f, ${rack.comp1.limiterCeilingDb.toFixed(2)}f));
  params.push_back(std::make_unique<juce::AudioParameterFloat>("comp1_attack", "Comp 1 Attack", 1.0f, 100.0f, ${rack.comp1.attackMs.toFixed(2)}f));

  // 12-Channel Equalizer
  params.push_back(std::make_unique<juce::AudioParameterBool>("eq_on", "EQ On", ${rack.eq.on}));
  params.push_back(std::make_unique<juce::AudioParameterBool>("eq_bypass", "EQ Bypass", ${rack.eq.bypass}));
${eqBandDefs}

  // Amplifier
  params.push_back(std::make_unique<juce::AudioParameterBool>("amp_on", "Amp On", ${rack.amp.on}));
  params.push_back(std::make_unique<juce::AudioParameterBool>("amp_bypass", "Amp Bypass", ${rack.amp.bypass}));
  params.push_back(std::make_unique<juce::AudioParameterFloat>("amp_drive", "Amp Drive", 0.0f, 100.0f, ${rack.amp.drive.toFixed(2)}f));
  params.push_back(std::make_unique<juce::AudioParameterFloat>("amp_bias", "Tube Bias", -50.0f, 50.0f, ${rack.amp.bias.toFixed(2)}f));

  // Exciter + Noise Gate
  params.push_back(std::make_unique<juce::AudioParameterBool>("exciter_on", "Exciter On", ${rack.exciter.on}));
  params.push_back(std::make_unique<juce::AudioParameterBool>("exciter_bypass", "Exciter Bypass", ${rack.exciter.bypass}));
  params.push_back(std::make_unique<juce::AudioParameterFloat>("exciter_harmonics", "Exciter Harmonics", 0.0f, 100.0f, ${rack.exciter.harmonics.toFixed(2)}f));
  params.push_back(std::make_unique<juce::AudioParameterFloat>("exciter_freq", "Exciter Freq", 1500.0f, 10000.0f, ${rack.exciter.freqHz.toFixed(2)}f));
  params.push_back(std::make_unique<juce::AudioParameterFloat>("exciter_gate", "Noise Gate", -70.0f, -10.0f, ${rack.exciter.gateThresholdDb.toFixed(2)}f));

  // Output
  params.push_back(std::make_unique<juce::AudioParameterBool>("output_on", "Output On", ${rack.output.on}));
  params.push_back(std::make_unique<juce::AudioParameterBool>("output_bypass", "Output Bypass", ${rack.output.bypass}));
  params.push_back(std::make_unique<juce::AudioParameterFloat>("output_master", "Output Master", -60.0f, 12.0f, ${rack.output.masterDb.toFixed(2)}f));
  params.push_back(std::make_unique<juce::AudioParameterFloat>("output_pan", "Output Balance", -100.0f, 100.0f, ${rack.output.pan.toFixed(2)}f));

  // FX: ADSR, Comp II, Filter, Delay, Echo, Reverb
  params.push_back(std::make_unique<juce::AudioParameterBool>("adsr_on", "ADSR On", ${rack.adsr.on}));
  params.push_back(std::make_unique<juce::AudioParameterFloat>("adsr_attack", "ADSR Attack", 5.0f, 800.0f, ${rack.adsr.attackMs.toFixed(2)}f));
  params.push_back(std::make_unique<juce::AudioParameterFloat>("adsr_decay", "ADSR Decay", 20.0f, 1500.0f, ${rack.adsr.decayMs.toFixed(2)}f));
  params.push_back(std::make_unique<juce::AudioParameterFloat>("adsr_sustain", "ADSR Sustain", 0.0f, 100.0f, ${rack.adsr.sustain.toFixed(2)}f));
  params.push_back(std::make_unique<juce::AudioParameterFloat>("adsr_release", "ADSR Release", 20.0f, 2000.0f, ${rack.adsr.releaseMs.toFixed(2)}f));

  params.push_back(std::make_unique<juce::AudioParameterBool>("comp2_on", "Comp II On", ${rack.comp2.on}));
  params.push_back(std::make_unique<juce::AudioParameterFloat>("comp2_thresh", "Comp II Thresh", -45.0f, 0.0f, ${rack.comp2.thresholdDb.toFixed(2)}f));
  params.push_back(std::make_unique<juce::AudioParameterFloat>("comp2_ratio", "Comp II Ratio", 1.5f, 12.0f, ${rack.comp2.ratio.toFixed(2)}f));
  params.push_back(std::make_unique<juce::AudioParameterFloat>("comp2_mix", "Comp II Mix", 0.0f, 100.0f, ${rack.comp2.mix.toFixed(2)}f));
  params.push_back(std::make_unique<juce::AudioParameterFloat>("comp2_makeup", "Comp II Makeup", 0.0f, 18.0f, ${rack.comp2.makeupDb.toFixed(2)}f));

  params.push_back(std::make_unique<juce::AudioParameterBool>("filter_on", "Filter On", ${rack.filter.on}));
  params.push_back(std::make_unique<juce::AudioParameterFloat>("filter_cutoff", "Filter Cutoff", 40.0f, 18000.0f, ${rack.filter.cutoffHz.toFixed(2)}f));
  params.push_back(std::make_unique<juce::AudioParameterFloat>("filter_resonance", "Filter Resonance", 0.5f, 18.0f, ${rack.filter.resonance.toFixed(2)}f));

  params.push_back(std::make_unique<juce::AudioParameterBool>("delay_on", "Delay On", ${rack.delay.on}));
  params.push_back(std::make_unique<juce::AudioParameterFloat>("delay_time", "Delay Time", 20.0f, 1000.0f, ${rack.delay.timeMs.toFixed(2)}f));
  params.push_back(std::make_unique<juce::AudioParameterFloat>("delay_feedback", "Delay Feedback", 0.0f, 85.0f, ${rack.delay.feedback.toFixed(2)}f));
  params.push_back(std::make_unique<juce::AudioParameterFloat>("delay_mix", "Delay Mix", 0.0f, 100.0f, ${rack.delay.mix.toFixed(2)}f));

  params.push_back(std::make_unique<juce::AudioParameterBool>("echo_on", "Echo On", ${rack.echo.on}));
  params.push_back(std::make_unique<juce::AudioParameterFloat>("echo_time", "Echo Time", 60.0f, 1200.0f, ${rack.echo.timeMs.toFixed(2)}f));
  params.push_back(std::make_unique<juce::AudioParameterFloat>("echo_repeats", "Echo Repeats", 0.0f, 88.0f, ${rack.echo.repeats.toFixed(2)}f));
  params.push_back(std::make_unique<juce::AudioParameterFloat>("echo_mix", "Echo Mix", 0.0f, 100.0f, ${rack.echo.mix.toFixed(2)}f));

  params.push_back(std::make_unique<juce::AudioParameterBool>("reverb_on", "Reverb On", ${rack.reverb.on}));
  params.push_back(std::make_unique<juce::AudioParameterFloat>("reverb_size", "Reverb Size", 0.3f, 4.5f, ${rack.reverb.sizeSec.toFixed(2)}f));
  params.push_back(std::make_unique<juce::AudioParameterFloat>("reverb_mix", "Reverb Mix", 0.0f, 100.0f, ${rack.reverb.mix.toFixed(2)}f));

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
`;

  const editorH = `#pragma once
#include <JuceHeader.h>
#include "PluginProcessor.h"

class TheCEOAudioProcessorEditor : public juce::AudioProcessorEditor {
public:
  explicit TheCEOAudioProcessorEditor(TheCEOAudioProcessor&);
  ~TheCEOAudioProcessorEditor() override = default;

  void paint(juce::Graphics&) override;
  void resized() override;

private:
  TheCEOAudioProcessor& audioProcessor;
  juce::WebBrowserComponent webView;

  JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR(TheCEOAudioProcessorEditor)
};
`;

  const editorCpp = `#include "PluginProcessor.h"
#include "PluginEditor.h"

static juce::WebBrowserComponent::Options createWebViewOptions() {
  auto opts = juce::WebBrowserComponent::Options{}
    .withNativeIntegrationEnabled();

 #if JUCE_WINDOWS
  opts = opts
    .withBackend(juce::WebBrowserComponent::Options::Backend::webview2)
    .withWinWebView2Options(
      juce::WebBrowserComponent::Options::WinWebView2{}
        .withUserDataFolder(
          juce::File::getSpecialLocation(juce::File::tempDirectory)
            .getChildFile("TheCEO_VST3_WebView2")
        )
    );
 #endif

  return opts;
}

TheCEOAudioProcessorEditor::TheCEOAudioProcessorEditor(TheCEOAudioProcessor& p)
  : AudioProcessorEditor(&p),
    audioProcessor(p),
    webView(createWebViewOptions())
{
  addAndMakeVisible(webView);
  // Point to bundled dist/index.html or local dev server:
  webView.goToURL("http://localhost:3000");
  setSize(1420, 680);
  setResizable(true, true);
}

void TheCEOAudioProcessorEditor::paint(juce::Graphics& g) {
  g.fillAll(juce::Colour(0xff24272d));
}

void TheCEOAudioProcessorEditor::resized() {
  webView.setBounds(getLocalBounds());
}
`;

  const buildWindowsBat = `@echo off
setlocal enabledelayedexpansion
echo ======================================================
echo   The CEO - Windows x64 VST3 Build Script (JUCE 8)
echo ======================================================

where cmake >nul 2>nul
if errorlevel 1 (
  echo [ERROR] CMake not found. Install CMake 3.22+ from https://cmake.org/download/
  pause
  exit /b 1
)

where git >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Git not found. Install Git for Windows from https://git-scm.com/
  pause
  exit /b 1
)

echo Configuring Visual Studio x64 build...
cmake -B build_win -G "Visual Studio 17 2022" -A x64
if errorlevel 1 (
  echo Trying default CMake generator...
  cmake -B build_win -DCMAKE_BUILD_TYPE=Release
  if errorlevel 1 (
    echo [ERROR] CMake configuration failed. Make sure Visual Studio 2022 C++ Desktop tools are installed.
    pause
    exit /b 1
  )
)

echo Building The CEO VST3 and Standalone (.exe)...
cmake --build build_win --config Release --parallel
if errorlevel 1 (
  echo [ERROR] Build failed.
  pause
  exit /b 1
)

if not exist "dist_windows" mkdir "dist_windows"
if exist "build_win\\TheCEO_artefacts\\Release\\VST3\\The CEO.vst3" (
  xcopy /E /I /Y "build_win\\TheCEO_artefacts\\Release\\VST3\\The CEO.vst3" "dist_windows\\The CEO.vst3" >nul
)
if exist "build_win\\TheCEO_artefacts\\Release\\Standalone\\The CEO.exe" (
  copy /Y "build_win\\TheCEO_artefacts\\Release\\Standalone\\The CEO.exe" "dist_windows\\The CEO.exe" >nul
)

set "USER_VST3=%LOCALAPPDATA%\\Programs\\Common\\VST3"
if not exist "%USER_VST3%" mkdir "%USER_VST3%"
if exist "dist_windows\\The CEO.vst3" (
  xcopy /E /I /Y "dist_windows\\The CEO.vst3" "%USER_VST3%\\The CEO.vst3" >nul
  echo [OK] Installed VST3 to: %USER_VST3%\\The CEO.vst3
)

echo.
echo Build complete! Output files are in .\\dist_windows\\
echo Also copy "The CEO.vst3" to C:\\Program Files\\Common Files\\VST3\\ if needed by your DAW.
pause
`;

  const readme = `# The CEO — Windows & Cross-Platform VST3 Build Guide

This package contains the complete C++17 JUCE 8 + CMake source project for **The CEO (Compression Equalizing Operations)** VST3 plugin, pre-initialized with your current console settings (${bpm} BPM) and configured for **Windows 10/11 x64 (MSVC + Edge WebView2 static linking)** as well as macOS and Linux.

## Windows 10/11 Build (Recommended)
1. Install **Visual Studio 2022** (with *Desktop development with C++* workload), **CMake 3.22+**, and **Git for Windows**.
2. Extract this zip and double-click **\`build_windows.bat\`** (or run it in PowerShell/CMD).
3. The script builds **\`The CEO.vst3\`** (x64) and **\`The CEO.exe\`** into \`dist_windows\\\` and automatically installs the VST3 into \`%LOCALAPPDATA%\\Programs\\Common\\VST3\\The CEO.vst3\` (no Admin elevation needed, scanned by Ableton Live, FL Studio, Reaper, Cubase, and Studio One).
4. Optional system-wide install: copy \`dist_windows\\The CEO.vst3\` to \`C:\\Program Files\\Common Files\\VST3\\The CEO.vst3\`.

## Windows WebView2 Compatibility
- Enabled \`JUCE_USE_WIN_WEBVIEW2=1\` and \`JUCE_USE_WIN_WEBVIEW2_WITH_STATIC_LINKING=1\` in \`CMakeLists.txt\`.
- Configured explicit \`Backend::webview2\` with a writable \`%TEMP%\\TheCEO_VST3_WebView2\` user-data folder in \`Source/PluginEditor.cpp\` so DAW hosts never hit Program Files write-permission errors.

## macOS / Linux Build Commands
\`\`\`bash
cmake -B build -DCMAKE_BUILD_TYPE=Release
cmake --build build --config Release --parallel
\`\`\`
`;

  const stateSnapshot = JSON.stringify(
    {
      plugin: 'The CEO — Compression Equalizing Operations',
      format: 'VST3',
      platformTargets: ['Windows x64 (MSVC + WebView2)', 'macOS Universal', 'Linux x86_64'],
      bpm,
      rack,
    },
    null,
    2
  );

  return [
    { path: 'TheCEO_VST3/CMakeLists.txt', content: cmakeLists },
    { path: 'TheCEO_VST3/build_windows.bat', content: buildWindowsBat },
    { path: 'TheCEO_VST3/README_VST3_BUILD.md', content: readme },
    { path: 'TheCEO_VST3/Source/PluginProcessor.h', content: processorH },
    { path: 'TheCEO_VST3/Source/PluginProcessor.cpp', content: processorCpp },
    { path: 'TheCEO_VST3/Source/PluginEditor.h', content: editorH },
    { path: 'TheCEO_VST3/Source/PluginEditor.cpp', content: editorCpp },
    { path: 'TheCEO_VST3/Source/CeoPresetState.json', content: stateSnapshot },
  ];
}
