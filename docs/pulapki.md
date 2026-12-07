# Pułapki

Rzeczy, które zaskoczyły nas przy budowie. Każda z datą i sposobem ominięcia.

- **2026-12-07 — Wbudowane AI telefonów nie mówi po polsku.** Apple Foundation Models (iOS) i Gemini Nano (Android) nie obsługują polskiego. Modele pobieramy sami (LiteRT-LM na Androidzie).
- **2026-12-07 — iPhone bez konta Apple Developer.** Instalacja aplikacji prosto ze strony w UE (Web Distribution) wymaga m.in. 1 mln instalacji albo akredytywy 1 mln USD. Zostaje PWA z Safari albo App Store/TestFlight z kontem za 99 USD/rok.
- **2026-12-07 — Android od 2027.** Google wymaga weryfikacji wydawcy także dla APK spoza Sklepu Play. Konto w Android Developer Console przed 2027.
- **2026-12-07 — Rozpoznawanie mowy w przeglądarce.** Web Speech API w Chromium/WebView2 wysyła nagranie do Google. Nie używamy.
- **2026-12-07 — Plik `.gdoc`.** To tylko link do dokumentu w chmurze, nie treść. Konwersja wymaga pobrania DOCX.
- **2026-12-07 — Qwen4.** W Ollamie jest tylko w rozmiarze 35B-A3B (36 GB). Na laptopy mały odpowiednik to Qwen3.5 4B.
- **2026-12-07 — macOS 15+ bez podpisu Apple.** „Otwórz mimo to” jest tylko w Ustawieniach → Prywatność i ochrona.
- **2026-12-07 — EmbedPDF: nowe adnotacje drukują się domyślnie** (`print: true`). Narzędzia komentarzy muszą tworzyć je z `print: false`.
- **2026-12-07 — Bielik w Ollamie a schemat JSON.** Każdy `format` (także `"json"`) kończy się błędem „Failed to initialize samplers”. Pomiar z `--bez-schematu` i warstwą porządkującą.
- **2026-12-07 — Ollama trzyma model w trybie z ostatniego wywołania.** Po zapytaniu z `num_gpu: 0` kolejne zapytania bez tej opcji dalej szły na procesorze. Przed zmianą trybu: `ollama stop <model>`.
- **2026-12-07 — Gradle w powłoce Claude (kontener MSIX): „Could not connect to the Gradle daemon … Unable to establish loopback connection”.** Java łączy procesy przez gniazda w folderze tymczasowym, a `%TEMP%` jest przekierowany do kontenera. Budować z `TMP`/`TEMP` = `C:\dev\_tmp\pdfogarniam` i `JAVA_TOOL_OPTIONS=-Djdk.net.unixdomain.tmpdir=C:/dev/_tmp/pdfogarniam -Djava.io.tmpdir=C:/dev/_tmp/pdfogarniam`.
- **2026-12-07 — Android: Gradle woła `npm run tauri`.** W `app/package.json` musi być skrypt `"tauri": "tauri"`.
- **2026-12-07 — Android 15+: przyciski u góry nie reagowały.** Szablon Tauri włącza `enableEdgeToEdge()`, więc strona rysuje się pod paskiem stanu, a stuknięcia w tym pasie przejmuje system. Na S24 „Otwórz PDF” nic nie robił. Naprawa w `MainActivity.kt`: odsunięcie treści o wcięcia pasków systemu, wycięcia ekranu i klawiatury (`ViewCompat.setOnApplyWindowInsetsListener`).
- **2026-12-07 — Android zwraca pliki jako `content://…` bez nazwy.** Nazwa z adresu to np. `document%3A1000000016`. Prawdziwą nazwę podaje system (`OpenableColumns.DISPLAY_NAME`) przez naszą wtyczkę `PlikiPlugin.kt` i polecenie `nazwa_pliku`. Polecenie Rust, które woła wtyczkę Kotlin, musi być `async` (nie w wątku głównym).
- **2026-12-07 — Test „Udostępnij” poleceniem `adb shell am start -a SEND --eu android.intent.extra.STREAM …` daje „no access”.** `am` nie przenosi pliku do ClipData, więc system nie nadaje uprawnienia. Prawdziwe „Udostępnij” z aplikacji Pliki działa; testować przez interfejs.
- **2026-12-07 — `sdkmanager.bat` i średniki.** Nazwy pakietów z `;` (np. obraz systemu) rozbija `cmd`. Podawać je w pliku: `sdkmanager --package_file=pakiety.txt`.
- **2026-12-07 — LiteRT-LM 0.17+ wymaga Kotlina 2.3+, a szablon Tauri ma 2.2.** Podniesienie wersji tylko w `build.gradle.kts` nie wystarcza: `buildSrc` ciągnie AGP z własnym Kotlinem. Trzeba dopisać `org.jetbrains.kotlin:kotlin-gradle-plugin:2.4.0` także w `gen/android/buildSrc/build.gradle.kts`.
- **2026-12-07 — Gemma 4 E2B bez wymuszonego schematu.** Pisze `{"operacje": ["usun_strony": [3]]}` albo blok ```json; wynik 0%. Na telefonie zawsze `ResponseFormat.json(schemat)`.
- **2026-12-07 — Mowa na Androidzie.** Tylko `SpeechRecognizer.createOnDeviceSpeechRecognizer` (Android 12+); zwykły `SpeechRecognizer` może wysłać nagranie do chmury. Język sprawdzamy `checkRecognitionSupport` (Android 13+). Brak polskiego offline = komunikat, bez przełączania na chmurę.
- **2026-12-08 — APK rośnie po kolejnych budowaniach (180 → 327 MB).** Pakowanie przyrostowe zostawia w pliku nieużywane fragmenty. Przed wersją dla telefonu usunąć `gen/android/app/build/outputs/apk` i `build/intermediates/apk`.
- **2026-12-08 — Panel w kolumnie z `max-height` i `overflow`.** Elementy flex ściskały się do jednej linijki (pole polecenia, wynik AI). Dzieci panelu: `flex-shrink: 0`. Sprawdzać na zrzucie w pionie 412 px przed wysłaniem.
- **2026-12-08 — Luźny schemat przepuszcza zmyślone pola.** Gemma 4 E4B na S24 w 25 odpowiedziach pisała `"pola": [...]` zamiast `"strony"` i wypadła na 71%, choć rodzaj operacji trafiała w 96/100. Schemat `operacje.v1.json`: każda operacja osobno (`anyOf`), pola wymagane, `additionalProperties: false`. LiteRT-LM (LLGuidance) obsługuje go bez spowolnienia.
- **2026-12-08 — Wolny pomiar w Ollamie ≠ wina schematu.** Pomiar szedł 35–125 s/polecenie, bo kartę graficzną zajmował inny duży model (Qwen4 35B, uruchomiony poza sesją). Przed pomiarem: `ollama ps` i `nvidia-smi`; nie zatrzymywać cudzych modeli ani procesów.
