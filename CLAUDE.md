# CLAUDE.md — pdfogarniam

Darmowa aplikacja do edycji PDF i zamiany dokumentów na PDF z lokalnym AI. Przed pracą przeczytaj: `README.md`, `docs/plan.md`, `docs/architektura.md`, `docs/bezpieczenstwo.md`, `docs/pulapki.md`.

## Zasady

1. **Jeden silnik PDF** (EmbedPDF/PDFium w WebAssembly) dla wszystkich systemów. Nie dodawaj drugiej biblioteki, która modyfikuje PDF.
2. **Jeden schemat operacji.** Każda zmiana w PDF (przycisk, AI, MCP) to operacja ze schematu; nowa operacja = test na plikach wzorcowych.
3. **AI tylko proponuje.** Odpowiedzi modeli wymuszone schematem JSON; operacje usuwające wymagają zatwierdzenia w aplikacji.
4. **Żadnego ruchu sieciowego** poza pobraniem modelu, aktualizacją i Dokumentem Google na żądanie. Bez telemetrii.
5. **Licencje zgodne z Apache-2.0.** Żadnych zależności AGPL/GPL/PolyForm (MuPDF, Ghostscript, iText).
6. **Margines błędu modeli tylko z pomiarów** (`testy/polecenia/`), nigdy z deklaracji producentów.
7. **Teksty interfejsu w pliku tłumaczeń**, po polsku, prosto, bez żargonu.
8. Na Windows w aplikacji Claude: instalatory uruchamia użytkownik (powłoka Claude działa w kontenerze MSIX). Pliki `.cmd` zapisuj z końcami CRLF.
9. Po każdym etapie: testy, niezależny przegląd, wpis w `docs/pulapki.md`, gdy coś zaskoczyło.
