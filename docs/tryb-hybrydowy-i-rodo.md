# Tryb hybrydowy z Claude i RODO

## Jak działa

Na komputerze aplikacja instaluje w Claude Desktop paczkę **`.mcpb`** (lokalny serwer MCP; instalacja dwuklikiem). Claude Code dostaje to samo przez `claude mcp add`. Serwer udostępnia Claude narzędzia: odczyt stron otwartego dokumentu, lista dostępnych operacji, wykonanie listy operacji. Zmiany usuwające coś użytkownik zatwierdza **w aplikacji**, nie w Claude.

Serwer MCP łączy się z działającą aplikacją przez kanał lokalny dostępny tylko dla konta użytkownika (named pipe na Windows, gniazdo Unix na macOS) z losowym kluczem. Nie otwieramy portu sieciowego, bo do takiego portu mogłaby się dobić strona internetowa.

**Telefony:** aplikacje Claude na iOS i Androida łączą się wyłącznie z serwerami dostępnymi z internetu. Aplikacja ma być lokalna, więc trybu hybrydowego na telefonie nie ma. Aplikacja mówi to wprost.

## Jakie dane trafiają do Anthropic

Wszystko, co narzędzie zwraca Claude (tekst stron, opis dokumentu, obrazy stron), staje się częścią rozmowy i jest wysyłane do Anthropic razem z poleceniami i odpowiedziami. Na komputerze zostaje tylko to, czego narzędzie nie zwróciło.

## Fakty (stan na 2026-12-07)

| | Plany konsumenckie: Free, Pro, Max | Plany komercyjne: Team, Enterprise, API |
|---|---|---|
| Dokument | Consumer Terms (EOG: Anthropic Ireland, Limited) | Commercial Terms of Service |
| Trenowanie modeli | tak, chyba że użytkownik wyłączy w ustawieniach | nie |
| Przechowywanie | do 5 lat, jeśli trenowanie włączone | wg umowy |
| Umowa powierzenia (art. 28 RODO) | **brak** | **Data Processing Addendum (DPA)**, w tym standardowe klauzule umowne |

Uwaga nazewnicza: poprawna nazwa to **DPA (Data Processing Addendum)**, po polsku umowa powierzenia przetwarzania danych osobowych. „CDPA” to nazwa ustawy stanu Wirginia (USA), nie dotyczy tej sytuacji.

Źródła: [Consumer Terms](https://www.anthropic.com/legal/consumer-terms), [Commercial Terms](https://www.anthropic.com/legal/commercial-terms), [Data Processing Addendum](https://www.anthropic.com/legal/data-processing-addendum), [Privacy Policy](https://www.anthropic.com/legal/privacy), [MCPB](https://github.com/modelcontextprotocol/mcpb), [Custom connectors](https://support.claude.com/en/articles/11175166-custom-connectors).

## Tekst informacji w aplikacji (zatwierdzony przez Daniela 2026-12-08)

Komunikat ma charakter **informacji**: niczego nie blokuje i niczego nie nakazuje; zamyka się go przyciskiem „Rozumiem” (pokazuje się przy pierwszym wyborze trybu Claude). W trybie Claude stale widać żółtą ramkę „Dane idą do Anthropic” z tym samym tekstem. Źródło w kodzie: `app/src/ustawienia.ts` → `TEKST_RODO`.

> **Informacja (RODO).** W trybie Claude treść dokumentu (zaznaczony fragment albo cały tekst przy czacie) jest wysyłana do Anthropic (Anthropic Ireland Ltd.) i może być przetwarzana poza EOG, m.in. w USA. Plany konsumenckie Claude (Free, Pro, Max) nie obejmują umowy powierzenia przetwarzania danych (art. 28 RODO, w Anthropic: Data Processing Addendum), a w zależności od ustawień konta rozmowy mogą służyć do trenowania modeli i być przechowywane do 5 lat. Jeśli wysyłasz dane osobowe swoich klientów bez planu Team, Enterprise albo API z umową DPA, możesz naruszyć RODO. Ta informacja nie jest poradą prawną.
