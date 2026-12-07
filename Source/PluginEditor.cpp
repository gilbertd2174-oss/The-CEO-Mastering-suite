#include "PluginProcessor.h"
#include "PluginEditor.h"
#include <cmath>
#include <cstddef>
#include <cstring>
#include <functional>
#include <optional>
#include <vector>

#ifdef THECEO_HAS_EMBEDDED_WEB
 #include "BinaryData.h"
#endif

#if JUCE_WINDOWS
 #ifndef NOMINMAX
  #define NOMINMAX
 #endif
 #ifndef WIN32_LEAN_AND_MEAN
  #define WIN32_LEAN_AND_MEAN
 #endif
 #ifndef NOGDI
  #define NOGDI
 #endif
 #include <windows.h>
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

void setFloatParamIfChanged(juce::AudioProcessorValueTreeState& apvts, const juce::String& id, float val) {
  if (auto* param = dynamic_cast<juce::RangedAudioParameter*>(apvts.getParameter(id))) {
    const float norm = param->convertTo0to1(val);
    if (std::abs(param->getValue() - norm) > 1e-4f) {
      param->setValueNotifyingHost(norm);
    }
  }
}

void setBoolParamIfChanged(juce::AudioProcessorValueTreeState& apvts, const juce::String& id, bool val) {
  if (auto* param = apvts.getParameter(id)) {
    const float target = val ? 1.0f : 0.0f;
    if (std::abs(param->getValue() - target) > 1e-4f) {
      param->setValueNotifyingHost(target);
    }
  }
}

float getParamFloat(juce::AudioProcessorValueTreeState& apvts, const juce::String& id, float fallback) {
  if (auto* v = apvts.getRawParameterValue(id)) return v->load();
  return fallback;
}

bool getParamBool(juce::AudioProcessorValueTreeState& apvts, const juce::String& id, bool fallback) {
  if (auto* v = apvts.getRawParameterValue(id)) return v->load() > 0.5f;
  return fallback;
}

void setFloatIfProp(juce::AudioProcessorValueTreeState& apvts, juce::DynamicObject* obj, const juce::Identifier& prop, const juce::String& id) {
  if (obj != nullptr && obj->hasProperty(prop)) {
    const auto v = obj->getProperty(prop);
    if (!v.isVoid() && !v.isUndefined()) {
      setFloatParamIfChanged(apvts, id, static_cast<float>(static_cast<double>(v)));
    }
  }
}

void setBoolIfProp(juce::AudioProcessorValueTreeState& apvts, juce::DynamicObject* obj, const juce::Identifier& prop, const juce::String& id) {
  if (obj != nullptr && obj->hasProperty(prop)) {
    const auto v = obj->getProperty(prop);
    if (!v.isVoid() && !v.isUndefined()) {
      setBoolParamIfChanged(apvts, id, static_cast<bool>(v));
    }
  }
}

