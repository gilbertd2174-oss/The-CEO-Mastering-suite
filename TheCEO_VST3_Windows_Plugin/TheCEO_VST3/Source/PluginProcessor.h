#pragma once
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
