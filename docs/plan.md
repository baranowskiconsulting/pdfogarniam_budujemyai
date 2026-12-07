# Plan i etapy

Plan zatwierdzony 2026-12-07. Każdy etap kończy się punktem **STOP**: wynik jest pokazywany właścicielowi, który decyduje o następnym kroku. Po każdym etapie: niezależny przegląd kodu, testy automatyczne, commit.

## Decyzje właściciela (2026-12-07)

| Temat | Decyzja |
|---|---|
| Funkcje PDF w wersji 1 | strony i komentarze; tekst, obrazy, podpis, formularze; poprawianie istniejącego tekstu; anonimizacja i OCR |
| Komentarze | zwykłe komentarze PDF; przy zapisie opcja „zapisz bez komentarzy” |
| iPhone | bez konta Apple Developer na start, więc wersja z Safari (PWA) |
| Model biznesowy | aplikacja darmowa |
| Pobieranie | bez e-maila; obok zaproszenie do newslettera |
| Kolejność systemów | Windows, Android, Mac, iPhone |
| Podpis kodu Windows | na start bez podpisu (instrukcja na stronie); Certum Open Source po otwarciu kodu |
| Licencja | Apache 2.0 w przyszłości; teraz repo prywatne |
| Bonsai 8B | wchodzi do aplikacji jako najlżejszy model |
| Informacja RODO | ma charakter informacji: nie blokuje, nie nakazuje, przycisk „Rozumiem” |

## Etapy

0. **Próby** (3–5 sesji): repo; Bonsai w Ollamie; szkielet Tauri + EmbedPDF na Windows; mała aplikacja Android (EmbedPDF + „Udostępnij” + mowa + Gemma 4 E2B przez wtyczkę Kotlin) na prawdziwym telefonie; konwersja przykładowych dokumentów; pierwszy pomiar marginesu błędu modeli (100 poleceń); Whisper po polsku; próba modelu i konwersji w Safari na iPhonie.
1. **Edytor PDF na Windows**: funkcje ręczne, schemat operacji, otwieranie dwuklikiem, zapis z/bez komentarzy, aktualizator, jasny i ciemny motyw.
2. **„Zakryj i wpisz”, zaczernianie (wzorce PESEL/NIP/telefon/e-mail), OCR**, z testem, że zaczernione dane naprawdę znikają z pliku.
3. **Konwersja dokumentów** + „Popraw układ z AI”.
4. **Lokalne AI na komputerze**: Ollama, menedżer modeli, czat głosowy, podgląd i cofanie, panel „+” ze zmierzonymi wynikami (ok. 300 poleceń).
5. **Tryb hybrydowy z Claude**: paczka `.mcpb`, polecenie dla Claude Code, bezpieczny kanał do aplikacji, informacja RODO.
6. **Android (APK)**.
7. **Mac** (bez podpisu Apple) i **wersja z Safari na iPhone'a**.
8. **Strona pdfogarniam.pl**, pliki instalacyjne, domena; uzupełnione know-how.

## Świadomie poza wersją 1

Przelewanie tekstu w akapicie przy poprawianiu, własny konwerter ODT, Linux, App Store i Sklep Play, wersja płatna, synchronizacja między urządzeniami, tryb hybrydowy na telefonie, wersja angielska, podpis kwalifikowany.
