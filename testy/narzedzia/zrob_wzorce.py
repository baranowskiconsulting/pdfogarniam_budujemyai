"""Tworzy syntetyczne pliki wzorcowe (fikcyjne dane) do testów.
Narzędzie deweloperskie: używa PyMuPDF wyłącznie lokalnie, nie trafia do aplikacji."""
import sys
from pathlib import Path
import pymupdf

CEL = Path(__file__).resolve().parents[1] / "pliki-wzorcowe"
FONT = "C:/Windows/Fonts/arial.ttf"

STRONY = [
    ("UMOWA ZLECENIA nr 12/2026",
     ["Zawarta w Warszawie dnia 15.01.2026 pomiędzy:",
      "Budex sp. z o.o., NIP 5261040828, ul. Kwiatowa 5, 00-001 Warszawa,",
      "a Janem Kowalskim, PESEL 44051401359, tel. +48 600 123 456,",
      "e-mail: jan.kowalski@example.com.",
      "Wynagrodzenie wynosi 1000 zł netto. Termin płatności: 14 dni.",
      "Kara umowna wynosi 500 zł."]),
    ("§ 2. Rachunek bankowy",
     ["Płatność na rachunek PL61 1090 1014 0000 0712 1981 2874.",
      "Szanowny Panie, prosimy o terminowe regulowanie należności.",
      "Zażółć gęślą jaźń — test polskich znaków."]),
    ("§ 3. Postanowienia końcowe",
     ["Umowę sporządzono w dwóch jednobrzmiących egzemplarzach.",
      "Podpis Zleceniodawcy: ____________   Podpis Zleceniobiorcy: ____________"]),
]

def main():
    CEL.mkdir(exist_ok=True)
    doc = pymupdf.open()
    for tytul, linie in STRONY:
        s = doc.new_page(width=595, height=842)
        s.insert_font(fontname="ar", fontfile=FONT)
        s.insert_text((60, 90), tytul, fontname="ar", fontsize=18)
        y = 140
        for l in linie:
            s.insert_text((60, y), l, fontname="ar", fontsize=12)
            y += 24
    doc.set_metadata({"title": "Umowa próbna (fikcyjne dane)", "author": "pdfogarniam testy"})
    wyj = CEL / "umowa-proba.pdf"
    doc.save(wyj, garbage=4, deflate=True)
    print(wyj)

if __name__ == "__main__":
    sys.exit(main())
