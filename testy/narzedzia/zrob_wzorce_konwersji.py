"""
Przykładowe pliki do prób konwersji (etap 0/3): DOCX, ODT, MD, XLSX, PPTX i trzy PDF-y.
Wszystkie dane są fikcyjne. Pliki mają to, co zwykle psuje konwersję: polskie litery, nagłówki,
listy (także zagnieżdżone), tabele z cieniowaniem, obrazek, stopkę z numerem strony, podział strony.

Uruchomienie (biblioteki w osobnym środowisku, z PyPI):
    python -m venv venv-wzorce
    venv-wzorce/Scripts/pip install python-docx odfpy openpyxl python-pptx pymupdf pillow
    venv-wzorce/Scripts/python testy/narzedzia/zrob_wzorce_konwersji.py
Wynik: testy/pliki-wzorcowe/konwersja/
"""
from __future__ import annotations

import io
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

KORZEN = Path(__file__).resolve().parents[2]
CEL = KORZEN / "testy" / "pliki-wzorcowe" / "konwersja"
CZCIONKI = KORZEN / "app" / "public" / "czcionki"

FIRMA = "Piekarnia Złoty Kłos sp. z o.o."
KLIENT = "Kawiarnia Pod Żurawiem s.c."
POZYCJE = [
    ("Wdrożenie asystenta AI do zamówień", 1, 4800.00),
    ("Szkolenie zespołu (2 × 3 h)", 2, 1250.00),
    ("Abonament: utrzymanie i poprawki", 12, 390.00),
    ("Konfiguracja automatyzacji faktur", 1, 2100.00),
]


def zl(kwota: float) -> str:
    return f"{kwota:,.2f} zł".replace(",", " ").replace(".", ",")


def logo_png() -> bytes:
    """Proste logo (koło z kłosem i podpisem) — obrazek do sprawdzenia, czy konwersja go zachowa."""
    im = Image.new("RGB", (480, 160), "white")
    d = ImageDraw.Draw(im)
    d.ellipse((10, 10, 150, 150), fill="#e8590c")
    for i in range(5):
        d.ellipse((70, 30 + i * 20, 92, 48 + i * 20), fill="#ffd8a8")
    d.line((80, 40, 80, 140), fill="#ffd8a8", width=5)
    f = ImageFont.truetype(str(CZCIONKI / "LiberationSans-Bold.ttf"), 34)
    d.text((170, 45), "Złoty Kłos", fill="#1d1d1f", font=f)
    f2 = ImageFont.truetype(str(CZCIONKI / "LiberationSans-Regular.ttf"), 22)
    d.text((172, 95), "piekarnia rzemieślnicza", fill="#5b5b60", font=f2)
    b = io.BytesIO()
    im.save(b, "PNG")
    return b.getvalue()


