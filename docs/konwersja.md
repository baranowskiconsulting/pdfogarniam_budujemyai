# Konwersja dokumentów na PDF — próba etapu 0 (2026-12-08)

Pliki próbne: `testy/pliki-wzorcowe/konwersja/` (generator `testy/narzedzia/zrob_wzorce_konwersji.py`, dane fikcyjne).
Wyniki: `testy/konwersja/wyniki/`. Zbliżenia do oceny: vault `16 PDFogarniam/konwersja-proba-2026-12-08/`.

## Narzędzia (wszystko lokalnie, bez internetu przy konwersji)

| Format | Narzędzie | Licencja | Czas (Windows, plik próbny) |
|---|---|---|---|
| DOCX, XLSX, PPTX | `office2pdf` 0.11.1 (Rust, skład Typst) | Apache-2.0 | 0,2–0,3 s |
| Markdown | Typst 0.15.1 + pakiet `@preview/cmarker` 0.1.10 (`testy/konwersja/markdown.typ`) | Apache-2.0 / MIT | 0,14 s (pierwszy raz pakiet pobiera się z packages.typst.org — w aplikacji trzeba go dołączyć, żeby działało bez internetu) |
| ODT | brak w `office2pdf` („unsupported file format: odt”) | — | — |

Polecenia z próby:

```
office2pdf --xlsx-ui-script latin -o wynik.pdf plik.docx|xlsx|pptx
MSYS_NO_PATHCONV=1 typst compile --root . --font-path app/public/czcionki --input plik=/ścieżka/do.md testy/konwersja/markdown.typ wynik.pdf
```

## Wyniki

| Plik | Ocena | Co dobrze | Co źle |
|---|---|---|---|
| DOCX (oferta) | bardzo dobrze | logo, nagłówki w kolorach motywu, pogrubienia/kursywa/podkreślenie i kolor, listy punktowane i numerowane, tabela z cieniowaniem nagłówka i scaloną komórką, wyrównanie do prawej, stopka z numerem strony, podział strony, cytat, polskie litery | lista drugiego poziomu wychodzi jak pierwszego (brak wcięcia) |
| PPTX (4 slajdy) | dobrze | 16:9, tytuły, punkty z poziomami, tabela ze stylem, obrazek, kolorowy tekst, polskie litery | — |
| Markdown | bardzo dobrze | nagłówki, listy zagnieżdżone, tabela z wyrównaniem, cytat, blok kodu, kod w linii, przekreślenie, linia pozioma, numer strony | link wychodzi jako zwykły tekst (bez podkreślenia) — do ustawienia w szablonie |
| XLSX (2 arkusze) | słabo | tytuł w kolorze, tło nagłówka, ramki, zawijanie tekstu, oba arkusze | **kwoty w zapisie angielskim** („4,800.00 zł” zamiast „4 800,00 zł”); szeroka tabela dzielona na dwie strony (Excel też tak drukuje bez „dopasuj do strony”); formuły bez zapisanych wyników drukują się puste — pliki z Excela mają wyniki zapisane, więc to dotyczy tylko plików z generatorów |
| ODT | dobrze przez LibreOffice | tytuł w kolorze, pogrubienia, lista, tabela z tłem nagłówka i ramkami, kursywa, polskie litery | `office2pdf` nie obsługuje ODT; bez LibreOffice — komunikat „zapisz jako DOCX” |
| Dokument Google | bardzo dobrze | pobranie `…/export?format=docx` z linku „każdy z linkiem” (0,7 s), potem jak DOCX; wynik office2pdf i LibreOffice identyczny z PDF-em z samego Google (to samo łamanie wierszy) | dokument próbny był prostym tekstem (bez tabel i obrazów); prywatny dokument trzeba pobrać jako DOCX ręcznie |

## Wnioski na etap 3

1. DOCX, PPTX i Markdown: `office2pdf` + Typst wystarczą (jakość, szybkość, licencje, czysty Rust — działa też na Androidzie).
2. XLSX: przed wydaniem poprawić polski zapis liczb (zgłoszenie do autora `office2pdf` albo własna poprawka formatu liczb) i dodać opcję „dopasuj do szerokości strony”.
3. Pakiet `cmarker` dołączyć do aplikacji (bez pobierania przy pierwszej konwersji).
4. ODT: LibreOffice, jeśli jest; inaczej komunikat „zapisz jako DOCX” (decyzja z planu — bez własnego konwertera ODT).
5. Do porównania z oryginałem potrzebny wzorzec z Worda/Excela — na tym komputerze nie ma Office ani LibreOffice; Daniel ocenia zbliżenia wzrokiem.

## Porównanie z LibreOffice 26.8.3 (2026-12-08, Daniel zainstalował)

`soffice --headless --convert-to pdf` (osobny profil w `C:\dev\_tmp\pdfogarniam\lo-profil`). Czas: 1,3–1,9 s na plik (pierwsze uruchomienie 7 s).

| Format | office2pdf | LibreOffice |
|---|---|---|
| DOCX | prawie identyczny wynik (te same łamania w tabeli, stopka, kolory) | wzorzec |
| XLSX | kwoty po angielsku, formuły bez zapisanych wyników puste | **kwoty po polsku („4 800,00 zł”), przelicza formuły** |
| PPTX | dobrze | dobrze |
| ODT | nie obsługuje | dobrze |

Wniosek: domyślnie `office2pdf` (szybko, w aplikacji, także na Androidzie); gdy na komputerze jest LibreOffice — przycisk „wierna konwersja” i automatycznie dla ODT oraz XLSX (polski zapis liczb, przeliczone formuły). Zbliżenia: `7-odt-libreoffice`, `8-xlsx-porownanie`, `9-docx-porownanie` w `16 PDFogarniam/konwersja-proba-2026-12-08/`.

## Dokument Google (2026-12-08, link od Daniela)

Dokument z linkiem „każdy z linkiem może wyświetlać”: `https://docs.google.com/document/d/<ID>/export?format=docx` → 200, DOCX 8 KB w 0,7 s (bez logowania). Porównanie z `export?format=pdf` (wzorzec Google): office2pdf i LibreOffice dają tę samą stronę, z tymi samymi końcami wierszy. Treść dokumentu jest prywatna — nie trafiła do repo; zbliżenia `10-google-cala-strona`, `11-google-zblizenie` tylko w vaulcie.
