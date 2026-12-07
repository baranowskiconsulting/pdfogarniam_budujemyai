# Modele AI

> Lista startowa (2026-12-07). Ostateczna po pomiarach z etapu 0. Kolumna „margines błędu” wypełnia się **wyłącznie zmierzonymi wynikami** z naszego zestawu polskich poleceń — nie z deklaracji producentów.

## Komputer (przez Ollamę)

| Model | Tag | Rozmiar | Wymagania | Licencja | Margines błędu |
|---|---|---|---|---|---|
| Qwen3.5 4B Q4 (domyślny) | `qwen3.5:4b-q4_K_M` | 3,3 GB | 8 GB RAM, bez karty graficznej | Apache-2.0 | do zmierzenia |
| Bonsai 8B (1-bit), najlżejszy | `hf.co/prism-ml/Bonsai-8B-gguf:Q1_0` | 1,2 GB | 4–8 GB RAM | Apache-2.0 | do zmierzenia |
| Bielik 11B v3.1 Q4 (najlepszy polski) | `SpeakLeash/bielik-11b-v3.1-instruct:Q4_K_M` | 6,7 GB | 16 GB RAM albo karta 8 GB | Apache-2.0 | do zmierzenia |
| Gemma 4 E4B Q4 | `gemma4:e4b-it-q4_K_M` | 6,6 GB | 16 GB RAM | Apache-2.0 | do zmierzenia |
| Qwen4 35B-A3B Q4 (tylko informacja) | `qwen4:35b-a3b-q4_K_M` | 36 GB | najlepiej 48 GB RAM; 16 GB VRAM + 32 GB RAM wystarczą, ale wolniej | Apache-2.0 | do zmierzenia |

**Bonsai** nie jest w oficjalnej bibliotece Ollamy; pobiera się go z Hugging Face. Jeśli Ollama go nie uruchomi, aplikacja użyje dołączonego serwera llama.cpp, który słucha wyłącznie na `127.0.0.1`.

**Qwen3.5** ma domyślnie włączone „myślenie”; do zamiany polecenia na JSON wyłączamy je (`think: false`), inaczej odpowiedź trwa kilka razy dłużej.

## Android (LiteRT-LM)

| Model | Rozmiar | Telefon |
|---|---|---|
| Gemma 4 E2B | 2,6 GB | 6–8 GB RAM |
| Gemma 4 E4B | 3,7 GB | 8 GB RAM i więcej |

## iPhone (Safari)

Safari zamyka strony powyżej ok. 1,5–3 GB pamięci. Zmieści się najwyżej model ok. 0,5–1 GB albo żaden. Wynik próby z etapu 0 trafi tutaj.

## Mowa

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
