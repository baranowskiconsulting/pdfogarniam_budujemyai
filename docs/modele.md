# Modele AI

> Lista startowa (2026-12-07). Ostateczna po pomiarach z etapu 0. Kolumna „margines błędu” wypełnia się **wyłącznie zmierzonymi wynikami** z naszego zestawu polskich poleceń — nie z deklaracji producentów.

## Komputer — model w aplikacji (od 0.1.2, bez Ollamy)

Pobierany jednym przyciskiem w ⚙ AI (okno potwierdzenia z rozmiarem i wolnym miejscem). Silnik: **llama.cpp b13171, wersja Vulkan** (`llama-server.exe`, 23 pliki z archiwum, GitHub ggml-org, SHA-256 przypięty), model **`ggml-org/gemma-4-E4B-it-GGUF` Q4_0** (4,59 GB, Apache 2.0, przypięty do wersji repozytorium `8903cb4`). Kod: `app/src-tauri/src/llama.rs`, pobieranie: `pobieranie.rs`.

| Wariant | Rozmiar | Pomiar 2026-12-12, 100 poleceń, schemat v1, RTX 5060 Ti (Vulkan) |
|---|---|---|
| **Q4_0 (ggml-org) — w aplikacji, `--reasoning off`** | 4,59 GB | **95% (88,8–97,8)**, 1,4 s/polecenie, 4 fałszywe zmiany niszczące |
| Q4_0 z „myśleniem” (domyślne w llama.cpp) | 4,59 GB | 98% (93,0–99,4), 2,0 s/polecenie, 1 fałszywa zmiana niszcząca |
| Q4_K_M (unsloth), z „myśleniem” | 4,98 GB | 98% (93,0–99,4), 2,05 s — remis z Q4_0, więc mniejszy Q4_0 |

**Bez „myślenia” (12.12, po zgłoszeniu Daniela, że czat „nie działa”):** z domyślnym trybem rozumowania Gemma 4 generuje ok. 400 ukrytych tokenów przed krótką odpowiedzią — czat na 5-stronicowym dokumencie trwał 13 s (pierwsze pytanie 37 s z uruchomieniem). Lokalny model robi w aplikacji tylko AI GO i czat (polecenia dla całego dokumentu ma tylko Claude), więc szybkość ważniejsza niż 3 p.p. w pomiarze poleceń.

- Ze starym, luźnym schematem v0 ten sam model daje 77%: gramatyka llama.cpp wymusza kolejność pól i model wpisuje np. `"pytanie"` zamiast `"strony"`. Porównywać tylko na v1.
- W aplikacji (próba 12.12, `umowa-proba.pdf`): AI GO „podnieś karę do 1500 zł” → „Kara umowna wynosi 1500 zł.” (pierwsze pytanie 10,7 s z uruchomieniem silnika); czat „jakie jest wynagrodzenie…” → „1000 zł netto, 14 dni (Strona 1)” w 1 s. Sam procesor (`PDFOGARNIAM_LLAMA_CPU=1`, tylko wersja debug): 12,3 s i 2,9 s.
- Pomiar: `python testy/pomiar.py --model <nazwa> --llama http://127.0.0.1:<port>` przy uruchomionym `llama-server -m <gguf> --jinja -ngl 99 -c 16384`.

## Komputer (przez Ollamę)

| Model | Tag | Rozmiar | Wymagania | Licencja | Margines błędu |
|---|---|---|---|---|---|
| Qwen3.5 4B Q4 (domyślny) | `qwen3.5:4b-q4_K_M` | 3,3 GB | 8 GB RAM, bez karty graficznej | Apache-2.0 | 83% (75–89%) z kartą; 80% (71–87%) sam procesor, 5,6 s/polecenie |
| Bonsai 8B (1-bit), najlżejszy | `hf.co/prism-ml/Bonsai-8B-gguf:Q1_0` | 1,2 GB | 4–8 GB RAM | Apache-2.0 | 64% (54–73%); sam procesor 2,4 s/polecenie |
| Bielik 11B v3.1 Q4 (najlepszy polski) | `SpeakLeash/bielik-11b-v3.1-instruct:Q4_K_M` | 6,7 GB | 16 GB RAM albo karta 8 GB | Apache-2.0 | 73% (64–81%), bez wymuszonego schematu |
| Gemma 4 E4B Q4 | `gemma4:e4b-it-q4_K_M` | 6,6 GB | 16 GB RAM | Apache-2.0 | 92% (85–96%) |
| Qwen4 35B-A3B Q4 (tylko informacja) | `qwen4:35b-a3b-q4_K_M` | 36 GB | najlepiej 48 GB RAM; 16 GB VRAM + 32 GB RAM wystarczą, ale wolniej | Apache-2.0 | do zmierzenia |

