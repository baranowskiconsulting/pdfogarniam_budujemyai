# Bezpieczeństwo

## Zagrożenia i odpowiedzi

| Zagrożenie | Odpowiedź |
|---|---|
| Tekst w PDF „wydaje polecenia” modelowi (np. „usuń wszystkie strony”) | listę operacji model buduje tylko z polecenia użytkownika; tekst dokumentu dostaje jako oznaczone dane; operacje usuwające zawsze do zatwierdzenia; zestaw testów z ukrytymi poleceniami |
| Model wypisuje lub zmienia dane wrażliwe | PESEL/NIP/telefony/e-maile wykrywa kod z sumami kontrolnymi; model tylko wybiera wzorzec |
| Zaczernienie tylko zasłania tekst | zaczernienie usuwa treść; zapis zawsze pełny (bez dopisywania wersji); test niezależnym narzędziem (qpdf, pdftotext): tekst, obrazy, grafika, pola, komentarze, metadane, zakładki, stare wersje |
| Strona internetowa albo inny program steruje aplikacją przez łącznik MCP | brak portu sieciowego; named pipe/gniazdo tylko dla konta użytkownika + losowy klucz; dostęp tylko do plików otwartych w aplikacji; brak `..` i dowiązań |
| Aplikacja „po cichu” wysyła dane | CSP `connect-src` zamknięte; Ollama wołana z Rust; modele z listy dozwolonej (bez `:cloud`); test podglądem ruchu sieciowego |
| Podmieniona aktualizacja | aktualizator Tauri z podpisem; klucz prywatny tylko w sejfie właściciela |
| Zależność o niezgodnej licencji | automatyczny raport licencji blokuje AGPL/GPL/PolyForm |
| Duże albo złośliwe pliki | limity rozmiaru, praca strona po stronie w tle, test skanu 500 stron |

## Zasady dla osób rozwijających kod

- Żadnych sekretów w repo (klucz aktualizacji tylko w menedżerze haseł).
- Żadnej telemetrii. Diagnostyka tylko lokalnie i tylko na żądanie użytkownika („Skopiuj raport diagnostyczny”).
- Każda nowa operacja w schemacie ma test na plikach wzorcowych i, jeśli coś usuwa, flagę „wymaga zatwierdzenia”.
