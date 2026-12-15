"""Dokument do sprawdzania doboru czcionki przy zamianie tekstu: każda linia innym krojem.

  python testy/narzedzia/zrob_wzorzec_czcionek.py                    # czcionki Liberation → testy/pliki-wzorcowe/czcionki
  python testy/narzedzia/zrob_wzorzec_czcionek.py --windows <plik>   # to samo z Calibri/Georgią/Consolas z Windows (poza repo)
"""
import sys
from pathlib import Path
import pymupdf

REPO = Path(__file__).resolve().parents[2]
LIB = REPO / "app" / "public" / "czcionki"
WIN = Path("C:/Windows/Fonts")
okna = "--windows" in sys.argv
cel = Path(sys.argv[sys.argv.index("--windows") + 1]) if okna else REPO / "testy/pliki-wzorcowe/czcionki/rozne-czcionki.pdf"

F = {"sans": "LiberationSans-Regular", "sansb": "LiberationSans-Bold", "serif": "LiberationSerif-Regular",
     "serifb": "LiberationSerif-Bold", "serifi": "LiberationSerif-Italic", "mono": "LiberationMono-Regular"}
pliki = {k: LIB / f"{n}.ttf" for k, n in F.items()}
if okna:
    pliki |= {"sans": WIN / "calibri.ttf", "sansb": WIN / "calibrib.ttf", "serif": WIN / "georgia.ttf",
              "serifb": WIN / "georgiab.ttf", "serifi": WIN / "georgiai.ttf", "mono": WIN / "consola.ttf"}

d = pymupdf.open()
s = d.new_page(width=595, height=842)
CZARNY, CZERWONY, SZARY = (0, 0, 0), (0.8, 0, 0), (0.4, 0.4, 0.4)

def linia(y, *kawalki, x=60):
    for tekst, f, rozmiar, kolor in kawalki:
        s.insert_text((x, y), tekst, fontname=f, fontfile=str(pliki[f]), fontsize=rozmiar, color=kolor)
        x += pymupdf.Font(fontfile=str(pliki[f])).text_length(tekst, rozmiar)

linia(90, ("Dane wyciągu", "sansb", 20, CZERWONY))
linia(130, ("Zwykły akapit pisany krojem szeryfowym, jak w umowie.", "serif", 11.5, CZARNY))
linia(160, ("Data wyciągu: ", "sansb", 11, CZARNY), ("2 kwietnia 2026 r., Świdnica", "sans", 11, CZARNY))
linia(190, ("Uwaga: ", "serif", 12, CZARNY), ("termin liczymy w dniach roboczych", "serifi", 12, CZARNY), (" (zob. § 4).", "serif", 12, CZARNY))
linia(220, ("KOD-2026/004 SUMA 1 547,79", "mono", 10, CZARNY))
linia(250, ("Drobny druk: dokument wygenerowany automatycznie.", "sans", 8, SZARY))
linia(280, ("Kwota do zapłaty: ", "serif", 12, CZARNY), ("1 250,00 zł", "serifb", 12, CZERWONY))
d.subset_fonts()
cel.parent.mkdir(parents=True, exist_ok=True)
d.save(cel, garbage=4, deflate=True)
print(cel, cel.stat().st_size)
