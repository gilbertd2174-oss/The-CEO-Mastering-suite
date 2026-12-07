#pragma once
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