# ---------------------------------------------------------------- DOCX
def zrob_docx(sciezka: Path) -> None:
    from docx import Document
    from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_BREAK
    from docx.oxml import OxmlElement
    from docx.oxml.ns import qn
    from docx.shared import Cm, Pt, RGBColor

    doc = Document()
    styl = doc.styles["Normal"]
    styl.font.name = "Calibri"
    styl.font.size = Pt(11)

    sekcja = doc.sections[0]
    sekcja.left_margin = sekcja.right_margin = Cm(2.2)
    stopka = sekcja.footer.paragraphs[0]
    stopka.text = f"{FIRMA} · ul. Młyńska 12, 61-729 Poznań · strona "
    pole = OxmlElement("w:fldSimple")
    pole.set(qn("w:instr"), "PAGE")
    stopka._p.append(pole)
    stopka.alignment = WD_ALIGN_PARAGRAPH.CENTER

    doc.add_picture(io.BytesIO(logo_png()), width=Cm(6))
    doc.add_heading("Oferta handlowa nr 27/2026", level=0)
    p = doc.add_paragraph()
    p.add_run("Dla: ").bold = True
    p.add_run(f"{KLIENT}, ul. Żurawia 3/5, 00-503 Warszawa")
    p = doc.add_paragraph()
    p.add_run("Ważna do: ").bold = True
    p.add_run("31 stycznia 2027 r.")

    doc.add_heading("1. Co proponujemy", level=1)
    p = doc.add_paragraph("Proponujemy ")
    p.add_run("wdrożenie asystenta AI").bold = True
    p.add_run(", który przyjmuje zamówienia z formularza i poczty, ")
    p.add_run("sprawdza dostępność wypieków").italic = True
    p.add_run(" i przygotowuje listę do pieczenia na następny dzień. ")
    r = p.add_run("Dane klientów zostają w firmie.")
    r.underline = True
    r.font.color.rgb = RGBColor(0xE8, 0x59, 0x0C)

    doc.add_heading("Korzyści", level=2)
    for t in ["mniej pomyłek w zamówieniach (dotąd ok. 6 tygodniowo)",
              "zamówienia przyjmowane także w nocy i w weekendy",
              "jedno zestawienie dla piekarni i dostawcy"]:
        doc.add_paragraph(t, style="List Bullet")
    doc.add_paragraph("w tym: automatyczne przypomnienia o płatności", style="List Bullet 2")

    doc.add_heading("Etapy", level=2)
    for t in ["Spotkanie i spis zamówień z ostatniego miesiąca", "Konfiguracja i próby na kopii danych",
              "Szkolenie zespołu", "Uruchomienie i dwa tygodnie opieki"]:
        doc.add_paragraph(t, style="List Number")

    doc.add_heading("2. Wycena", level=1)
    tab = doc.add_table(rows=1, cols=4)
    tab.style = "Table Grid"
    for i, n in enumerate(["Pozycja", "Ilość", "Cena netto", "Wartość netto"]):
        kom = tab.rows[0].cells[i]
        kom.text = n
        kom.paragraphs[0].runs[0].bold = True
        tlo = OxmlElement("w:shd")
        tlo.set(qn("w:fill"), "FFE8D6")
        kom._tc.get_or_add_tcPr().append(tlo)
    suma = 0.0
    for nazwa, ile, cena in POZYCJE:
        w = tab.add_row().cells
        w[0].text, w[1].text, w[2].text, w[3].text = nazwa, str(ile), zl(cena), zl(ile * cena)
        for k in w[1:]:
            k.paragraphs[0].alignment = WD_ALIGN_PARAGRAPH.RIGHT
        suma += ile * cena
    w = tab.add_row().cells
    w[0].merge(w[2]).text = "Razem netto"
    w[3].text = zl(suma)
    w[0].paragraphs[0].runs[0].bold = True
    w[3].paragraphs[0].runs[0].bold = True
    doc.add_paragraph(f"Do kwot doliczamy 23% VAT. Razem brutto: {zl(suma * 1.23)}.")

    p = doc.add_paragraph()
    p.add_run().add_break(WD_BREAK.PAGE)
    doc.add_heading("3. Warunki", level=1)
    doc.add_paragraph(
        "Płatność: 30% po podpisaniu umowy, reszta po uruchomieniu, przelewem w ciągu 14 dni. "
        "Zażółć gęślą jaźń — zdanie z wszystkimi polskimi literami: ĄĆĘŁŃÓŚŹŻ ąćęłńóśźż.")
    cyt = doc.add_paragraph("„Najlepsze automatyzacje to te, których nikt nie zauważa — po prostu działają.”")
    cyt.style = "Intense Quote"
    doc.add_paragraph("Z poważaniem,\nAnna Przykładowa\nKierowniczka sprzedaży")
    doc.save(sciezka)