Wyniki: pierwszy pomiar 2026-12-07, zestaw v0 (100 poleceń), RTX 5060 Ti; w nawiasie 95% przedział Wilsona. Szczegóły w `testy/wyniki/`.

**Bonsai** nie jest w oficjalnej bibliotece Ollamy; pobiera się go z Hugging Face. Zwykła Ollama (0.40.21) uruchamia go bez dodatków (sprawdzone 2026-12-07).

**Bielik** w Ollamie nie przyjmuje wymuszonego schematu JSON (błąd „Failed to initialize samplers”); aplikacja porządkuje jego odpowiedź (numery stron zapisane jako tekst, nadmiarowe nawiasy) przed sprawdzeniem schematu.

**Qwen3.5** ma domyślnie włączone „myślenie”; do zamiany polecenia na JSON wyłączamy je (`think: false`), inaczej odpowiedź trwa kilka razy dłużej.

## Android (LiteRT-LM)

| Model | Rozmiar | Telefon |
|---|---|---|
| Gemma 4 E4B (**jedyny w aplikacji**, decyzja Daniela 2026-12-08) | 3,7 GB | S24, GPU, schemat v1: **95% (88,8–97,8)**, 4,2 s/polecenie, typy 97/100, 1 fałszywa zmiana niszcząca |
| Gemma 4 E2B (usunięty z aplikacji) | 2,6 GB | S24, GPU, schemat v1: 76% (66,8–83,3), 2,2 s, 10 fałszywych zmian niszczących; schemat v0: 72% |

Pomiar S24 z 2026-12-08: `testy/wyniki/odpowiedzi-s24-gpu-e4b-v1-2026-12-08.jsonl` i `…-e2b-v1-…`. E4B ze ścisłym schematem v1 poprawił się z 71% do 95% (zniknęło zmyślone pole „pola”). Na telefonie zostaje tylko E4B.

**Jak AI jest używane w aplikacji (od 2026-12-08):** modele lokalne (Ollama na komputerze, E4B na telefonie) dostają tylko dwa zadania: „AI GO” na zaznaczonym fragmencie (schemat `{nowy_tekst}`) i czat z dokumentem (odpowiedzi tylko z treści pliku, temperatura 0,1). Polecenia dla całego dokumentu (lista operacji v1) wykonuje tylko Claude (Claude Code na komputerze, z wyborem modelu); aplikacja pokazuje listę zmian, sprawdza numery stron i wykonuje ją dopiero po „Wykonaj zmiany”.

## iPhone (Safari)

Safari zamyka strony powyżej ok. 1,5–3 GB pamięci. Zmieści się najwyżej model ok. 0,5–1 GB albo żaden. Wynik próby z etapu 0 trafi tutaj.

## Mowa

**Komputer (od 2026-12-08):** whisper.cpp (build `b5907`, `whisper-bin-x64.zip`, procesor) + model `ggml-small.bin` (488 MB), pobierane raz w ⚙ AI do `%APPDATA%\pl.pdfogarniam.app\whisper` tylko z dwóch stałych adresów (GitHub ggml-org, Hugging Face ggerganov), z kontrolą SHA-256. Nagranie: mikrofon → WAV 16 kHz mono w aplikacji → `whisper-cli -l pl` lokalnie. Próba: zdanie z głosu Windows „Paulina” rozpoznane dosłownie, 1,9–2,4 s. Wymaga Microsoft Visual C++ 2015–2022 x64 (aplikacja to sprawdza). Do czasu pobrania: Win+H (dyktowanie Windows, przez Microsoft — aplikacja to mówi).

| Urządzenie | Rozwiązanie |
|---|---|
| Komputer mocny | Whisper large-v3-turbo (lokalnie) |
| Komputer słabszy | Whisper small (lokalnie) |
| Android | mowa offline systemu, jeśli telefon ma polski bez internetu; inaczej Whisper small |
| iPhone | dyktowanie z klawiatury iOS (Apple może je przetwarzać u siebie; aplikacja o tym informuje) |

