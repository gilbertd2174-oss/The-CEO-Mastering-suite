@echo off
setlocal enabledelayedexpansion
echo ======================================================
echo   The CEO - Windows x64 VST3 Build Script (JUCE 8)
echo ======================================================

where cmake >nul 2>nul
if errorlevel 1 (
  echo [ERROR] CMake not found. Install CMake 3.22+ from https://cmake.org/download/
  pause
  exit /b 1
)

where git >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Git not found. Install Git for Windows from https://git-scm.com/
  pause
  exit /b 1
)

echo Configuring Visual Studio x64 build...
cmake -B build_win -G "Visual Studio 17 2022" -A x64
if errorlevel 1 (
  echo Trying default CMake generator...
  cmake -B build_win -DCMAKE_BUILD_TYPE=Release
  if errorlevel 1 (
    echo [ERROR] CMake configuration failed. Make sure Visual Studio 2022 C++ Desktop tools are installed.
    pause
    exit /b 1
  )
)

echo Building The CEO VST3 and Standalone (.exe)...
cmake --build build_win --config Release --parallel
if errorlevel 1 (
  echo [ERROR] Build failed.
  pause
  exit /b 1
)

if not exist "dist_windows" mkdir "dist_windows"
if exist "build_win\TheCEO_artefacts\Release\VST3\The CEO.vst3" (
  xcopy /E /I /Y "build_win\TheCEO_artefacts\Release\VST3\The CEO.vst3" "dist_windows\The CEO.vst3" >nul
)
if exist "build_win\TheCEO_artefacts\Release\Standalone\The CEO.exe" (
  copy /Y "build_win\TheCEO_artefacts\Release\Standalone\The CEO.exe" "dist_windows\The CEO.exe" >nul
)

set "USER_VST3=%LOCALAPPDATA%\Programs\Common\VST3"
if not exist "%USER_VST3%" mkdir "%USER_VST3%"
if exist "dist_windows\The CEO.vst3" (
  xcopy /E /I /Y "dist_windows\The CEO.vst3" "%USER_VST3%\The CEO.vst3" >nul
  echo [OK] Installed VST3 to: %USER_VST3%\The CEO.vst3
)

echo.
echo Build complete! Output files are in .\dist_windows\
echo Also copy "The CEO.vst3" to C:\Program Files\Common Files\VST3\ if needed by your DAW.
pause
