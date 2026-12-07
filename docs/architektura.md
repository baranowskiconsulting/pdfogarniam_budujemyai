# Architektura

## W jednym zdaniu

Jedna aplikacja internetowa (interfejs + silnik PDF w WebAssembly) zamknięta w **Tauri 2** na Windows, macOS i Androida oraz podawana jako **PWA** na iPhone'a; rdzeń w Rust obsługuje pliki, AI, konwersję, mowę i łącznik z Claude.

## Warstwy

```
┌───────────────────────────── interfejs (TypeScript) ─────────────────────────────┐
│ przeglądarka PDF + narzędzia │ chmurka czatu (głos/tekst) │ menedżer modeli + „+” │
├──────────────────────────────────────────────────────────────────────────────────┤
│ silnik PDF: EmbedPDF (PDFium w WebAssembly) — JEDEN dla wszystkich systemów      │
│ wykonawca operacji: lista operacji JSON → zmiany → historia „Cofnij”             │
├───────────────── most platformy (to samo API, różne wykonanie) ──────────────────┤
│ Tauri (Rust): pliki, Ollama, office2pdf/Typst, Whisper, LibreOffice, MCP         │
│ Android (Kotlin): LiteRT-LM, mowa offline, „Udostępnij”                          │
│ PWA (iPhone): File System / pobierz-udostępnij, model w przeglądarce (po próbie) │
└──────────────────────────────────────────────────────────────────────────────────┘
```

## Zasady projektowe

1. **Jeden silnik PDF.** Wszystkie operacje na PDF (adnotacje, zaczernianie, formularze, strony, scalanie, „zakryj i wpisz”) robi EmbedPDF/PDFium w WebAssembly. Dzięki temu nie ma dwóch kopii dokumentu do synchronizacji, cofanie działa wszędzie, a wersja na iPhone'a nie traci funkcji.
2. **Jeden format zmian.** Przyciski, lokalny model AI i Claude (MCP) tworzą tę samą **listę operacji** (JSON wg jednego schematu, np. `usun_strony`, `obroc_strony`, `dodaj_komentarz`, `zaczernij_wzorzec`, `zamien_tekst`). Lista zasila podgląd, wykonanie i historię „Cofnij”. Model nigdy nie dotyka bajtów pliku.
3. **AI tylko proponuje.** Odpowiedź modelu jest wymuszona schematem JSON (Ollama `format`, LiteRT-LM constrained decoding). Operacje usuwające coś zawsze wymagają zatwierdzenia przez człowieka. Zapis domyślnie do nowego pliku.
4. **Dane wrażliwe znajduje kod, nie model.** PESEL, NIP (z sumą kontrolną), telefony i e-maile wykrywa deterministyczny kod; model wybiera jedynie „zaczernij PESEL”.
5. **Lokalnie znaczy lokalnie.** Okno aplikacji ma zablokowane połączenia zewnętrzne (CSP `connect-src`); Ollamę woła Rust, nie przeglądarka; lista dozwolonych modeli wyklucza modele chmurowe Ollamy (`:cloud`).

## Konwersja dokumentów

| Format | Silnik | Uwagi |
|---|---|---|
| DOCX, XLSX, PPTX | `office2pdf` (Rust, Apache-2.0, skład Typst) | wersja przypięta, pliki wzorcowe w testach |
| DOCX, ODT (wierna) | LibreOffice, jeśli zainstalowany | wywołanie jako osobny program (MPL-2.0) |
| Markdown | Typst | |
| Dokument Google | pobranie DOCX z linku udostępnionego | internet tylko na ten krok |

## Wybrane technologie i dlaczego

| Potrzeba | Wybór | Odrzucone |
|---|---|---|
| Aplikacja na 3 systemy + iPhone | Tauri 2 + PWA | Electron (ciężki), Flutter (brak gotowego edytora PDF), Capacitor+Electron (dwa środowiska) |
| Edycja PDF | EmbedPDF (Apache-2.0) | MuPDF, iText, Ghostscript (AGPL), pdf-lib (porzucony) |
| AI na komputerze | Ollama (MIT) | wbudowany llama.cpp tylko jako zapas dla Bonsai |
| AI na Androidzie | LiteRT-LM (Apache-2.0) | Gemini Nano (brak polskiego) |
| AI na iPhonie | model w przeglądarce (po próbie) | Apple Foundation Models (brak polskiego) |
| Mowa | Whisper (MIT) lokalnie; mowa offline Androida | rozpoznawanie mowy przeglądarki (wysyła nagranie do Google) |
| OCR | Tesseract + słownik polski (Apache-2.0) | |
| Łącznik z Claude | lokalny serwer MCP w paczce `.mcpb` | serwer w internecie (sprzeczny z „lokalnie”) |
