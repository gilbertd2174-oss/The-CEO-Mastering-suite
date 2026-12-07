#include "PluginProcessor.h"
#include "PluginEditor.h"
#include <cstddef>
#include <cstring>
#include <optional>
#include <vector>

#ifdef THECEO_HAS_EMBEDDED_WEB
 #include "BinaryData.h"
#endif

namespace {

juce::String getMimeTypeForPath(const juce::String& path) {
  if (path.endsWithIgnoreCase(".html") || path.endsWithIgnoreCase(".htm")) return "text/html";
  if (path.endsWithIgnoreCase(".js") || path.endsWithIgnoreCase(".mjs"))   return "text/javascript";
  if (path.endsWithIgnoreCase(".css"))  return "text/css";
  if (path.endsWithIgnoreCase(".json")) return "application/json";
  if (path.endsWithIgnoreCase(".png"))  return "image/png";
  if (path.endsWithIgnoreCase(".jpg") || path.endsWithIgnoreCase(".jpeg")) return "image/jpeg";
  if (path.endsWithIgnoreCase(".svg"))  return "image/svg+xml";
  if (path.endsWithIgnoreCase(".woff2")) return "font/woff2";
  if (path.endsWithIgnoreCase(".woff")) return "font/woff";
  if (path.endsWithIgnoreCase(".wav"))  return "audio/wav";
  if (path.endsWithIgnoreCase(".mp3"))  return "audio/mpeg";
  if (path.endsWithIgnoreCase(".wasm")) return "application/wasm";
  return "application/octet-stream";
}

void setFloatParam(juce::AudioProcessorValueTreeState& apvts, const juce::String& id, float val) {
  if (auto* param = dynamic_cast<juce::RangedAudioParameter*>(apvts.getParameter(id))) {
    param->setValueNotifyingHost(param->convertTo0to1(val));
  }
}

void setBoolParam(juce::AudioProcessorValueTreeState& apvts, const juce::String& id, bool val) {
  if (auto* param = apvts.getParameter(id)) {
    param->setValueNotifyingHost(val ? 1.0f : 0.0f);
  }
}

void syncRackFromJs(juce::AudioProcessorValueTreeState& apvts, const juce::var& message) {
  auto* rootObj = message.getDynamicObject();
  if (rootObj == nullptr) return;
  const auto rackVar = rootObj->getProperty("rack");
  auto* rack = rackVar.getDynamicObject();
  if (rack == nullptr) return;

  if (auto* inObj = rack->getProperty("input").getDynamicObject()) {
    setBoolParam(apvts, "input_on", static_cast<bool>(inObj->getProperty("on")));
    setBoolParam(apvts, "input_bypass", static_cast<bool>(inObj->getProperty("bypass")));
    setFloatParam(apvts, "input_gain", static_cast<float>(static_cast<double>(inObj->getProperty("gainDb"))));
    setFloatParam(apvts, "input_trim", static_cast<float>(static_cast<double>(inObj->getProperty("trimDb"))));
  }
  if (auto* c1 = rack->getProperty("comp1").getDynamicObject()) {
    setBoolParam(apvts, "comp1_on", static_cast<bool>(c1->getProperty("on")));
    setBoolParam(apvts, "comp1_bypass", static_cast<bool>(c1->getProperty("bypass")));
    setFloatParam(apvts, "comp1_thresh", static_cast<float>(static_cast<double>(c1->getProperty("thresholdDb"))));
    setFloatParam(apvts, "comp1_ratio", static_cast<float>(static_cast<double>(c1->getProperty("ratio"))));
    setFloatParam(apvts, "comp1_limiter", static_cast<float>(static_cast<double>(c1->getProperty("limiterCeilingDb"))));
    setFloatParam(apvts, "comp1_attack", static_cast<float>(static_cast<double>(c1->getProperty("attackMs"))));
  }
  if (auto* eq = rack->getProperty("eq").getDynamicObject()) {
    setBoolParam(apvts, "eq_on", static_cast<bool>(eq->getProperty("on")));
    setBoolParam(apvts, "eq_bypass", static_cast<bool>(eq->getProperty("bypass")));
    if (auto* bands = eq->getProperty("bands").getArray()) {
      const int n = juce::jmin(12, bands->size());
      for (int i = 0; i < n; ++i) {
        setFloatParam(apvts, "eq_band_" + juce::String(i), static_cast<float>(static_cast<double>((*bands)[i])));
      }
    }
  }
  if (auto* amp = rack->getProperty("amp").getDynamicObject()) {
    setBoolParam(apvts, "amp_on", static_cast<bool>(amp->getProperty("on")));
    setBoolParam(apvts, "amp_bypass", static_cast<bool>(amp->getProperty("bypass")));
    setFloatParam(apvts, "amp_drive", static_cast<float>(static_cast<double>(amp->getProperty("drive"))));
    setFloatParam(apvts, "amp_bias", static_cast<float>(static_cast<double>(amp->getProperty("bias"))));
  }
  if (auto* exc = rack->getProperty("exciter").getDynamicObject()) {
    setBoolParam(apvts, "exciter_on", static_cast<bool>(exc->getProperty("on")));
    setBoolParam(apvts, "exciter_bypass", static_cast<bool>(exc->getProperty("bypass")));
    setFloatParam(apvts, "exciter_harmonics", static_cast<float>(static_cast<double>(exc->getProperty("harmonics"))));
    setFloatParam(apvts, "exciter_freq", static_cast<float>(static_cast<double>(exc->getProperty("freqHz"))));
    setFloatParam(apvts, "exciter_gate", static_cast<float>(static_cast<double>(exc->getProperty("gateThresholdDb"))));
  }
  if (auto* outObj = rack->getProperty("output").getDynamicObject()) {
    setBoolParam(apvts, "output_on", static_cast<bool>(outObj->getProperty("on")));
    setBoolParam(apvts, "output_bypass", static_cast<bool>(outObj->getProperty("bypass")));
    setFloatParam(apvts, "output_master", static_cast<float>(static_cast<double>(outObj->getProperty("masterDb"))));
    setFloatParam(apvts, "output_pan", static_cast<float>(static_cast<double>(outObj->getProperty("pan"))));
  }
  if (auto* adsr = rack->getProperty("adsr").getDynamicObject()) {
    setBoolParam(apvts, "adsr_on", static_cast<bool>(adsr->getProperty("on")));
    setFloatParam(apvts, "adsr_attack", static_cast<float>(static_cast<double>(adsr->getProperty("attackMs"))));
    setFloatParam(apvts, "adsr_decay", static_cast<float>(static_cast<double>(adsr->getProperty("decayMs"))));
    setFloatParam(apvts, "adsr_sustain", static_cast<float>(static_cast<double>(adsr->getProperty("sustain"))));
    setFloatParam(apvts, "adsr_release", static_cast<float>(static_cast<double>(adsr->getProperty("releaseMs"))));
  }
  if (auto* c2 = rack->getProperty("comp2").getDynamicObject()) {
    setBoolParam(apvts, "comp2_on", static_cast<bool>(c2->getProperty("on")));
    setFloatParam(apvts, "comp2_thresh", static_cast<float>(static_cast<double>(c2->getProperty("thresholdDb"))));
    setFloatParam(apvts, "comp2_ratio", static_cast<float>(static_cast<double>(c2->getProperty("ratio"))));
    setFloatParam(apvts, "comp2_mix", static_cast<float>(static_cast<double>(c2->getProperty("mix"))));
    setFloatParam(apvts, "comp2_makeup", static_cast<float>(static_cast<double>(c2->getProperty("makeupDb"))));
  }
  if (auto* flt = rack->getProperty("filter").getDynamicObject()) {
    setBoolParam(apvts, "filter_on", static_cast<bool>(flt->getProperty("on")));
    setFloatParam(apvts, "filter_cutoff", static_cast<float>(static_cast<double>(flt->getProperty("cutoffHz"))));
    setFloatParam(apvts, "filter_resonance", static_cast<float>(static_cast<double>(flt->getProperty("resonance"))));
  }
  if (auto* dly = rack->getProperty("delay").getDynamicObject()) {
    setBoolParam(apvts, "delay_on", static_cast<bool>(dly->getProperty("on")));
    setFloatParam(apvts, "delay_time", static_cast<float>(static_cast<double>(dly->getProperty("timeMs"))));
    setFloatParam(apvts, "delay_feedback", static_cast<float>(static_cast<double>(dly->getProperty("feedback"))));
    setFloatParam(apvts, "delay_mix", static_cast<float>(static_cast<double>(dly->getProperty("mix"))));
  }
  if (auto* ech = rack->getProperty("echo").getDynamicObject()) {
    setBoolParam(apvts, "echo_on", static_cast<bool>(ech->getProperty("on")));
    setFloatParam(apvts, "echo_time", static_cast<float>(static_cast<double>(ech->getProperty("timeMs"))));
    setFloatParam(apvts, "echo_repeats", static_cast<float>(static_cast<double>(ech->getProperty("repeats"))));
    setFloatParam(apvts, "echo_mix", static_cast<float>(static_cast<double>(ech->getProperty("mix"))));
  }
  if (auto* rev = rack->getProperty("reverb").getDynamicObject()) {
    setBoolParam(apvts, "reverb_on", static_cast<bool>(rev->getProperty("on")));
    setFloatParam(apvts, "reverb_size", static_cast<float>(static_cast<double>(rev->getProperty("sizeSec"))));
    setFloatParam(apvts, "reverb_mix", static_cast<float>(static_cast<double>(rev->getProperty("mix"))));
  }
}

std::optional<juce::WebBrowserComponent::Resource> provideWebResource(const juce::String& urlPath) {
  auto cleanPath = urlPath.upToFirstOccurrenceOf("?", false, false)
                          .upToFirstOccurrenceOf("#", false, false)
                          .replaceCharacter('\\', '/');
  while (cleanPath.startsWithChar('/')) cleanPath = cleanPath.substring(1);
  if (cleanPath.isEmpty()) cleanPath = "index.html";

 #ifdef THECEO_HAS_EMBEDDED_WEB
  juce::MemoryInputStream memStream(BinaryData::web_dist_zip, static_cast<size_t>(BinaryData::web_dist_zipSize), false);
  juce::ZipFile zip(&memStream, false);

  auto findIndexFor = [&](const juce::String& target) -> int {
    for (int i = 0; i < zip.getNumEntries(); ++i) {
      if (const auto* entry = zip.getEntry(i)) {
        auto entryName = entry->filename.replaceCharacter('\\', '/');
        while (entryName.startsWith("./")) entryName = entryName.substring(2);
        while (entryName.startsWithChar('/')) entryName = entryName.substring(1);
        if (entryName.equalsIgnoreCase(target)) return i;
      }
    }
    return -1;
  };

  int entryIndex = findIndexFor(cleanPath);
  if (entryIndex < 0 && !cleanPath.containsChar('.')) {
    cleanPath = "index.html";
    entryIndex = findIndexFor(cleanPath);
  }

  if (entryIndex >= 0) {
    if (std::unique_ptr<juce::InputStream> stream { zip.createStreamForEntry(entryIndex) }) {
      juce::MemoryBlock mb;
      stream->readIntoMemoryBlock(mb);
      std::vector<std::byte> bytes(mb.getSize());
      if (mb.getSize() > 0) {
        std::memcpy(bytes.data(), mb.getData(), mb.getSize());
      }
      return juce::WebBrowserComponent::Resource { std::move(bytes), getMimeTypeForPath(cleanPath) };
    }
  }
 #else
  const juce::String fallbackHtml =
    "<!doctype html><html><head><meta charset='utf-8'></head><body style='margin:0;background:#24272d;color:#f8fafc;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;'>"
    "<div style='background:#0b0c0f;border:1px solid #fff;padding:24px;border-radius:8px;max-width:520px;'>"
    "<h2 style='margin:0 0 8px 0;'>The CEO - Compression Equalizing Operations</h2>"
    "<p style='color:#94a3b8;font-size:14px;'>Web assets were not bundled in this local build. Update <code>.github/workflows/main.yml</code> (from <code>github_workflow_main.yml</code>) or run <code>npm run build</code> and package <code>dist/</code> into <code>TheCEO_VST3/WebAssets/web_dist.zip</code>.</p>"
    "</div></body></html>";
  std::vector<std::byte> bytes(fallbackHtml.getNumBytesAsUTF8());
  std::memcpy(bytes.data(), fallbackHtml.toRawUTF8(), bytes.size());
  return juce::WebBrowserComponent::Resource { std::move(bytes), "text/html" };
 #endif

  return std::nullopt;
}

} // namespace

