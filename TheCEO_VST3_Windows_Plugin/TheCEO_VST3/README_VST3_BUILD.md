# The CEO — Windows & Cross-Platform VST3 Build Guide

This package contains the complete C++17 JUCE 8 + CMake source project for **The CEO (Compression Equalizing Operations)** VST3 plugin, pre-initialized with your current console settings (112 BPM) and configured for **Windows 10/11 x64 (MSVC + Edge WebView2 static linking)** as well as macOS and Linux.

## Windows 10/11 Build (Recommended)
1. Install **Visual Studio 2022** (with *Desktop development with C++* workload), **CMake 3.22+**, and **Git for Windows**.
2. Extract this zip and double-click **`build_windows.bat`** (or run it in PowerShell/CMD).
3. The script builds **`The CEO.vst3`** (x64) and **`The CEO.exe`** into `dist_windows\` and automatically installs the VST3 into `%LOCALAPPDATA%\Programs\Common\VST3\The CEO.vst3` (no Admin elevation needed, scanned by Ableton Live, FL Studio, Reaper, Cubase, and Studio One).
4. Optional system-wide install: copy `dist_windows\The CEO.vst3` to `C:\Program Files\Common Files\VST3\The CEO.vst3`.

## Windows WebView2 Compatibility
- Enabled `JUCE_USE_WIN_WEBVIEW2=1` and `JUCE_USE_WIN_WEBVIEW2_WITH_STATIC_LINKING=1` in `CMakeLists.txt`.
- Configured explicit `Backend::webview2` with a writable `%TEMP%\TheCEO_VST3_WebView2` user-data folder in `Source/PluginEditor.cpp` so DAW hosts never hit Program Files write-permission errors.

## macOS / Linux Build Commands
```bash
cmake -B build -DCMAKE_BUILD_TYPE=Release
cmake --build build --config Release --parallel
```
