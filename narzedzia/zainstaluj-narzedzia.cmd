@echo off
setlocal EnableDelayedExpansion
title pdfogarniam - instalacja narzedzi do budowania
echo ============================================================
echo  pdfogarniam - instalacja narzedzi (okolo 10-20 minut)
echo  1. Kompilator C++ (Visual Studio Build Tools 2026)
echo  2. Rust (rustup) + cele Androida
echo  3. Java 17 (Microsoft OpenJDK)
echo  4. Android SDK + NDK w C:\Android\Sdk
echo  Windows moze zapytac o zgode administratora - kliknij Tak.
echo ============================================================
echo.

echo [1/4] Visual Studio Build Tools (C++)...
winget install --id Microsoft.VisualStudio.BuildTools -e --source winget --accept-package-agreements --accept-source-agreements --override "--passive --wait --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"
echo krok 1 zakonczony (kod %ERRORLEVEL%)
echo.

echo [2/4] Rust...
winget install --id Rustlang.Rustup -e --source winget --accept-package-agreements --accept-source-agreements
set "CARGO_BIN=%USERPROFILE%\.cargo\bin"
"%CARGO_BIN%\rustup.exe" default stable
"%CARGO_BIN%\rustup.exe" target add aarch64-linux-android armv7-linux-androideabi i686-linux-android x86_64-linux-android
"%CARGO_BIN%\rustc.exe" --version
echo krok 2 zakonczony
echo.

echo [3/4] Java 17...
winget install --id Microsoft.OpenJDK.17 -e --source winget --accept-package-agreements --accept-source-agreements
set "JAVA_HOME="
for /d %%D in ("C:\Program Files\Microsoft\jdk-17*") do set "JAVA_HOME=%%~D"
if not defined JAVA_HOME (
  echo BLAD: nie znalazlem Javy 17 w C:\Program Files\Microsoft. Zrob zrzut tego okna dla Claude.
  pause
  exit /b 1
)
echo Java: %JAVA_HOME%
echo krok 3 zakonczony
echo.

echo [4/4] Android SDK do C:\Android\Sdk...
set "ANDROID_HOME=C:\Android\Sdk"
if not exist "%ANDROID_HOME%\cmdline-tools\latest\bin\sdkmanager.bat" (
  mkdir "%ANDROID_HOME%\cmdline-tools" 2>nul
  curl.exe -L -o "%TEMP%\android-cmdline-tools.zip" https://dl.google.com/android/repository/commandlinetools-win-17093898_latest.zip
  tar.exe -xf "%TEMP%\android-cmdline-tools.zip" -C "%ANDROID_HOME%\cmdline-tools"
  move "%ANDROID_HOME%\cmdline-tools\cmdline-tools" "%ANDROID_HOME%\cmdline-tools\latest"
  del "%TEMP%\android-cmdline-tools.zip"
)
set "SDKM=%ANDROID_HOME%\cmdline-tools\latest\bin\sdkmanager.bat"
echo.
echo Teraz Android poprosi o akceptacje licencji Google.
echo Przeczytaj je i wpisz y + Enter przy kazdej, jesli sie zgadzasz.
echo.
call "%SDKM%" --sdk_root=%ANDROID_HOME% --licenses
call "%SDKM%" --sdk_root=%ANDROID_HOME% "platform-tools" "platforms;android-36" "build-tools;37.0.0" "ndk;30.0.16248370"
echo krok 4 zakonczony
echo.

echo Zapisuje zmienne srodowiskowe (ANDROID_HOME, NDK_HOME, JAVA_HOME)...
setx ANDROID_HOME "%ANDROID_HOME%" >nul
setx NDK_HOME "%ANDROID_HOME%\ndk\30.0.16248370" >nul
setx JAVA_HOME "%JAVA_HOME%" >nul

echo.
echo ============================================================
echo  PODSUMOWANIE (zrob zrzut tego okna i wklej Claude):
echo ============================================================
"%CARGO_BIN%\rustc.exe" --version
"%CARGO_BIN%\cargo.exe" --version
"%CARGO_BIN%\rustup.exe" target list --installed
"%JAVA_HOME%\bin\java.exe" -version
if exist "%ANDROID_HOME%\ndk\30.0.16248370\source.properties" (echo NDK: OK) else (echo NDK: BRAK)
if exist "%ANDROID_HOME%\platform-tools\adb.exe" (echo platform-tools: OK) else (echo platform-tools: BRAK)
"C:\Program Files (x86)\Microsoft Visual Studio\Installer\vswhere.exe" -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
echo.
echo Gotowe. Mozesz zamknac to okno.
pause
