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

## Android, macOS, iPhone

Opis w kolejnych etapach (6 i 7).