# ---------------------------------------------------------------- ODT
def zrob_odt(sciezka: Path) -> None:
    from odf.opendocument import OpenDocumentText
    from odf.style import ParagraphProperties, Style, TableCellProperties, TextProperties
    from odf.table import Table, TableCell, TableColumn, TableRow
    from odf.text import H, List, ListItem, P, Span

    doc = OpenDocumentText()
    gruby = Style(name="Gruby", family="text")
    gruby.addElement(TextProperties(fontweight="bold"))
    pochyly = Style(name="Pochyly", family="text")
    pochyly.addElement(TextProperties(fontstyle="italic"))
    tytul = Style(name="Tytul", family="paragraph")
    tytul.addElement(TextProperties(fontsize="20pt", fontweight="bold", color="#e8590c"))
    tytul.addElement(ParagraphProperties(marginbottom="0.3cm"))
    naglowek_kom = Style(name="NaglowekKom", family="table-cell")
    naglowek_kom.addElement(TableCellProperties(backgroundcolor="#ffe8d6", border="0.5pt solid #000000", padding="0.1cm"))
    kom = Style(name="Kom", family="table-cell")
    kom.addElement(TableCellProperties(border="0.5pt solid #000000", padding="0.1cm"))
    for s in (gruby, pochyly, tytul):
        doc.automaticstyles.addElement(s)
    for s in (naglowek_kom, kom):
        doc.automaticstyles.addElement(s)

    doc.text.addElement(P(stylename=tytul, text="Protokół ze spotkania wdrożeniowego"))
    p = P()
    p.addElement(Span(stylename=gruby, text="Data: "))
    p.addText("12 grudnia 2026 r., godz. 10:00–11:30, Poznań")
    doc.text.addElement(p)
    p = P()
    p.addElement(Span(stylename=gruby, text="Obecni: "))
    p.addText("Anna Przykładowa (Złoty Kłos), Łukasz Wiśniewski (Pod Żurawiem), Zofia Ćwiek (księgowość)")
    doc.text.addElement(p)

    doc.text.addElement(H(outlinelevel=1, text="1. Ustalenia"))
    lista = List()
    for t in ["Formularz zamówień przechodzi na nowy system od 2 stycznia.",
              "Zamówienia z poczty sprawdza asystent AI, człowiek zatwierdza.",
              "Faktury wystawia automatyzacja po dostarczeniu."]:
        li = ListItem()
        li.addElement(P(text=t))
        lista.addElement(li)
    doc.text.addElement(lista)

    doc.text.addElement(H(outlinelevel=1, text="2. Zadania"))
    tab = Table(name="Zadania")
    tab.addElement(TableColumn(numbercolumnsrepeated=3))
    wiersz = TableRow()
    for n in ["Zadanie", "Kto", "Termin"]:
        c = TableCell(stylename=naglowek_kom)
        c.addElement(P(text=n))
        wiersz.addElement(c)
    tab.addElement(wiersz)
    for z in [("Przesłać spis zamówień z listopada", "Ł. Wiśniewski", "16.12.2026"),
              ("Przygotować kopię danych do prób", "A. Przykładowa", "18.12.2026"),
              ("Sprawdzić szablon faktury", "Z. Ćwiek", "20.12.2026")]:
        wiersz = TableRow()
        for t in z:
            c = TableCell(stylename=kom)
            c.addElement(P(text=t))
            wiersz.addElement(c)
        tab.addElement(wiersz)
    doc.text.addElement(tab)

    doc.text.addElement(H(outlinelevel=1, text="3. Uwagi"))
    p = P(text="Następne spotkanie: ")
    p.addElement(Span(stylename=pochyly, text="8 stycznia 2027 r., online."))
    doc.text.addElement(p)
    doc.text.addElement(P(text="Zażółć gęślą jaźń — ĄĆĘŁŃÓŚŹŻ ąćęłńóśźż."))
    doc.save(str(sciezka))


