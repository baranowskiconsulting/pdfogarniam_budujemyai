"""Dwa warianty ikony pdfogarniam + arkusz zbliżeń (16/32/64/256 px, jasne/ciemne tło, pasek zadań, Android)."""
import sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageFilter

WY = Path(sys.argv[1]); WY.mkdir(parents=True, exist_ok=True)
CZ = Path(sys.argv[2])
POM = (232, 89, 12)
POM_J = (255, 216, 168)
CIEMNY = (29, 29, 31)
N = 1024


def kartka(d, x0, y0, x1, y1, zagiecie, kolor, kolor_rogu, r=40):
    """Kartka z zagiętym prawym górnym rogiem."""
    d.rounded_rectangle((x0, y0, x1, y1), radius=r, fill=kolor)
    # wycięcie rogu i trójkąt zagięcia
    d.polygon([(x1 - zagiecie, y0), (x1 + 2, y0), (x1 + 2, y0 + zagiecie)], fill=(0, 0, 0, 0))
    d.polygon([(x1 - zagiecie, y0), (x1 - zagiecie, y0 + zagiecie - 18), (x1 - zagiecie + 18, y0 + zagiecie), (x1, y0 + zagiecie)], fill=kolor_rogu)


def wariant_a():
    """A: pomarańczowe tło, biała kartka, linie tekstu i znacznik „ogarnięte”."""
    im = Image.new("RGBA", (N, N), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle((0, 0, N - 1, N - 1), radius=230, fill=POM)
    warstwa = Image.new("RGBA", (N, N), (0, 0, 0, 0))
    k = ImageDraw.Draw(warstwa)
    kartka(k, 250, 170, 774, 854, 190, (255, 255, 255), POM_J)
    for i, dl in enumerate([380, 330, 380, 250]):
        k.rounded_rectangle((330, 420 + i * 78, 330 + dl, 452 + i * 78), radius=16, fill=(240, 160, 110))
    im.alpha_composite(warstwa)
    # znacznik w kółku w prawym dolnym rogu
    d.ellipse((560, 600, 880, 920), fill=CIEMNY)
    d.line([(640, 765), (705, 830), (815, 690)], fill=(255, 255, 255), width=46, joint="curve")
    return im


def wariant_b():
    """B: biała ikona, pomarańczowa kartka i dymek czatu z trzema kropkami (rozmowa z PDF)."""
    im = Image.new("RGBA", (N, N), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle((0, 0, N - 1, N - 1), radius=230, fill=(255, 255, 255))
    d.rounded_rectangle((6, 6, N - 7, N - 7), radius=226, outline=(225, 225, 228), width=10)
    warstwa = Image.new("RGBA", (N, N), (0, 0, 0, 0))
    k = ImageDraw.Draw(warstwa)
    kartka(k, 190, 150, 680, 800, 180, POM, (255, 150, 90))
    f = ImageFont.truetype(str(CZ / "LiberationSans-Bold.ttf"), 140)
    k.text((240, 380), "PDF", font=f, fill=(255, 255, 255))
    im.alpha_composite(warstwa)
    # dymek czatu
    d.rounded_rectangle((540, 600, 880, 840), radius=90, fill=CIEMNY)
    d.polygon([(610, 820), (575, 910), (700, 830)], fill=CIEMNY)
    for i in range(3):
        cx = 625 + i * 85
        d.ellipse((cx - 28, 692, cx + 28, 748), fill=(255, 255, 255))
    return im


def zmniejsz(im, r):
    return im.resize((r, r), Image.LANCZOS)


def arkusz(warianty):
    f = ImageFont.truetype(str(CZ / "LiberationSans-Bold.ttf"), 30)
    fm = ImageFont.truetype(str(CZ / "LiberationSans-Regular.ttf"), 22)
    W, H = 1500, 430 * len(warianty) + 40
    o = Image.new("RGB", (W, H), (236, 234, 228))
    d = ImageDraw.Draw(o)
    for w, (nazwa, im) in enumerate(warianty):
        y0 = 30 + w * 430
        d.text((30, y0), f"Wariant {nazwa}", font=f, fill=CIEMNY)
        x = 30
        for r in (256, 64, 32, 16):
            o.paste(zmniejsz(im, r), (x, y0 + 60), zmniejsz(im, r))
            d.text((x, y0 + 330), f"{r} px", font=fm, fill=(90, 90, 96))
            x += r + 40
        # ciemne tło
        ciem = Image.new("RGB", (330, 300), (18, 18, 20))
        cd = ImageDraw.Draw(ciem)
        for i, r in enumerate((128, 48, 24)):
            ciem.paste(zmniejsz(im, r), (20 + [0, 150, 220][i], 40 + [0, 40, 52][i]), zmniejsz(im, r))
        cd.text((20, 240), "ciemne tło", font=fm, fill=(200, 200, 205))
        o.paste(ciem, (x, y0 + 50))
        x += 350
        # pasek zadań Windows (24 px w skali 1,5) i ekran Androida (maska koła)
        pasek = Image.new("RGB", (330, 140), (32, 32, 36))
        for i in range(5):
            ImageDraw.Draw(pasek).rounded_rectangle((20 + i * 60, 50, 56 + i * 60, 86), radius=8, fill=(70, 70, 78))
        pasek.paste(zmniejsz(im, 36), (20 + 2 * 60, 50), zmniejsz(im, 36))
        ImageDraw.Draw(pasek).text((20, 100), "pasek zadań", font=fm, fill=(200, 200, 205))
        o.paste(pasek, (x, y0 + 50))
        android = Image.new("RGB", (330, 150), (60, 80, 110))
        maska = Image.new("L", (96, 96), 0)
        ImageDraw.Draw(maska).ellipse((0, 0, 95, 95), fill=255)
        tlo = Image.new("RGBA", (96, 96), (255, 255, 255, 255))
        ik = zmniejsz(im, 96)
        tlo.alpha_composite(ik)
        android.paste(tlo.convert("RGB"), (117, 10), maska)
        ImageDraw.Draw(android).text((105, 112), "pdfogarniam", font=fm, fill=(255, 255, 255))
        o.paste(android, (x, y0 + 210))
    return o


a, b = wariant_a(), wariant_b()
a.save(WY / "ikona-A-1024.png")
b.save(WY / "ikona-B-1024.png")
arkusz([("A — kartka „ogarnięta”", a), ("B — PDF + czat", b)]).save(WY / "ikony-arkusz.png")
print("ok")
