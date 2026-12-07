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
