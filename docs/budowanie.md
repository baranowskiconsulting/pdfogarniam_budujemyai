# Budowanie

> Uzupełniane w trakcie etapów. Stan: etap 0.

## Windows (komputer deweloperski)

Wymagane:
- Node.js 24+
- Visual Studio Build Tools (obciążenie „C++ build tools”)
- Rust (rustup, kanał stable) + cele Androida: `aarch64-linux-android armv7-linux-androideabi i686-linux-android x86_64-linux-android`
- Java 17 (Microsoft OpenJDK)
- Android SDK w `C:\Android\Sdk`: `platform-tools`, `platforms;android-36`, `build-tools;37.0.0`, `ndk;30.0.16248370`
- zmienne `ANDROID_HOME`, `NDK_HOME`, `JAVA_HOME`
- Ollama (do AI na komputerze)

Wszystko poza Node.js i Ollamą instaluje skrypt `narzedzia/zainstaluj-narzedzia.cmd` (uruchamiany dwuklikiem; licencje Androida akceptuje użytkownik).

**Uwaga dla Claude Code w aplikacji Claude na Windows:** powłoka Claude działa w kontenerze MSIX. Instalacje do `AppData` z tej powłoki nie są widoczne dla programów użytkownika. Dlatego SDK Androida leży w `C:\Android\Sdk`, a instalatory uruchamia użytkownik.

## Uruchomienie (Windows)

```
cd app
npm install
npm run dev                       # wersja w przeglądarce (http://127.0.0.1:5791)
npx tauri dev                     # okno aplikacji z podglądem zmian
npx tauri build --debug --no-bundle   # plik app/src-tauri/target/debug/pdfogarniam.exe
```

W powłoce Claude dodaj `$HOME/.cargo/bin` do `PATH` (zmienne z `setx` widać dopiero w nowych oknach).

Test okna bez klikania: uruchom exe z `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9333` i wykonuj JS w stronie przez protokół DevTools (`http://127.0.0.1:9333/json`). Tylko na komputerze deweloperskim.

## Android (APK próbny)

```
# Git Bash, z folderu app (w powłoce Claude także TMP/TEMP i JAVA_TOOL_OPTIONS z docs/pulapki.md)
export ANDROID_HOME=C:/Android/Sdk NDK_HOME=C:/Android/Sdk/ndk/30.0.16248370 JAVA_HOME="C:/Program Files/Microsoft/jdk-17.0.21.103-hotspot"
npx tauri android build --debug --apk --target aarch64
# wynik: src-tauri/gen/android/app/build/outputs/apk/universal/debug/app-universal-debug.apk
```

Emulator (bez telefonu, przyspieszenie WHPX): obraz `system-images;android-35;google_apis;x86_64` (przez `--package_file`), AVD `proba35` w `C:\Android\avd` (`ANDROID_AVD_HOME`). Start: `emulator -avd proba35 -no-window -no-audio -gpu swiftshader_indirect`; APK z `--target x86_64`; zrzuty `adb exec-out screencap -p`; JS w stronie przez `adb forward tcp:9334 localabstract:webview_devtools_remote_<pid>` (wersja debug). W Git Bash ustaw `MSYS_NO_PATHCONV=1`, inaczej `/sdcard/...` zamienia się w ścieżkę Windows. Zapora Windows pyta o dostęp `adb` do sieci: nie jest potrzebny (Anuluj).

Telefon: plik przez Tailscale (`python -m http.server <port> --bind <adres Tailscale komputera>`), instalacja z przeglądarki telefonu.

## macOS, iPhone

Opis w etapie 7.
