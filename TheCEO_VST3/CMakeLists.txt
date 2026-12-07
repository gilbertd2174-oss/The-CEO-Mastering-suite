cmake_minimum_required(VERSION 3.22)
project(TheCEO VERSION 1.0.0)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

if(MSVC)
  add_compile_options(/utf-8 /MP)
  add_compile_definitions(NOMINMAX WIN32_LEAN_AND_MEAN _CRT_SECURE_NO_WARNINGS)
endif()

if(WIN32 AND NOT DEFINED JUCE_WEBVIEW2_PACKAGE_LOCATION)
  find_program(NUGET_EXE NAMES nuget)
  if(NUGET_EXE)
    execute_process(
      COMMAND "${NUGET_EXE}" install "Microsoft.Web.WebView2" -ExcludeVersion -OutputDirectory "${CMAKE_BINARY_DIR}/_deps/Nuget"
      WORKING_DIRECTORY "${CMAKE_CURRENT_SOURCE_DIR}"
    )
    set(JUCE_WEBVIEW2_PACKAGE_LOCATION "${CMAKE_BINARY_DIR}/_deps/Nuget/Microsoft.Web.WebView2")
  endif()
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
  NEEDS_WEBVIEW2 TRUE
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

juce_generate_juce_header(TheCEO)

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
