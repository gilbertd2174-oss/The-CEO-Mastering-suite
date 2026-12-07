#include "PluginProcessor.h"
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