# ---------------------------------------------------------------- MD
def zrob_md(sciezka: Path) -> None:
    wiersze = "\n".join(f"| {n} | {i} | {zl(c)} | {zl(i * c)} |" for n, i, c in POZYCJE)
    sciezka.write_text(f"""# Notatka: plan wdrożenia AI w piekarni

**Klient:** {KLIENT}
**Przygotowała:** Anna Przykładowa · *grudzień 2026*

## Cel

Skrócić przyjmowanie zamówień z **ok. 2 godzin** dziennie do *kilkunastu minut* i ograniczyć pomyłki.

## Kroki

1. Spis zamówień z ostatniego miesiąca
2. Konfiguracja asystenta
   - formularz na stronie
   - skrzynka `zamowienia@zloty-klos.example`
3. Próby na kopii danych
4. Szkolenie i uruchomienie

## Koszty

| Pozycja | Ilość | Cena netto | Wartość netto |
|---|---:|---:|---:|
{wiersze}

> Uwaga: kwoty netto, do doliczenia 23% VAT.

## Przykład reguły

```text
JEŚLI zamówienie > 50 sztuk ORAZ dostawa jutro
TO oznacz „pilne” i wyślij SMS do kierownika zmiany
```

## Linki

- [Opis wdrożeń AI dla małych firm](https://example.com/wdrozenia-ai)
- Zadanie do zrobienia: ~~stary formularz~~ → nowy formularz

---

Zażółć gęślą jaźń — ĄĆĘŁŃÓŚŹŻ ąćęłńóśźż.
""", encoding="utf-8")


# ---------------------------------------------------------------- XLSX
def zrob_xlsx(sciezka: Path) -> None:
    from openpyxl import Workbook
    from openpyxl.styles import Alignment, Border, Font, PatternFill, Side

    wb = Workbook()
    ark = wb.active
    ark.title = "Wycena"
    ark.merge_cells("A1:D1")
    ark["A1"] = f"Zestawienie kosztów — {KLIENT}"
    ark["A1"].font = Font(size=14, bold=True, color="E8590C")
    naglowki = ["Pozycja", "Ilość", "Cena netto", "Wartość netto"]
    cienka = Side(style="thin", color="999999")
    for i, n in enumerate(naglowki, start=1):
        c = ark.cell(row=3, column=i, value=n)
        c.font = Font(bold=True)
        c.fill = PatternFill("solid", fgColor="FFE8D6")
        c.border = Border(top=cienka, bottom=cienka, left=cienka, right=cienka)
    for r, (nazwa, ile, cena) in enumerate(POZYCJE, start=4):
        ark.cell(row=r, column=1, value=nazwa)
        ark.cell(row=r, column=2, value=ile)
        ark.cell(row=r, column=3, value=cena).number_format = '#,##0.00 "zł"'
        ark.cell(row=r, column=4, value=f"=B{r}*C{r}").number_format = '#,##0.00 "zł"'
    ost = 3 + len(POZYCJE)
    ark.cell(row=ost + 1, column=1, value="Razem netto").font = Font(bold=True)
    ark.cell(row=ost + 1, column=4, value=f"=SUM(D4:D{ost})").number_format = '#,##0.00 "zł"'
    ark.cell(row=ost + 2, column=1, value="VAT 23%")
    ark.cell(row=ost + 2, column=4, value=f"=D{ost + 1}*0.23").number_format = '#,##0.00 "zł"'
    ark.cell(row=ost + 3, column=1, value="Razem brutto").font = Font(bold=True)
    ark.cell(row=ost + 3, column=4, value=f"=D{ost + 1}+D{ost + 2}").number_format = '#,##0.00 "zł"'
    ark.column_dimensions["A"].width = 42
    for k in "BCD":
        ark.column_dimensions[k].width = 16
    ark["A12"] = "Zażółć gęślą jaźń — komórka z zawijaniem tekstu, żeby sprawdzić, czy konwersja nie ucina długich opisów."
    ark["A12"].alignment = Alignment(wrap_text=True)

    ark2 = wb.create_sheet("Harmonogram")
    ark2.append(["Tydzień", "Zadanie", "Odpowiedzialny"])
    for w in [(1, "Spis zamówień", "Ł. Wiśniewski"), (2, "Konfiguracja", "A. Przykładowa"),
              (3, "Próby", "A. Przykładowa"), (4, "Szkolenie i start", "Cały zespół")]:
        ark2.append(list(w))
    wb.save(sciezka)