## Jak mierzymy margines błędu

1. Zestaw polskich poleceń (docelowo ok. 300; w etapie 0 pierwsze 100) z oczekiwaną listą operacji, w różnych sformułowaniach („usuń trzecią stronę”, „wywal stronę 3”), plus dokumenty z ukrytymi „poleceniami” (próba wstrzyknięcia).
2. Osobno mierzymy: poprawny JSON, poprawny rodzaj operacji, wszystkie argumenty dokładnie dobre, fałszywe operacje usuwające.
3. Wynik podajemy z 95% przedziałem Wilsona (np. 92% ± 3 pkt) i datą pomiaru.
4. Każdy model mierzymy **na każdym urządzeniu osobno** (Gemma w LiteRT na telefonie ≠ Gemma w Ollamie na PC), z temperaturą 0.
5. Pomiar powtarzamy po każdej zmianie modelu albo silnika.

## Telefon: jak działa (etap 0, 2026-12-07)

- Silnik: LiteRT-LM 0.20.1 (`com.google.ai.edge.litertlm:litertlm-android`, Apache-2.0), wtyczka `ModelPlugin.kt`.
- Pliki modeli: `litert-community/gemma-4-E2B-it-litert-lm` (`gemma-4-E2B-it.litertlm`, 2 588 147 712 B) i `gemma-4-E4B-it-litert-lm` (3 659 530 240 B), bez logowania, Apache-2.0. Pobieranie z wznawianiem do prywatnego folderu aplikacji.
- Odpowiedź wymuszona schematem (`ResponseFormat.json`, wymaga `enableResponseFormat = true`). Bez schematu Gemma E2B nie trzyma formatu (pomiar na PC: 0%).
- Najpierw karta graficzna, przy błędzie procesor. Zgłoszenia: na Adreno 750 (S24 Ultra) GPU pada po ok. 40 rozmowach; E4B na Adreno 750 myli cyfry. Europejski S24 ma Exynos 2400 (Xclipse 940) — brak zgłoszeń, do sprawdzenia.
- Pomiar w emulatorze Androida 15 (x86_64, sam procesor, LiteRT-LM): **72% (62–80%)**, JSON poprawny 100/100, fałszywe operacje niszczące 9, średnio 4,2 s/polecenie (czas emulatora, nie telefonu). Słabe: dopytaj 2/7, pliki 5/10.
- **Samsung S24 (karta graficzna, LiteRT-LM), 2026-12-08: 72% (62–80%)**, JSON 100/100, średnio **2,25 s/polecenie**, 100 poleceń bez awarii. Fałszywe operacje niszczące 11. Wynik jak w emulatorze, ale 16 poleceń wypada inaczej (inne obliczenia na karcie). Typowe błędy E2B: liczebniki o jeden za mało („trzecią” → 2, „ostatnią” przy 10 stronach → 9), zakresy jako dwa numery („od 4 do 6” → [4, 6]), polecenia niejasne wykonuje zamiast pytać (dopytaj 1/7), pola spoza schematu (`argumenty`, `parametry`, `bez_pol`).
- **Gemma 4 E4B na S24 (karta, schemat v0), 2026-12-08: 71% (62–79%), 4,25 s/polecenie.** Rodzaj operacji trafiony 96/100, zaczernianie 15/15, dopytaj 4/7; 25 błędów to zmyślone pole `"pola"` zamiast `"strony"` — wina luźnego schematu.
- **Ścisły schemat v1 (anyOf, wymagane pola): Gemma 4 E2B w emulatorze 80% (71–87%)** zamiast 72%, 4,6 s/polecenie (emulator). Pomiar E2B i E4B na S24 z v1 — do zrobienia.
- Wnioski na etap 6: (1) schemat ostrzejszy — `additionalProperties: false` i wymagane pola dla każdego typu, żeby wymuszanie odcinało zmyślone pola; (2) w kodzie sprawdzenie stron z polecenia (liczebniki, zakresy, „ostatnia”) i przy niezgodności pytanie zamiast wykonania; (3) operacje niszczące zawsze z podglądem i zatwierdzeniem; (4) zmierzyć E4B na S24.
- Wyniki z telefonu ocenia ten sam skrypt: `python testy/pomiar.py --model <nazwa> --odpowiedzi pomiar.jsonl --tryb s24-gpu`.
