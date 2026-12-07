#include <JuceHeader.h>
#include <juce_audio_devices/juce_audio_devices.h>
#include <juce_audio_utils/juce_audio_utils.h>
#include <juce_audio_plugin_client/juce_audio_plugin_client.h>
#include <juce_audio_plugin_client/Standalone/juce_StandaloneFilterWindow.h>
#include "PluginProcessor.h"
#include <memory>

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

class CeoStandaloneWindow : public juce::StandaloneFilterWindow {
public:
  CeoStandaloneWindow(const juce::String& title,
                      juce::Colour backgroundColour,
                      juce::PropertySet* settingsToUse,
                      bool takeOwnershipOfSettings)
    : juce::StandaloneFilterWindow(
        title,
        backgroundColour,
        settingsToUse,
        takeOwnershipOfSettings,
        {},
        nullptr,
        {},
        true)
  {
    setUsingNativeTitleBar(true);
    setTitleBarButtonsRequired(juce::DocumentWindow::allButtons, false);
    setResizable(true, false);
    setResizeLimits(920, 500, 4096, 2160);

    if (const auto* display = juce::Desktop::getInstance().getDisplays().getPrimaryDisplay()) {
      const auto area = display->userArea;
      const int w = juce::jmin(1480, juce::jmax(940, area.getWidth() - 40));
      const int h = juce::jmin(820, juce::jmax(520, area.getHeight() - 60));
      setSize(w, h);
      centreWithSize(w, h);
    }

    if (auto* holder = getPluginHolder()) {
      if (auto* proc = dynamic_cast<TheCEOAudioProcessor*>(holder->processor.get())) {
        proc->onOpenStandaloneSettings = []() {
          if (auto* h = juce::StandalonePluginHolder::getInstance()) {
            h->showAudioSettingsDialog();
          }
        };
      }
    }
  }

  ~CeoStandaloneWindow() override {
    if (auto* holder = getPluginHolder()) {
      if (auto* proc = dynamic_cast<TheCEOAudioProcessor*>(holder->processor.get())) {
        proc->onOpenStandaloneSettings = nullptr;
      }
    }
  }
};

class CeoStandaloneApp : public juce::JUCEApplication {
public:
  CeoStandaloneApp() = default;

  const juce::String getApplicationName() override { return JucePlugin_Name; }
  const juce::String getApplicationVersion() override { return JucePlugin_VersionString; }
  bool moreThanOneInstanceAllowed() override { return true; }

  void initialise(const juce::String&) override {
    juce::PropertiesFile::Options options;
    options.applicationName     = getApplicationName();
    options.filenameSuffix      = ".settings";
    options.osxLibrarySubFolder = "Application Support";
    options.folderName          = "CEO Audio";
    appProperties.setStorageParameters(options);

    mainWindow = std::make_unique<CeoStandaloneWindow>(
      getApplicationName(),
      juce::Colour(0xff24272d),
      appProperties.getUserSettings(),
      false
    );

    mainWindow->setVisible(true);

   #if JUCE_WINDOWS
    if (auto* peer = mainWindow->getPeer()) {
      if (HWND hwnd = static_cast<HWND>(peer->getNativeHandle())) {
        LONG_PTR style = ::GetWindowLongPtrW(hwnd, GWL_STYLE);
        style |= (WS_MAXIMIZEBOX | WS_MINIMIZEBOX | WS_THICKFRAME | WS_CAPTION | WS_SYSMENU);
        ::SetWindowLongPtrW(hwnd, GWL_STYLE, style);
        ::SetWindowPos(hwnd, nullptr, 0, 0, 0, 0,
                       SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_FRAMECHANGED);
        ::ShowWindow(hwnd, SW_SHOWMAXIMIZED);
      }
    }
   #endif
  }

  void shutdown() override {
    mainWindow = nullptr;
    appProperties.closeFiles();
  }

  void systemRequestedQuit() override {
    quit();
  }

private:
  juce::ApplicationProperties appProperties;
  std::unique_ptr<CeoStandaloneWindow> mainWindow;
};

} // namespace

START_JUCE_APPLICATION(CeoStandaloneApp)