static juce::WebBrowserComponent::Options createWebViewOptions(TheCEOAudioProcessor& processor) {
  auto opts = juce::WebBrowserComponent::Options{}
    .withNativeIntegrationEnabled(true)
    .withResourceProvider([](const juce::String& url) { return provideWebResource(url); })
    .withEventListener("ceoStateSync", [&processor](const juce::var& message) {
      syncRackFromJs(processor.apvts, message);
    });

 #if JUCE_WINDOWS
  opts = opts
    .withBackend(juce::WebBrowserComponent::Options::Backend::webview2)
    .withWinWebView2Options(
      juce::WebBrowserComponent::Options::WinWebView2{}
        .withBackgroundColour(juce::Colour(0xff24272d))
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
    webView(createWebViewOptions(p))
{
  addAndMakeVisible(webView);
  webView.goToURL(juce::WebBrowserComponent::getResourceProviderRoot());

  int initW = 1600;
  int initH = 960;
  if (const auto* display = juce::Desktop::getInstance().getDisplays().getPrimaryDisplay()) {
    const auto area = display->userArea;
    initW = juce::jmax(1120, area.getWidth());
    initH = juce::jmax(760, area.getHeight());
  }

  setResizeLimits(960, 560, 4096, 2160);
  setResizable(true, true);
  setSize(initW, initH);

  juce::Component::SafePointer<TheCEOAudioProcessorEditor> safeThis(this);
  juce::MessageManager::callAsync([safeThis]() {
    if (safeThis != nullptr) {
      safeThis->applyStandaloneWindowChrome();
    }
  });
}

void TheCEOAudioProcessorEditor::applyStandaloneWindowChrome() {
  if (windowConfigured) return;

  if (audioProcessor.wrapperType != juce::AudioProcessor::wrapperType_Standalone) {
    return;
  }

  for (int i = 0; i < juce::TopLevelWindow::getNumTopLevelWindows(); ++i) {
    if (auto* docWin = dynamic_cast<juce::DocumentWindow*>(juce::TopLevelWindow::getTopLevelWindow(i))) {
      windowConfigured = true;
      docWin->setResizable(true, false);
      docWin->setResizeLimits(960, 560, 4096, 2160);
      docWin->setTitleBarButtonsRequired(juce::DocumentWindow::allButtons, false);
      docWin->setUsingNativeTitleBar(true);

      if (const auto* display = juce::Desktop::getInstance().getDisplays().getPrimaryDisplay()) {
        docWin->setBounds(display->userArea);
      }
      break;
    }
  }
}

void TheCEOAudioProcessorEditor::parentHierarchyChanged() {
  applyStandaloneWindowChrome();
}

void TheCEOAudioProcessorEditor::paint(juce::Graphics& g) {
  g.fillAll(juce::Colour(0xff24272d));
}

void TheCEOAudioProcessorEditor::resized() {
  webView.setBounds(getLocalBounds());
}