void syncRackFromJs(juce::AudioProcessorValueTreeState& apvts, const juce::var& message) {
  auto* rootObj = message.getDynamicObject();
  if (rootObj == nullptr) return;
  const auto rackVar = rootObj->getProperty("rack");
  auto* rack = rackVar.getDynamicObject();
  if (rack == nullptr) return;

  if (auto* inObj = rack->getProperty("input").getDynamicObject()) {
    setBoolIfProp(apvts, inObj, "on", "input_on");
    setBoolIfProp(apvts, inObj, "bypass", "input_bypass");
    setFloatIfProp(apvts, inObj, "gainDb", "input_gain");
    setFloatIfProp(apvts, inObj, "trimDb", "input_trim");
  }
  if (auto* c1 = rack->getProperty("comp1").getDynamicObject()) {
    setBoolIfProp(apvts, c1, "on", "comp1_on");
    setBoolIfProp(apvts, c1, "bypass", "comp1_bypass");
    setFloatIfProp(apvts, c1, "thresholdDb", "comp1_thresh");
    setFloatIfProp(apvts, c1, "ratio", "comp1_ratio");
    setFloatIfProp(apvts, c1, "limiterCeilingDb", "comp1_limiter");
    setFloatIfProp(apvts, c1, "attackMs", "comp1_attack");
  }
  if (auto* eq = rack->getProperty("eq").getDynamicObject()) {
    setBoolIfProp(apvts, eq, "on", "eq_on");
    setBoolIfProp(apvts, eq, "bypass", "eq_bypass");
    if (auto* bands = eq->getProperty("bands").getArray()) {
      const int n = juce::jmin(12, bands->size());
      for (int i = 0; i < n; ++i) {
        setFloatParamIfChanged(apvts, "eq_band_" + juce::String(i), static_cast<float>(static_cast<double>((*bands)[i])));
      }
    }
  }
  if (auto* amp = rack->getProperty("amp").getDynamicObject()) {
    setBoolIfProp(apvts, amp, "on", "amp_on");
    setBoolIfProp(apvts, amp, "bypass", "amp_bypass");
    setFloatIfProp(apvts, amp, "drive", "amp_drive");
    setFloatIfProp(apvts, amp, "bias", "amp_bias");
  }
  if (auto* exc = rack->getProperty("exciter").getDynamicObject()) {
    setBoolIfProp(apvts, exc, "on", "exciter_on");
    setBoolIfProp(apvts, exc, "bypass", "exciter_bypass");
    setFloatIfProp(apvts, exc, "harmonics", "exciter_harmonics");
    setFloatIfProp(apvts, exc, "freqHz", "exciter_freq");
    setFloatIfProp(apvts, exc, "gateThresholdDb", "exciter_gate");
  }
  if (auto* outObj = rack->getProperty("output").getDynamicObject()) {
    setBoolIfProp(apvts, outObj, "on", "output_on");
    setBoolIfProp(apvts, outObj, "bypass", "output_bypass");
    setFloatIfProp(apvts, outObj, "masterDb", "output_master");
    setFloatIfProp(apvts, outObj, "pan", "output_pan");
    if (outObj->hasProperty("antiAliasMode")) {
      const auto aaStr = outObj->getProperty("antiAliasMode").toString();
      const float aaVal = aaStr == "none" ? 0.0f : (aaStr == "2x" ? 1.0f : 2.0f);
      setFloatParamIfChanged(apvts, "anti_alias_mode", aaVal);
    }
  }
  if (auto* adsr = rack->getProperty("adsr").getDynamicObject()) {
    setBoolIfProp(apvts, adsr, "on", "adsr_on");
    setFloatIfProp(apvts, adsr, "attackMs", "adsr_attack");
    setFloatIfProp(apvts, adsr, "decayMs", "adsr_decay");
    setFloatIfProp(apvts, adsr, "sustain", "adsr_sustain");
    setFloatIfProp(apvts, adsr, "releaseMs", "adsr_release");
  }
  if (auto* c2 = rack->getProperty("comp2").getDynamicObject()) {
    setBoolIfProp(apvts, c2, "on", "comp2_on");
    setFloatIfProp(apvts, c2, "thresholdDb", "comp2_thresh");
    setFloatIfProp(apvts, c2, "ratio", "comp2_ratio");
    setFloatIfProp(apvts, c2, "mix", "comp2_mix");
    setFloatIfProp(apvts, c2, "makeupDb", "comp2_makeup");
  }
  if (auto* flt = rack->getProperty("filter").getDynamicObject()) {
    setBoolIfProp(apvts, flt, "on", "filter_on");
    setFloatIfProp(apvts, flt, "cutoffHz", "filter_cutoff");
    setFloatIfProp(apvts, flt, "resonance", "filter_resonance");
  }
  if (auto* dly = rack->getProperty("delay").getDynamicObject()) {
    setBoolIfProp(apvts, dly, "on", "delay_on");
    setFloatIfProp(apvts, dly, "timeMs", "delay_time");
    setFloatIfProp(apvts, dly, "feedback", "delay_feedback");
    setFloatIfProp(apvts, dly, "mix", "delay_mix");
  }
  if (auto* ech = rack->getProperty("echo").getDynamicObject()) {
    setBoolIfProp(apvts, ech, "on", "echo_on");
    setFloatIfProp(apvts, ech, "timeMs", "echo_time");
    setFloatIfProp(apvts, ech, "repeats", "echo_repeats");
    setFloatIfProp(apvts, ech, "mix", "echo_mix");
  }
  if (auto* rev = rack->getProperty("reverb").getDynamicObject()) {
    setBoolIfProp(apvts, rev, "on", "reverb_on");
    setFloatIfProp(apvts, rev, "sizeSec", "reverb_size");
    setFloatIfProp(apvts, rev, "mix", "reverb_mix");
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

static juce::WebBrowserComponent::Options createWebViewOptions(
  TheCEOAudioProcessor& processor,
  std::function<void()> onUiReady,
  std::function<void(bool)> onRecordToggle
) {
  auto opts = juce::WebBrowserComponent::Options{}
    .withNativeIntegrationEnabled(true)
    .withResourceProvider([](const juce::String& url) { return provideWebResource(url); })
    .withEventListener("ceoStateSync", [&processor](const juce::var& message) {
      syncRackFromJs(processor.apvts, message);
    })
    .withEventListener("ceoUiReady", [onUiReady](const juce::var&) {
      if (onUiReady) onUiReady();
    })
    .withEventListener("ceoRecordToggle", [onRecordToggle](const juce::var& message) {
      bool wantRecord = false;
      if (auto* obj = message.getDynamicObject()) {
        wantRecord = static_cast<bool>(obj->getProperty("recording"));
      }
      if (onRecordToggle) onRecordToggle(wantRecord);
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
    webView(createWebViewOptions(
      p,
      [this]() {
        uiReady.store(true);
        juce::Component::SafePointer<TheCEOAudioProcessorEditor> safeThis(this);
        juce::MessageManager::callAsync([safeThis]() {
          if (safeThis != nullptr) {
            safeThis->sendHostStateToWeb();
          }
        });
      },
      [this](bool wantRecord) {
        juce::Component::SafePointer<TheCEOAudioProcessorEditor> safeThis(this);
        juce::MessageManager::callAsync([safeThis, wantRecord]() {
          if (safeThis == nullptr) return;
          if (wantRecord) {
            safeThis->audioProcessor.startRecording();
          } else {
            safeThis->audioProcessor.stopRecording();
          }
          safeThis->pushTelemetryToWeb();
        });
      }
    ))
{
  peakHoldDb.fill(-60.0f);
  addAndMakeVisible(webView);
  webView.goToURL(juce::WebBrowserComponent::getResourceProviderRoot());

  const bool isStandalone = (p.wrapperType == juce::AudioProcessor::wrapperType_Standalone);
  int initW = isStandalone ? 1360 : 1280;
  int initH = isStandalone ? 760  : 700;
  if (const auto* display = juce::Desktop::getInstance().getDisplays().getPrimaryDisplay()) {
    const auto area = display->userArea;
    if (isStandalone) {
      initW = juce::jmin(1480, juce::jmax(940, area.getWidth() - 60));
      initH = juce::jmin(820,  juce::jmax(540, area.getHeight() - 90));
    } else {
      initW = juce::jmin(1440, juce::jmax(940, area.getWidth() - 80));
      initH = juce::jmin(800,  juce::jmax(540, area.getHeight() - 120));
    }
  }

  setResizeLimits(920, 520, 4096, 2160);
  setResizable(true, !isStandalone);
  setSize(initW, initH);

  juce::Component::SafePointer<TheCEOAudioProcessorEditor> safeThis(this);
  juce::MessageManager::callAsync([safeThis]() {
    if (safeThis != nullptr) {
      safeThis->applyStandaloneWindowChrome();
    }
  });

  startTimerHz(30);
}

TheCEOAudioProcessorEditor::~TheCEOAudioProcessorEditor() {
  stopTimer();
}

void TheCEOAudioProcessorEditor::sendHostStateToWeb() {
  if (!uiReady.load()) return;

  auto& apvts = audioProcessor.apvts;
  auto* rack = new juce::DynamicObject();

  auto* input = new juce::DynamicObject();
  input->setProperty("on", getParamBool(apvts, "input_on", true));
  input->setProperty("bypass", getParamBool(apvts, "input_bypass", false));
  input->setProperty("gainDb", getParamFloat(apvts, "input_gain", 0.0f));
  input->setProperty("trimDb", getParamFloat(apvts, "input_trim", 0.0f));
  rack->setProperty("input", juce::var(input));

  auto* comp1 = new juce::DynamicObject();
  comp1->setProperty("on", getParamBool(apvts, "comp1_on", true));
  comp1->setProperty("bypass", getParamBool(apvts, "comp1_bypass", false));
  comp1->setProperty("thresholdDb", getParamFloat(apvts, "comp1_thresh", -18.0f));
  comp1->setProperty("ratio", getParamFloat(apvts, "comp1_ratio", 4.0f));
  comp1->setProperty("limiterCeilingDb", getParamFloat(apvts, "comp1_limiter", -1.0f));
  comp1->setProperty("attackMs", getParamFloat(apvts, "comp1_attack", 12.0f));
  rack->setProperty("comp1", juce::var(comp1));

  auto* eq = new juce::DynamicObject();
  eq->setProperty("on", getParamBool(apvts, "eq_on", true));
  eq->setProperty("bypass", getParamBool(apvts, "eq_bypass", false));
  juce::Array<juce::var> bands;
  for (int i = 0; i < 12; ++i) {
    bands.add(getParamFloat(apvts, "eq_band_" + juce::String(i), 0.0f));
  }
  eq->setProperty("bands", bands);
  rack->setProperty("eq", juce::var(eq));

  auto* amp = new juce::DynamicObject();
  amp->setProperty("on", getParamBool(apvts, "amp_on", true));
  amp->setProperty("bypass", getParamBool(apvts, "amp_bypass", false));
  amp->setProperty("drive", getParamFloat(apvts, "amp_drive", 26.0f));
  amp->setProperty("bias", getParamFloat(apvts, "amp_bias", 8.0f));
  rack->setProperty("amp", juce::var(amp));

  auto* exc = new juce::DynamicObject();
  exc->setProperty("on", getParamBool(apvts, "exciter_on", true));
  exc->setProperty("bypass", getParamBool(apvts, "exciter_bypass", false));
  exc->setProperty("harmonics", getParamFloat(apvts, "exciter_harmonics", 32.0f));
  exc->setProperty("freqHz", getParamFloat(apvts, "exciter_freq", 3800.0f));
  exc->setProperty("gateThresholdDb", getParamFloat(apvts, "exciter_gate", -62.0f));
  rack->setProperty("exciter", juce::var(exc));

  auto* output = new juce::DynamicObject();
  output->setProperty("on", getParamBool(apvts, "output_on", true));
  output->setProperty("bypass", getParamBool(apvts, "output_bypass", false));
  output->setProperty("masterDb", getParamFloat(apvts, "output_master", 0.0f));
  output->setProperty("pan", getParamFloat(apvts, "output_pan", 0.0f));
  const int aaIdx = static_cast<int>(std::lround(getParamFloat(apvts, "anti_alias_mode", 2.0f)));
  output->setProperty("antiAliasMode", aaIdx == 0 ? "none" : (aaIdx == 1 ? "2x" : "4x"));
  rack->setProperty("output", juce::var(output));

  auto* adsr = new juce::DynamicObject();
  adsr->setProperty("on", getParamBool(apvts, "adsr_on", false));
  adsr->setProperty("attackMs", getParamFloat(apvts, "adsr_attack", 35.0f));
  adsr->setProperty("decayMs", getParamFloat(apvts, "adsr_decay", 280.0f));
  adsr->setProperty("sustain", getParamFloat(apvts, "adsr_sustain", 78.0f));
  adsr->setProperty("releaseMs", getParamFloat(apvts, "adsr_release", 320.0f));
  rack->setProperty("adsr", juce::var(adsr));

  auto* comp2 = new juce::DynamicObject();
  comp2->setProperty("on", getParamBool(apvts, "comp2_on", true));
  comp2->setProperty("thresholdDb", getParamFloat(apvts, "comp2_thresh", -22.0f));
  comp2->setProperty("ratio", getParamFloat(apvts, "comp2_ratio", 3.0f));
  comp2->setProperty("mix", getParamFloat(apvts, "comp2_mix", 45.0f));
  comp2->setProperty("makeupDb", getParamFloat(apvts, "comp2_makeup", 3.0f));
  rack->setProperty("comp2", juce::var(comp2));

  auto* flt = new juce::DynamicObject();
  flt->setProperty("on", getParamBool(apvts, "filter_on", false));
  flt->setProperty("cutoffHz", getParamFloat(apvts, "filter_cutoff", 14500.0f));
  flt->setProperty("resonance", getParamFloat(apvts, "filter_resonance", 1.4f));
  rack->setProperty("filter", juce::var(flt));

  auto* dly = new juce::DynamicObject();
  dly->setProperty("on", getParamBool(apvts, "delay_on", false));
  dly->setProperty("timeMs", getParamFloat(apvts, "delay_time", 280.0f));
  dly->setProperty("feedback", getParamFloat(apvts, "delay_feedback", 34.0f));
  dly->setProperty("mix", getParamFloat(apvts, "delay_mix", 25.0f));
  rack->setProperty("delay", juce::var(dly));

  auto* ech = new juce::DynamicObject();
  ech->setProperty("on", getParamBool(apvts, "echo_on", false));
  ech->setProperty("timeMs", getParamFloat(apvts, "echo_time", 420.0f));
  ech->setProperty("repeats", getParamFloat(apvts, "echo_repeats", 42.0f));
  ech->setProperty("mix", getParamFloat(apvts, "echo_mix", 22.0f));
  rack->setProperty("echo", juce::var(ech));

  auto* rev = new juce::DynamicObject();
  rev->setProperty("on", getParamBool(apvts, "reverb_on", true));
  rev->setProperty("sizeSec", getParamFloat(apvts, "reverb_size", 1.6f));
  rev->setProperty("mix", getParamFloat(apvts, "reverb_mix", 18.0f));
  rack->setProperty("reverb", juce::var(rev));

  auto* payload = new juce::DynamicObject();
  payload->setProperty("rack", juce::var(rack));
  webView.emitEventIfBrowserIsVisible("ceoHostState", juce::var(payload));
}

void TheCEOAudioProcessorEditor::timerCallback() {
  if (!windowConfigured) {
    applyStandaloneWindowChrome();
  }
  if (!uiReady.load() || !isVisible()) return;
  pushTelemetryToWeb();
}

void TheCEOAudioProcessorEditor::pushTelemetryToWeb() {
  const std::array<float, 12> levels = {
    audioProcessor.meterInputDb.load(std::memory_order_relaxed),
    audioProcessor.meterComp1Db.load(std::memory_order_relaxed),
    audioProcessor.meterEqDb.load(std::memory_order_relaxed),
    audioProcessor.meterAmpDb.load(std::memory_order_relaxed),
    audioProcessor.meterExciterDb.load(std::memory_order_relaxed),
    audioProcessor.meterOutputDb.load(std::memory_order_relaxed),
    audioProcessor.meterAdsrDb.load(std::memory_order_relaxed),
    audioProcessor.meterComp2Db.load(std::memory_order_relaxed),
    audioProcessor.meterFilterDb.load(std::memory_order_relaxed),
    audioProcessor.meterDelayDb.load(std::memory_order_relaxed),
    audioProcessor.meterEchoDb.load(std::memory_order_relaxed),
    audioProcessor.meterReverbDb.load(std::memory_order_relaxed)
  };

  for (size_t i = 0; i < 12; ++i) {
    if (levels[i] > peakHoldDb[i]) peakHoldDb[i] = levels[i];
    else peakHoldDb[i] = juce::jmax(-60.0f, peakHoldDb[i] - 0.65f);
  }

  const float targetVu = audioProcessor.ampVuDb.load(std::memory_order_relaxed);
  ampVuSmoothed += (targetVu - ampVuSmoothed) * 0.35f;

  constexpr int fftSize = 256;
  std::array<float, fftSize> eqScope {};
  std::array<float, fftSize> outScope {};
  audioProcessor.copyLatestScopes(eqScope.data(), outScope.data(), fftSize);

  std::array<float, fftSize * 2> fftWork {};
  for (int i = 0; i < fftSize; ++i) {
    const float win = 0.5f * (1.0f - std::cos(juce::MathConstants<float>::twoPi * static_cast<float>(i) / static_cast<float>(fftSize - 1)));
    fftWork[static_cast<size_t>(i)] = eqScope[static_cast<size_t>(i)] * win;
  }
  spectrumFft.performFrequencyOnlyForwardTransform(fftWork.data(), true);

  juce::Array<juce::var> specBins;
  juce::Array<juce::var> eqWaveArr;
  juce::Array<juce::var> outWaveArr;
  specBins.ensureStorageAllocated(128);
  eqWaveArr.ensureStorageAllocated(fftSize);
  outWaveArr.ensureStorageAllocated(fftSize);

  for (int i = 0; i < 128; ++i) {
    const float mag = fftWork[static_cast<size_t>(i)] / static_cast<float>(fftSize * 0.25f);
    const float magDb = juce::Decibels::gainToDecibels(mag, -64.0f);
    const int byteVal = juce::jlimit(0, 255, static_cast<int>(((magDb + 64.0f) / 64.0f) * 255.0f));
    specBins.add(byteVal);
  }
  for (int i = 0; i < fftSize; ++i) {
    eqWaveArr.add(eqScope[static_cast<size_t>(i)]);
    outWaveArr.add(outScope[static_cast<size_t>(i)]);
  }

  auto makeMeterVar = [](float lvl, float pk, float red = 0.0f, bool gate = true, bool hasRed = false, bool hasGate = false) -> juce::var {
    auto* m = new juce::DynamicObject();
    m->setProperty("levelDb", lvl);
    m->setProperty("peakDb", pk);
    if (hasRed)  m->setProperty("reductionDb", red);
    if (hasGate) m->setProperty("gateOpen", gate);
    return juce::var(m);
  };

  auto* meters = new juce::DynamicObject();
  meters->setProperty("input",   makeMeterVar(levels[0],  peakHoldDb[0]));
  meters->setProperty("comp1",   makeMeterVar(levels[1],  peakHoldDb[1],  audioProcessor.comp1RedDb.load(std::memory_order_relaxed), true, true, false));
  meters->setProperty("eq",      makeMeterVar(levels[2],  peakHoldDb[2]));
  meters->setProperty("amp",     makeMeterVar(levels[3],  peakHoldDb[3]));
  meters->setProperty("exciter", makeMeterVar(levels[4],  peakHoldDb[4],  0.0f, audioProcessor.gateOpenFlag.load(std::memory_order_relaxed), false, true));
  meters->setProperty("output",  makeMeterVar(levels[5],  peakHoldDb[5]));
  meters->setProperty("adsr",    makeMeterVar(levels[6],  peakHoldDb[6]));
  meters->setProperty("comp2",   makeMeterVar(levels[7],  peakHoldDb[7],  audioProcessor.comp2RedDb.load(std::memory_order_relaxed), true, true, false));
  meters->setProperty("filter",  makeMeterVar(levels[8],  peakHoldDb[8]));
  meters->setProperty("delay",   makeMeterVar(levels[9],  peakHoldDb[9]));
  meters->setProperty("echo",    makeMeterVar(levels[10], peakHoldDb[10]));
  meters->setProperty("reverb",  makeMeterVar(levels[11], peakHoldDb[11]));

  auto* payload = new juce::DynamicObject();
  payload->setProperty("meters", juce::var(meters));
  payload->setProperty("ampVuDb", ampVuSmoothed);
  payload->setProperty("outputPeakDb", juce::jmax(peakHoldDb[5], audioProcessor.outputPeakDb.load(std::memory_order_relaxed)));
  payload->setProperty("eqSpectrum", specBins);
  payload->setProperty("eqWaveform", eqWaveArr);
  payload->setProperty("outputWaveform", outWaveArr);
  payload->setProperty("recording", audioProcessor.getIsRecording());
  payload->setProperty("recordedSeconds", audioProcessor.getRecordedSeconds());
  payload->setProperty("lastSavedFile", audioProcessor.getLastRecordedFileName());

  webView.emitEventIfBrowserIsVisible("ceoTelemetry", juce::var(payload));
}

void TheCEOAudioProcessorEditor::applyStandaloneWindowChrome() {
  if (windowConfigured) return;

  if (audioProcessor.wrapperType != juce::AudioProcessor::wrapperType_Standalone) {
    windowConfigured = true;
    return;
  }

  auto* docWin = findParentComponentOfClass<juce::DocumentWindow>();
  if (docWin == nullptr || !docWin->isShowing() || docWin->getPeer() == nullptr) {
    return;
  }

  windowConfigured = true;
  docWin->setResizable(true, false);
  docWin->setResizeLimits(920, 520, 4096, 2160);
  docWin->setTitleBarButtonsRequired(juce::DocumentWindow::allButtons, false);
  docWin->setUsingNativeTitleBar(true);

  juce::Component::SafePointer<juce::DocumentWindow> safeWin(docWin);
  juce::Component::SafePointer<TheCEOAudioProcessorEditor> safeEd(this);
  juce::MessageManager::callAsync([safeWin, safeEd]() {
    if (safeWin == nullptr) return;
    safeWin->setResizable(true, false);
    safeWin->setTitleBarButtonsRequired(juce::DocumentWindow::allButtons, false);

   #if JUCE_WINDOWS
    if (auto* peer = safeWin->getPeer()) {
      if (HWND hwnd = static_cast<HWND>(peer->getNativeHandle())) {
        LONG_PTR style = ::GetWindowLongPtrW(hwnd, GWL_STYLE);
        style |= (WS_MAXIMIZEBOX | WS_MINIMIZEBOX | WS_THICKFRAME | WS_CAPTION | WS_SYSMENU);
        ::SetWindowLongPtrW(hwnd, GWL_STYLE, style);
        ::SetWindowPos(hwnd, nullptr, 0, 0, 0, 0,
                       SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_FRAMECHANGED);
        ::ShowWindow(hwnd, SW_SHOWMAXIMIZED);
      }
    }
   #else
    if (const auto* display = juce::Desktop::getInstance().getDisplays().getPrimaryDisplay()) {
      safeWin->setBounds(display->userArea);
    }
   #endif

    if (safeEd != nullptr) {
      safeEd->resized();
    }
  });
}

void TheCEOAudioProcessorEditor::parentHierarchyChanged() {
  applyStandaloneWindowChrome();
  if (!getLocalBounds().isEmpty()) {
    webView.setBounds(getLocalBounds());
  }
}

void TheCEOAudioProcessorEditor::paint(juce::Graphics& g) {
  g.fillAll(juce::Colour(0xff24272d));
}

void TheCEOAudioProcessorEditor::resized() {
  webView.setBounds(getLocalBounds());
}