# ---------------------------------------------------------------- PPTX
def zrob_pptx(sciezka: Path) -> None:
    from pptx import Presentation
    from pptx.dml.color import RGBColor
    from pptx.util import Inches, Pt

    prez = Presentation()
    prez.slide_width, prez.slide_height = Inches(13.333), Inches(7.5)

    s = prez.slides.add_slide(prez.slide_layouts[0])
    s.shapes.title.text = "AI w piekarni Złoty Kłos"
    s.placeholders[1].text = "Plan wdrożenia · grudzień 2026"

    s = prez.slides.add_slide(prez.slide_layouts[1])
    s.shapes.title.text = "Co się zmieni"
    tf = s.placeholders[1].text_frame
    tf.text = "Zamówienia przyjmuje asystent AI, człowiek zatwierdza"
    for t, poziom in [("formularz i poczta w jednym miejscu", 1), ("lista do pieczenia na rano", 0),
                      ("faktury wystawiane automatycznie", 0)]:
        par = tf.add_paragraph()
        par.text, par.level = t, poziom

    s = prez.slides.add_slide(prez.slide_layouts[5])
    s.shapes.title.text = "Koszty"
    tab = s.shapes.add_table(len(POZYCJE) + 1, 3, Inches(0.8), Inches(1.8), Inches(11.5), Inches(3)).table
    for i, n in enumerate(["Pozycja", "Ilość", "Wartość netto"]):
        tab.cell(0, i).text = n
    for r, (nazwa, ile, cena) in enumerate(POZYCJE, start=1):
        tab.cell(r, 0).text, tab.cell(r, 1).text, tab.cell(r, 2).text = nazwa, str(ile), zl(ile * cena)

    s = prez.slides.add_slide(prez.slide_layouts[6])
    obraz = io.BytesIO(logo_png())
    s.shapes.add_picture(obraz, Inches(4.2), Inches(2.2), width=Inches(5))
    pole = s.shapes.add_textbox(Inches(1), Inches(5.3), Inches(11.3), Inches(1)).text_frame
    pole.text = "Dziękujemy! Zażółć gęślą jaźń — ĄĆĘŁŃÓŚŹŻ"
    pole.paragraphs[0].runs[0].font.size = Pt(28)
    pole.paragraphs[0].runs[0].font.color.rgb = RGBColor(0xE8, 0x59, 0x0C)
    prez.save(sciezka)


