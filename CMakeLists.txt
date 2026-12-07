cmake_minimum_required(VERSION 3.22)
project(TheCEO VERSION 1.0.0)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

if(MSVC)
  add_compile_options(/utf-8 /MP)
  add_compile_definitions(NOMINMAX WIN32_LEAN_AND_MEAN _CRT_SECURE_NO_WARNINGS)
endif()

if(WIN32)
  set(_wv2_search_dirs "")
  if(DEFINED JUCE_WEBVIEW2_PACKAGE_LOCATION AND EXISTS "${JUCE_WEBVIEW2_PACKAGE_LOCATION}")
    list(APPEND _wv2_search_dirs "${JUCE_WEBVIEW2_PACKAGE_LOCATION}")
    file(GLOB _wv2_sub1 "${JUCE_WEBVIEW2_PACKAGE_LOCATION}/Microsoft.Web.WebView2*")
    list(APPEND _wv2_search_dirs ${_wv2_sub1})
  endif()

  if(NOT _wv2_search_dirs)
    find_program(NUGET_EXE NAMES nuget)
    if(NUGET_EXE)
      execute_process(
        COMMAND "${NUGET_EXE}" install "Microsoft.Web.WebView2" -ExcludeVersion -OutputDirectory "${CMAKE_BINARY_DIR}/_deps/Nuget"
        WORKING_DIRECTORY "${CMAKE_CURRENT_SOURCE_DIR}"
      )
    endif()
  endif()

  file(GLOB _wv2_sub2 "${CMAKE_BINARY_DIR}/_deps/Nuget/Microsoft.Web.WebView2*")
  list(APPEND _wv2_search_dirs "${CMAKE_BINARY_DIR}/_deps/Nuget" ${_wv2_sub2})

  find_path(THECEO_WEBVIEW2_INCLUDE_DIR
    NAMES WebView2.h
    PATHS ${_wv2_search_dirs}
    PATH_SUFFIXES build/native/include Microsoft.Web.WebView2/build/native/include
    NO_DEFAULT_PATH
  )

  find_library(THECEO_WEBVIEW2_STATIC_LIB
    NAMES WebView2LoaderStatic
    PATHS ${_wv2_search_dirs}
    PATH_SUFFIXES build/native/x64 Microsoft.Web.WebView2/build/native/x64
    NO_DEFAULT_PATH
  )

  if(THECEO_WEBVIEW2_INCLUDE_DIR)
    get_filename_component(_wv2_native_dir "${THECEO_WEBVIEW2_INCLUDE_DIR}" DIRECTORY)
    get_filename_component(_wv2_build_dir "${_wv2_native_dir}" DIRECTORY)
    get_filename_component(_wv2_pkg_root "${_wv2_build_dir}" DIRECTORY)
    set(WebView2_root_dir "${_wv2_pkg_root}" CACHE PATH "WebView2 NuGet root dir" FORCE)
    set(JUCE_WEBVIEW2_PACKAGE_LOCATION "${_wv2_pkg_root}" CACHE PATH "JUCE WebView2 package location" FORCE)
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
  VST3_CATEGORIES Fx Mastering Dynamics EQ
  VST3_AUTO_MANIFEST TRUE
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

get_filename_component(_repo_root "${CMAKE_CURRENT_SOURCE_DIR}" DIRECTORY)
if(NOT EXISTS "${CMAKE_CURRENT_SOURCE_DIR}/WebAssets/web_dist.zip" AND EXISTS "${_repo_root}/package.json")
  if(NOT EXISTS "${_repo_root}/dist/index.html")
    find_program(NPM_EXE NAMES npm.cmd npm)
    if(NPM_EXE)
      message(STATUS "TheCEO: Building web console UI via ${NPM_EXE}...")
      execute_process(
        COMMAND "${NPM_EXE}" install --legacy-peer-deps
        WORKING_DIRECTORY "${_repo_root}"
      )
      execute_process(
        COMMAND "${NPM_EXE}" run build
        WORKING_DIRECTORY "${_repo_root}"
      )
    endif()
  endif()
  if(EXISTS "${_repo_root}/dist/index.html")
    file(MAKE_DIRECTORY "${CMAKE_CURRENT_SOURCE_DIR}/WebAssets")
    execute_process(
      COMMAND "${CMAKE_COMMAND}" -E tar cf "${CMAKE_CURRENT_SOURCE_DIR}/WebAssets/web_dist.zip" --format=zip .
      WORKING_DIRECTORY "${_repo_root}/dist"
    )
  endif()
endif()

if(EXISTS "${CMAKE_CURRENT_SOURCE_DIR}/WebAssets/web_dist.zip")
  message(STATUS "TheCEO: Embedding WebAssets/web_dist.zip into binary")
  juce_add_binary_data(TheCEOWebAssets SOURCES WebAssets/web_dist.zip)
  target_compile_definitions(TheCEO PUBLIC THECEO_HAS_EMBEDDED_WEB=1)
  target_link_libraries(TheCEO PRIVATE TheCEOWebAssets)
endif()

if(WIN32)
  target_compile_definitions(TheCEO PUBLIC
    JUCE_USE_WIN_WEBVIEW2=1
    JUCE_USE_WIN_WEBVIEW2_WITH_STATIC_LINKING=1
    JUCE_WIN_PER_MONITOR_DPI_AWARE=1
  )
  if(THECEO_WEBVIEW2_INCLUDE_DIR)
    target_include_directories(TheCEO PUBLIC "${THECEO_WEBVIEW2_INCLUDE_DIR}")
  endif()
  if(THECEO_WEBVIEW2_STATIC_LIB)
    target_link_libraries(TheCEO PUBLIC "${THECEO_WEBVIEW2_STATIC_LIB}" version)
  endif()
endif()

if(TARGET TheCEO_Standalone)
  target_sources(TheCEO_Standalone PRIVATE
    Source/CustomStandalone.cpp
  )
  target_compile_definitions(TheCEO_Standalone PRIVATE
    JUCE_USE_CUSTOM_PLUGIN_STANDALONE_APP=1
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
