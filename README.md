# pdfogarniam

Bezpłatna aplikacja **BudujemyAI**, dzięki której komunikujesz się ze swoim plikiem PDF i wyciągasz z niego potrzebne dane. Edytujesz go ręcznie bądź głosowo z AI, które może działać **w pełni lokalnie na Twoim urządzeniu** (Windows, Android): bez konta i bez wysyłania dokumentów do chmury. Jeśli sam wybierzesz tryb Claude, treść dokumentu trafia do Anthropic. Zamiana dokumentów (Word, OpenOffice, Dokumenty Google, Markdown) na PDF jest w przygotowaniu.

Do pobrania na komputery i telefony ze strony **[pdfogarniam.pl](https://pdfogarniam.pl)** (wersja próbna 0.1.0: Windows i Android).

> **Stan (16.12.2026):** wersja próbna 0.1.4 dla Windows i Androida opublikowana na [pdfogarniam.pl](https://pdfogarniam.pl). Działa: edycja tekstu, AI GO na zaznaczonym fragmencie, czat z dokumentem, tryb lokalny (model Gemma 4 E4B pobierany jednym przyciskiem albo Ollama) albo Claude, szkice, dyktowanie i druk 600/1200 dpi. Bez pobierania AI działa cała edycja. W przygotowaniu: konwersja dokumentów na PDF, Mac i iPhone. Repozytorium jest prywatne; w przyszłości zostanie otwarte na licencji Apache 2.0. Plan i postęp: [`docs/plan.md`](docs/plan.md).

## Trzy tryby pracy

| Tryb | Co robi | Gdzie są Twoje dane |
|---|---|---|
| **Tylko lokalnie, bez AI** | pełna edycja PDF i zamiana dokumentów na PDF | wyłącznie na Twoim urządzeniu |
| **Lokalne AI** | pobierasz mały model AI na urządzenie i mówisz albo piszesz w chmurce czatu, co zmienić w PDF („usuń stronę 3 i zaczernij numery PESEL”) | wyłącznie na Twoim urządzeniu; model działa bez internetu |
| **Hybrydowo z Claude** (tylko komputer) | podłączasz aplikację do swojego Claude Desktop albo Claude Code | treść dokumentów, które Claude czyta, trafia do Anthropic: zobacz [RODO](docs/tryb-hybrydowy-i-rodo.md) |

## Co potrafi (wersja 1, w budowie)

- **Strony:** scalanie, dzielenie, obracanie, usuwanie, zmiana kolejności.
- **Komentarze i zakreślenia** (zwykłe komentarze PDF; przy zapisie opcja „zapisz bez komentarzy”).
- **Tekst, obrazy, podpis odręczny, wypełnianie formularzy.**
- **Poprawianie istniejącego tekstu** metodą „zakryj i wpisz” (stary fragment jest usuwany z pliku, nowy wpisany w to miejsce).
- **Anonimizacja:** trwałe zaczernianie (także wzorce: PESEL, NIP, telefon, e-mail) i **OCR** skanów po polsku.
- **Zamiana na PDF:** DOCX, XLSX, PPTX, Markdown; ODT przez LibreOffice; Dokumenty Google przez pobranie DOCX. Opcjonalnie „Popraw układ z AI”.
- **Edycja tekstu ręcznie:** zaznacz tekst → „Edytuj tekst” albo „Usuń tekst”; „Dodaj tekst” w dowolnym miejscu strony. Nowy tekst bierze krój, pogrubienie, kursywę, rozmiar i kolor zaznaczonego fragmentu; gdy czcionki z pliku nie da się użyć (PDF zwykle ma tylko część jej liter), aplikacja bierze najbliższą z polskimi znakami (Arial, Times, Courier — Liberation; Calibri — Carlito).
- **AI GO na zaznaczeniu:** zaznacz fragment → komentarz albo polecenie (pisane lub dyktowane) → „AI GO” → propozycja do poprawienia → „Zastosuj”.
- **Czat z dokumentem** (ikona 💬): pytania, wyciąganie danych, podsumowania; model odpowiada tylko na podstawie pliku.
- **Dwa tryby AI:** lokalnie (Gemma 4 E4B pobierana jednym przyciskiem w aplikacji — na komputerze przez llama.cpp, na Androidzie przez LiteRT-LM — albo Ollama na komputerze) albo Claude z wyborem modelu (tylko komputer, z informacją RODO). Polecenia dla całego dokumentu tylko z Claude: lista zmian do zatwierdzenia → „Wykonaj zmiany” → „Cofnij” w razie potrzeby.
- **Szkice w aplikacji** (zostają na urządzeniu) i **pobranie zmienionego pliku jako nowy PDF**.
- **Dyktowanie bez internetu:** na Androidzie systemowe rozpoznawanie mowy na telefonie, na komputerze Whisper (pobierany raz, ok. 0,5 GB).

## Systemy

| Funkcja | Windows | Mac | Android | iPhone (Safari) |
|---|---|---|---|---|
| Edycja PDF, zaczernianie | tak | tak | tak | tak |
| Zamiana DOCX/XLSX/PPTX/MD na PDF | tak | tak | tak | do sprawdzenia |
| ODT na PDF | z LibreOffice | z LibreOffice | zapisz jako DOCX | zapisz jako DOCX |
| Lokalne AI i głos | llama.cpp (w aplikacji) albo Ollama + Whisper | Ollama + Whisper | LiteRT-LM | do sprawdzenia |
| Tryb hybrydowy z Claude | tak | tak | nie | nie |

## Prywatność w skrócie

- Aplikacja nie ma telemetrii ani konta. Błędy zapisuje tylko w lokalnym dzienniku.
- W trybie lokalnym łączy się z internetem tylko wtedy, gdy o to poprosisz: pobranie modelu, sprawdzenie aktualizacji, pobranie Dokumentu Google z linku.
- Model AI nie zmienia pliku sam: proponuje listę zmian, a zmiany usuwające coś zawsze zatwierdzasz.

## Dokumentacja (know-how)

- [Plan i etapy](docs/plan.md)
- [Architektura](docs/architektura.md): jak zbudowana jest aplikacja i dlaczego
- [Modele AI](docs/modele.md): które modele, na jakim sprzęcie, jak mierzymy margines błędu
- [Tryb hybrydowy i RODO](docs/tryb-hybrydowy-i-rodo.md)
- [Bezpieczeństwo](docs/bezpieczenstwo.md)
- [Budowanie na każdy system](docs/budowanie.md)
- [Pułapki](docs/pulapki.md): co już nas zaskoczyło

## Licencja

Apache License 2.0, zobacz [`LICENSE`](LICENSE) i [`NOTICE`](NOTICE). Wszystkie zależności muszą mieć licencję zgodną z Apache 2.0 (bez AGPL/GPL).

Autor: Daniel Baranowski, [BudujemyAI](https://budujemyai.pl).