# ---------------------------------------------------------------- PDF
def zrob_pdfy() -> None:
    import pymupdf

    sans = str(CZCIONKI / "LiberationSans-Regular.ttf")
    sans_b = str(CZCIONKI / "LiberationSans-Bold.ttf")
    serif = str(CZCIONKI / "LiberationSerif-Regular.ttf")

    # 1) raport wielostronicowy: nagłówki, akapity, tabela, czcionka szeryfowa, obrazek, stopka
    doc = pymupdf.open()
    for nr in range(1, 6):
        s = doc.new_page(width=595, height=842)
        s.insert_font(fontname="sans", fontfile=sans)
        s.insert_font(fontname="sansb", fontfile=sans_b)
        s.insert_font(fontname="serif", fontfile=serif)
        if nr == 1:
            s.insert_image(pymupdf.Rect(60, 50, 240, 110), stream=logo_png())
            s.insert_text((60, 150), "Raport miesięczny — grudzień 2026", fontname="sansb", fontsize=20)
        s.insert_text((60, 190 if nr == 1 else 80), f"{nr}. {['Podsumowanie', 'Zamówienia', 'Koszty', 'Ryzyka', 'Plan na styczeń'][nr - 1]}",
                      fontname="sansb", fontsize=14)
        tekst = ("W tym miesiącu przyjęliśmy 1 284 zamówienia, o 12% więcej niż w listopadzie. "
                 "Asystent AI obsłużył 71% z nich bez poprawek. Zażółć gęślą jaźń — ĄĆĘŁŃÓŚŹŻ. ") * 3
        y0 = 215 if nr == 1 else 105
        s.insert_textbox(pymupdf.Rect(60, y0, 535, y0 + 160), tekst, fontname="serif", fontsize=11.5, lineheight=1.4)
        if nr == 3:
            y = 300
            for r, wiersz in enumerate([("Pozycja", "Ilość", "Wartość netto")] + [(n, str(i), zl(i * c)) for n, i, c in POZYCJE]):
                for k, (x, sz) in enumerate([(60, 260), (320, 70), (390, 145)]):
                    rect = pymupdf.Rect(x, y, x + sz, y + 24)
                    s.draw_rect(rect, color=(0.6, 0.6, 0.6), fill=(1, 0.91, 0.84) if r == 0 else None, width=0.6)
                    s.insert_text((x + 6, y + 16), wiersz[k], fontname="sansb" if r == 0 else "sans", fontsize=10)
                y += 24
        s.insert_text((60, 815), f"Złoty Kłos · raport miesięczny · strona {nr} z 5", fontname="sans", fontsize=8, color=(0.4, 0.4, 0.4))
    doc.subset_fonts()
    doc.save(CEL / "raport-wielostronicowy.pdf", garbage=4, deflate=True)

    # 2) skan bez warstwy tekstu (do prób OCR): strona tekstu jako obraz, lekko obrócona i poszarzała
    im = Image.new("L", (1240, 1754), 245)
    d = ImageDraw.Draw(im)
    f = ImageFont.truetype(sans, 30)
    fb = ImageFont.truetype(sans_b, 40)
    d.text((120, 140), "UMOWA DOSTAWY nr 4/2026", font=fb, fill=20)
    linie = ["Zawarta w Poznaniu dnia 3 grudnia 2026 r. pomiędzy:",
             f"{FIRMA}, ul. Młyńska 12, 61-729 Poznań,",
             f"a {KLIENT}, ul. Żurawia 3/5, 00-503 Warszawa.",
             "§ 1. Dostawca dostarcza pieczywo codziennie do godz. 6:30.",
             "§ 2. Cena: 1 850,00 zł netto miesięcznie, płatne do 10. dnia miesiąca.",
             "§ 3. Zażółć gęślą jaźń — ĄĆĘŁŃÓŚŹŻ ąćęłńóśźż.",
             "", "Podpisy stron: ____________________     ____________________"]
    for i, t in enumerate(linie):
        d.text((120, 260 + i * 70), t, font=f, fill=30)
    im = im.rotate(0.8, fillcolor=245, expand=False)
    b = io.BytesIO()
    im.save(b, "JPEG", quality=80)
    doc = pymupdf.open()
    s = doc.new_page(width=595, height=842)
    s.insert_image(s.rect, stream=b.getvalue())
    doc.save(CEL / "skan-umowy-bez-tekstu.pdf", garbage=4, deflate=True)

    # 3) formularz z polami (pole tekstowe, pole wyboru, lista)
    doc = pymupdf.open()
    s = doc.new_page(width=595, height=842)
    s.insert_font(fontname="sans", fontfile=sans)
    s.insert_font(fontname="sansb", fontfile=sans_b)
    s.insert_text((60, 80), "Formularz zgłoszenia na szkolenie", fontname="sansb", fontsize=18)
    pola = [("Imię i nazwisko", "imie"), ("Firma", "firma"), ("E-mail", "email"), ("Telefon", "telefon")]
    for i, (etyk, nazwa) in enumerate(pola):
        y = 130 + i * 50
        s.insert_text((60, y + 14), etyk, fontname="sans", fontsize=11)
        w = pymupdf.Widget()
        w.field_type = pymupdf.PDF_WIDGET_TYPE_TEXT
        w.field_name = nazwa
        w.rect = pymupdf.Rect(200, y, 535, y + 22)
        w.text_fontsize = 11
        w.border_color, w.border_width, w.fill_color = (0.55, 0.55, 0.55), 1, (0.97, 0.97, 0.97)
        s.add_widget(w)
    s.insert_text((60, 354), "Termin", fontname="sans", fontsize=11)
    w = pymupdf.Widget()
    w.field_type = pymupdf.PDF_WIDGET_TYPE_COMBOBOX
    w.field_name = "termin"
    w.choice_values = ["15 stycznia 2027", "22 stycznia 2027", "5 lutego 2027"]
    w.field_value = "15 stycznia 2027"
    w.rect = pymupdf.Rect(200, 340, 400, 362)
    w.text_fontsize = 11
    w.border_color, w.border_width, w.fill_color = (0.55, 0.55, 0.55), 1, (0.97, 0.97, 0.97)
    s.add_widget(w)
    w = pymupdf.Widget()
    w.field_type = pymupdf.PDF_WIDGET_TYPE_CHECKBOX
    w.field_name = "zgoda"
    w.rect = pymupdf.Rect(60, 395, 76, 411)
    w.border_color, w.border_width = (0.3, 0.3, 0.3), 1
    s.add_widget(w)
    s.insert_text((84, 408), "Zgadzam się na kontakt w sprawie szkolenia.", fontname="sans", fontsize=11)
    doc.subset_fonts()
    doc.save(CEL / "formularz-zgloszenia.pdf", garbage=4, deflate=True)


