@echo off
setlocal enabledelayedexpansion
echo ======================================================
echo   The CEO - Private Windows PC Installer
echo ======================================================

set "SRC_DIR=%~dp0"
set "APP_DIR=%LOCALAPPDATA%\Programs\The CEO"
set "USER_VST3=%LOCALAPPDATA%\Programs\Common\VST3"

if exist "%SRC_DIR%The CEO.exe" (
  if not exist "%APP_DIR%" mkdir "%APP_DIR%"
  copy /Y "%SRC_DIR%The CEO.exe" "%APP_DIR%\The CEO.exe" >nul
  echo [OK] Installed private desktop app: %APP_DIR%\The CEO.exe

  powershell -NoProfile -ExecutionPolicy Bypass -Command "$ws = New-Object -ComObject WScript.Shell; $d = [Environment]::GetFolderPath('Desktop'); $s1 = $ws.CreateShortcut((Join-Path $d 'The CEO.lnk')); $s1.TargetPath = '%APP_DIR%\The CEO.exe'; $s1.WorkingDirectory = '%APP_DIR%'; $s1.Description = 'The CEO Mastering Console (Offline)'; $s1.Save(); $sm = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs'; $s2 = $ws.CreateShortcut((Join-Path $sm 'The CEO.lnk')); $s2.TargetPath = '%APP_DIR%\The CEO.exe'; $s2.WorkingDirectory = '%APP_DIR%'; $s2.Description = 'The CEO Mastering Console (Offline)'; $s2.Save()" >nul 2>nul
  echo [OK] Created Desktop and Start Menu shortcuts for The CEO
) else (
  echo [INFO] "The CEO.exe" not found next to this script. Run build_windows.bat first.
)

if exist "%SRC_DIR%The CEO.vst3" (
  if not exist "%USER_VST3%" mkdir "%USER_VST3%"
  xcopy /E /I /Y "%SRC_DIR%The CEO.vst3" "%USER_VST3%\The CEO.vst3" >nul
  echo [OK] Installed VST3 plugin: %USER_VST3%\The CEO.vst3
)

echo.
echo Done! Launch "The CEO" from your Desktop or Start Menu to run privately offline.
pause
