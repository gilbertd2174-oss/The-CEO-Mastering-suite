#pragma once
#include <JuceHeader.h>
#include "PluginProcessor.h"
#include <array>
#include <atomic>

class TheCEOAudioProcessorEditor : public juce::AudioProcessorEditor,
                                   private juce::Timer {
public:
  explicit TheCEOAudioProcessorEditor(TheCEOAudioProcessor&);
  ~TheCEOAudioProcessorEditor() override;

  void paint(juce::Graphics&) override;
  void resized() override;
  void parentHierarchyChanged() override;

private:
  void timerCallback() override;
  void applyStandaloneWindowChrome();
  void sendHostStateToWeb();
  void pushTelemetryToWeb();

  TheCEOAudioProcessor& audioProcessor;
  juce::WebBrowserComponent webView;
  juce::dsp::FFT spectrumFft { 8 };

  std::array<float, 12> peakHoldDb {};
  float ampVuSmoothed = -20.0f;
  std::atomic<bool> uiReady { false };
  bool windowConfigured = false;

  JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR(TheCEOAudioProcessorEditor)
};
