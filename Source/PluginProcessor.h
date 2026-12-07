#pragma once
#include <JuceHeader.h>
#include <array>
#include <atomic>
#include <functional>
#include <memory>
#include <vector>

class TheCEOAudioProcessor : public juce::AudioProcessor,
                             private juce::Thread {
public:
  static constexpr int kScopeSize = 512;
  static constexpr int kRecFifoSize = 131072;

  TheCEOAudioProcessor();
  ~TheCEOAudioProcessor() override;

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

  void copyLatestScopes(float* eqDest, float* outDest, int numSamples) const noexcept;

  bool startRecording();
  juce::String stopRecording();
  bool getIsRecording() const noexcept { return isRecording.load(std::memory_order_relaxed); }
  double getRecordedSeconds() const noexcept;
  juce::String getLastRecordedFileName() const;

  juce::AudioProcessorValueTreeState apvts;
  std::function<void()> onOpenStandaloneSettings;

  std::atomic<float> meterInputDb   { -60.0f };
  std::atomic<float> meterAdsrDb    { -60.0f };
  std::atomic<float> meterComp1Db   { -60.0f };
  std::atomic<float> comp1RedDb     { 0.0f };
  std::atomic<float> meterComp2Db   { -60.0f };
  std::atomic<float> comp2RedDb     { 0.0f };
  std::atomic<float> meterEqDb      { -60.0f };
  std::atomic<float> meterFilterDb  { -60.0f };
  std::atomic<float> meterAmpDb     { -60.0f };
  std::atomic<float> ampVuDb        { -20.0f };
  std::atomic<float> meterExciterDb { -60.0f };
  std::atomic<bool>  gateOpenFlag   { true };
  std::atomic<float> meterDelayDb   { -60.0f };
  std::atomic<float> meterEchoDb    { -60.0f };
  std::atomic<float> meterReverbDb  { -60.0f };
  std::atomic<float> meterOutputDb  { -60.0f };
  std::atomic<float> outputPeakDb   { -60.0f };

private:
  static juce::AudioProcessorValueTreeState::ParameterLayout createParameterLayout();
  void cacheParameterPointers();
  void updateEqBandInPlace(size_t index, float gainDb) noexcept;
  void run() override;
  void drainRecordingFifo();

  std::atomic<float>* pInputOn = nullptr;
  std::atomic<float>* pInputBypass = nullptr;
  std::atomic<float>* pInputGain = nullptr;
  std::atomic<float>* pInputTrim = nullptr;

  std::atomic<float>* pComp1On = nullptr;
  std::atomic<float>* pComp1Bypass = nullptr;
  std::atomic<float>* pComp1Thresh = nullptr;
  std::atomic<float>* pComp1Ratio = nullptr;
  std::atomic<float>* pComp1Limiter = nullptr;
  std::atomic<float>* pComp1Attack = nullptr;

  std::atomic<float>* pEqOn = nullptr;
  std::atomic<float>* pEqBypass = nullptr;
  std::array<std::atomic<float>*, 12> pEqBand {};

  std::atomic<float>* pAmpOn = nullptr;
  std::atomic<float>* pAmpBypass = nullptr;
  std::atomic<float>* pAmpDrive = nullptr;
  std::atomic<float>* pAmpBias = nullptr;

  std::atomic<float>* pExciterOn = nullptr;
  std::atomic<float>* pExciterBypass = nullptr;
  std::atomic<float>* pExciterHarmonics = nullptr;
  std::atomic<float>* pExciterFreq = nullptr;
  std::atomic<float>* pExciterGate = nullptr;

  std::atomic<float>* pOutputOn = nullptr;
  std::atomic<float>* pOutputBypass = nullptr;
  std::atomic<float>* pOutputMaster = nullptr;
  std::atomic<float>* pOutputPan = nullptr;
  std::atomic<float>* pAntiAliasMode = nullptr;

  std::atomic<float>* pAdsrOn = nullptr;
  std::atomic<float>* pComp2On = nullptr;
  std::atomic<float>* pComp2Thresh = nullptr;
  std::atomic<float>* pComp2Ratio = nullptr;
  std::atomic<float>* pComp2Mix = nullptr;
  std::atomic<float>* pComp2Makeup = nullptr;

  std::atomic<float>* pFilterOn = nullptr;
  std::atomic<float>* pFilterCutoff = nullptr;
  std::atomic<float>* pFilterResonance = nullptr;

  std::atomic<float>* pDelayOn = nullptr;
  std::atomic<float>* pDelayTime = nullptr;
  std::atomic<float>* pDelayFeedback = nullptr;
  std::atomic<float>* pDelayMix = nullptr;

  std::atomic<float>* pEchoOn = nullptr;
  std::atomic<float>* pEchoTime = nullptr;
  std::atomic<float>* pEchoRepeats = nullptr;
  std::atomic<float>* pEchoMix = nullptr;

  std::atomic<float>* pReverbOn = nullptr;
  std::atomic<float>* pReverbSize = nullptr;
  std::atomic<float>* pReverbMix = nullptr;

  juce::dsp::Gain<float> inputGain, outputGain;
  juce::dsp::Compressor<float> comp1, comp2;
  juce::dsp::Limiter<float> limiter;
  juce::dsp::NoiseGate<float> noiseGate;
  juce::dsp::StateVariableTPTFilter<float> resonantFilter;
  juce::dsp::StateVariableTPTFilter<float> exciterHpf;
  juce::dsp::Reverb reverb;
  juce::dsp::DelayLine<float, juce::dsp::DelayLineInterpolationTypes::Linear> delayLine { 96000 };
  juce::dsp::DelayLine<float, juce::dsp::DelayLineInterpolationTypes::Linear> echoLine { 120000 };

  using IIRFilter = juce::dsp::ProcessorDuplicator<juce::dsp::IIR::Filter<float>, juce::dsp::IIR::Coefficients<float>>;
  std::array<IIRFilter, 12> eqBands;
  std::array<float, 12> lastEqGainDb {};

  std::unique_ptr<juce::dsp::Oversampling<float>> ampOs2x;
  std::unique_ptr<juce::dsp::Oversampling<float>> ampOs4x;
  std::unique_ptr<juce::dsp::Oversampling<float>> excOs2x;
  std::unique_ptr<juce::dsp::Oversampling<float>> excOs4x;
  IIRFilter aaLpf1;
  IIRFilter aaLpf2;
  int osChannels = 0;
  int osMaxBlockSize = 0;
  int lastAaMode = 2;
  bool aaWasActive = true;

  juce::AudioBuffer<float> comp2DryBuffer;
  juce::AudioBuffer<float> exciterScratchBuffer;

  juce::SmoothedValue<float> panSmoothed { 0.0f };
  juce::SmoothedValue<float> ampMixSmoothed { 1.0f };
  juce::SmoothedValue<float> ampDriveSmoothed { 26.0f };
  juce::SmoothedValue<float> ampBiasSmoothed { 8.0f };
  juce::SmoothedValue<float> comp2MixSmoothed { 0.45f };
  juce::SmoothedValue<float> comp2MakeupSmoothed { 1.41f };
  juce::SmoothedValue<float> exciterMixSmoothed { 0.32f };
  juce::SmoothedValue<float> filterCutoffSmoothed { 14500.0f };
  juce::SmoothedValue<float> delaySampSmoothed { 12348.0f };
  juce::SmoothedValue<float> delayMixSmoothed { 0.0f };
  juce::SmoothedValue<float> echoSampSmoothed { 18522.0f };
  juce::SmoothedValue<float> echoMixSmoothed { 0.0f };

  float lastReverbSize = -1.0f;
  float lastReverbMix  = -1.0f;
  bool filterWasActive = false;
  bool delayWasActive  = false;
  bool echoWasActive   = false;
  double currentSampleRate = 44100.0;

  std::array<std::atomic<float>, kScopeSize> eqScopeRing;
  std::array<std::atomic<float>, kScopeSize> outScopeRing;
  std::atomic<uint32_t> eqScopeWritePos { 0 };
  std::atomic<uint32_t> outScopeWritePos { 0 };

  juce::AbstractFifo recFifo { kRecFifoSize };
  std::vector<float> recRingL;
  std::vector<float> recRingR;
  std::vector<float> recDrainL;
  std::vector<float> recDrainR;
  std::atomic<bool> isRecording { false };
  std::atomic<uint64_t> recordedFrames { 0 };
  juce::CriticalSection writerLock;
  std::unique_ptr<juce::AudioFormatWriter> activeWriter;
  juce::String lastRecordedPath;

  JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR(TheCEOAudioProcessor)
};