def main() -> None:
    CEL.mkdir(parents=True, exist_ok=True)
    zrob_docx(CEL / "oferta-handlowa.docx")
    zrob_odt(CEL / "protokol-spotkania.odt")
    zrob_md(CEL / "notatka-plan-wdrozenia.md")
    zrob_xlsx(CEL / "zestawienie-kosztow.xlsx")
    zrob_pptx(CEL / "prezentacja-wdrozenie-ai.pptx")
    zrob_pdfy()
    (CEL / "README.md").write_text(
        "# Pliki do prób konwersji\n\nWygenerowane skryptem `testy/narzedzia/zrob_wzorce_konwersji.py`. "
        "Wszystkie firmy, osoby i kwoty są fikcyjne.\n\n"
        "| Plik | Co sprawdza |\n|---|---|\n"
        "| `oferta-handlowa.docx` | nagłówki, pogrubienia, kolor, listy (też zagnieżdżona i numerowana), tabela z cieniowaniem i scaloną komórką, obrazek, stopka z numerem strony, podział strony, cytat |\n"
        "| `protokol-spotkania.odt` | ODT: tytuł w kolorze, lista, tabela z obramowaniem i tłem nagłówka, kursywa |\n"
        "| `notatka-plan-wdrozenia.md` | Markdown: nagłówki, listy zagnieżdżone, tabela z wyrównaniem, cytat, blok kodu, link, przekreślenie |\n"
        "| `zestawienie-kosztow.xlsx` | dwa arkusze, formuły (SUM), format „zł”, scalone komórki, zawijanie tekstu |\n"
        "| `prezentacja-wdrozenie-ai.pptx` | 4 slajdy 16:9: tytuł, punkty z poziomami, tabela, obrazek |\n"
        "| `raport-wielostronicowy.pdf` | 5 stron, czcionki szeryfowa i bezszeryfowa, tabela, obrazek, stopka |\n"
        "| `skan-umowy-bez-tekstu.pdf` | skan bez warstwy tekstu (do OCR), lekko obrócony |\n"
        "| `formularz-zgloszenia.pdf` | pola formularza: tekstowe, lista wyboru, pole zaznaczenia |\n\n"
        "Dokument Google: aplikacja pobiera go jako DOCX (link „każdy z linkiem może wyświetlać”); "
        "do próby potrzebny jest link do dokumentu udostępnionego w ten sposób.\n",
        encoding="utf-8")
    for p in sorted(CEL.iterdir()):
        print(f"{p.name:40} {p.stat().st_size:>9} B")


if __name__ == "__main__":
    main()
