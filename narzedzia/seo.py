"""SEO strony pdfogarniam.pl: dane strukturalne (JSON-LD), daty w mapie strony i sprawdzenie przed publikacją.

  python narzedzia/seo.py            # tylko sprawdza (lista warunków OK / BŁĄD, kod 1 przy błędzie)
  python narzedzia/seo.py --zapisz   # najpierw odświeża JSON-LD w index.html i daty w sitemap.xml, potem sprawdza

JSON-LD powstaje tutaj: opis aplikacji poniżej, a pytania i odpowiedzi brane są z sekcji „Najczęstsze pytania”
w index.html, więc zmiana FAQ na stronie wystarczy (potem --zapisz).
"""
from __future__ import annotations

import html
import json
import re
import subprocess
import sys
from datetime import date, datetime
from html.parser import HTMLParser
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
STRONA = REPO / "strona"
ADRES = "https://pdfogarniam.pl"
REPO_GITHUB = "https://github.com/baranowskiconsulting/pdfogarniam_budujemyai"
STRONY = {"index.html": "/", "regulamin.html": "/regulamin", "polityka-prywatnosci.html": "/polityka-prywatnosci"}
POCZATEK, KONIEC = "<!-- seo:jsonld -->", "<!-- /seo:jsonld -->"

APLIKACJA = {
    "@type": "SoftwareApplication",
    "@id": f"{ADRES}/#aplikacja",
    "name": "pdfogarniam",
    "description": (
        "Darmowy edytor PDF na Windows i Androida: poprawianie i dopisywanie tekstu, zaczernianie danych, komentarze, "
        "druk, czat z dokumentem i AI GO na zaznaczonym fragmencie. AI może działać w całości na komputerze "
        "albo telefonie, bez wysyłania dokumentu."
    ),
    "url": f"{ADRES}/",
    "downloadUrl": f"{ADRES}/#instalacja",
    "applicationCategory": "BusinessApplication",
    "applicationSubCategory": "Edytor PDF",
    "operatingSystem": "Windows 10, Windows 11, Android 12+",
    "inLanguage": "pl",
    "isAccessibleForFree": True,
    "offers": {"@type": "Offer", "price": "0", "priceCurrency": "PLN", "availability": "https://schema.org/InStock"},
    "featureList": [
        "Poprawianie istniejącego tekstu w PDF w tym samym stylu",
        "Dopisywanie tekstu w dowolnym miejscu strony",
        "AI GO: zmiana zaznaczonego fragmentu poleceniem",
        "Czat z dokumentem z numerami stron",
        "Dyktowanie na urządzeniu",
        "Zaczernianie danych, komentarze i szkice",
        "Druk 600 i 1200 dpi",
    ],
    "image": f"{ADRES}/img/og.jpg",
    "screenshot": [f"{ADRES}/img/{p}" for p in ("komputer-ai-go.webp", "komputer-czat.webp", "telefon-zaznaczenie.webp")],
    "license": "https://www.apache.org/licenses/LICENSE-2.0",
    "sameAs": [REPO_GITHUB],
    "author": {"@id": "https://danielbaranowski.pl/#daniel"},
    "publisher": {"@id": "https://budujemyai.pl/#organizacja"},
}
STALE = [
    {"@type": "WebSite", "@id": f"{ADRES}/#strona", "url": f"{ADRES}/", "name": "pdfogarniam", "inLanguage": "pl-PL",
     "publisher": {"@id": "https://budujemyai.pl/#organizacja"}},
    {"@type": "Person", "@id": "https://danielbaranowski.pl/#daniel", "name": "Daniel Baranowski", "url": "https://danielbaranowski.pl/"},
    {"@type": "Organization", "@id": "https://budujemyai.pl/#organizacja", "name": "BudujemyAI", "url": "https://budujemyai.pl/",
     "founder": {"@id": "https://danielbaranowski.pl/#daniel"}},
    APLIKACJA,
]


class Czytnik(HTMLParser):
    """Zbiera z HTML: <title>, <meta>, <link>, <img>, <h1>, bloki JSON-LD i pytania z <details>."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.tytul = ""
        self.meta: dict[str, str] = {}
        self.linki: dict[str, str] = {}
        self.obrazki: list[dict[str, str]] = []
        self.h1 = 0
        self.jsonld: list[str] = []
        self.pytania: list[tuple[str, str]] = []
        self._w: str | None = None  # gdzie teraz zbieramy tekst
        self._bufor = ""
        self._pytanie = ""

    def handle_starttag(self, tag: str, atrybuty: list[tuple[str, str | None]]) -> None:
        a = {k: v or "" for k, v in atrybuty}
        if tag == "title":
            self._w, self._bufor = "title", ""
        elif tag == "meta" and ("name" in a or "property" in a):
            self.meta[a.get("name") or a["property"]] = a.get("content", "")
        elif tag == "link" and "rel" in a:
            self.linki[a["rel"]] = a.get("href", "")
        elif tag == "img":
            self.obrazki.append(a)
        elif tag == "h1":
            self.h1 += 1
        elif tag == "script" and a.get("type") == "application/ld+json":
            self._w, self._bufor = "jsonld", ""
        elif tag == "details":
            self._pytanie = ""
        elif tag == "summary":
            self._w, self._bufor = "pytanie", ""
        elif tag == "p" and self._pytanie:
            self._w, self._bufor = "odpowiedz", ""

    def handle_endtag(self, tag: str) -> None:
        if tag == "title" and self._w == "title":
            self.tytul, self._w = self._bufor.strip(), None
        elif tag == "script" and self._w == "jsonld":
            self.jsonld.append(self._bufor)
            self._w = None
        elif tag == "summary" and self._w == "pytanie":
            self._pytanie, self._w = " ".join(self._bufor.split()), None
        elif tag == "p" and self._w == "odpowiedz":
            self.pytania.append((self._pytanie, " ".join(self._bufor.split())))
            self._pytanie, self._w = "", None

    def handle_data(self, dane: str) -> None:
        if self._w:
            self._bufor += dane


def czytaj(plik: str) -> tuple[str, Czytnik]:
    tekst = (STRONA / plik).read_text(encoding="utf-8")
    c = Czytnik()
    c.feed(tekst)
    return tekst, c


def jsonld(pytania: list[tuple[str, str]]) -> str:
    faq = {
        "@type": "FAQPage", "@id": f"{ADRES}/#pytania",
        "mainEntity": [{"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": o}} for q, o in pytania],
    }
    dane = {"@context": "https://schema.org", "@graph": [*STALE, faq]}
    # „</” w JSON wewnątrz <script> zamknęłoby znacznik: zapisujemy ukośnik jako \/
    return json.dumps(dane, ensure_ascii=False, indent=1).replace("</", "<\\/")


def data_zmiany(plik: str) -> str:
    """Data ostatniej zmiany pliku: z gita, a gdy plik ma niezapisane zmiany — dzisiejsza."""
    sciezka = f"strona/{plik}"
    zmieniony = subprocess.run(["git", "status", "--porcelain", "--", sciezka], cwd=REPO, capture_output=True, text=True).stdout.strip()
    if not zmieniony:
        d = subprocess.run(["git", "log", "-1", "--format=%cs", "--", sciezka], cwd=REPO, capture_output=True, text=True).stdout.strip()
        if d:
            return d
    return date.today().isoformat()


def zapisz() -> None:
    tekst, c = czytaj("index.html")
    if POCZATEK not in tekst or KONIEC not in tekst:
        raise SystemExit(f"W index.html brak znaczników {POCZATEK} … {KONIEC}")
    nl = "\r\n" if "\r\n" in tekst else "\n"
    blok = f'{POCZATEK}{nl}<script type="application/ld+json">{nl}{jsonld(c.pytania)}{nl}</script>{nl}{KONIEC}'.replace("\n", nl).replace("\r\r\n", "\r\n")
    a, b = tekst.index(POCZATEK), tekst.index(KONIEC) + len(KONIEC)
    nowy = tekst[:a] + blok + tekst[b:]
    if nowy != tekst:
        (STRONA / "index.html").write_bytes(nowy.encode("utf-8"))
        print("index.html: JSON-LD odświeżony")
    adresy = "".join(f"  <url><loc>{ADRES}{sciezka if sciezka != '/' else '/'}</loc><lastmod>{data_zmiany(plik)}</lastmod></url>\n"
                     for plik, sciezka in STRONY.items())
    mapa = f'<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n{adresy}</urlset>\n'
    if (STRONA / "sitemap.xml").read_text(encoding="utf-8") != mapa:
        (STRONA / "sitemap.xml").write_text(mapa, encoding="utf-8", newline="\n")
        print("sitemap.xml: daty odświeżone")


def sprawdz() -> int:
    wyniki: list[tuple[bool, str]] = []
    ok = lambda warunek, opis: wyniki.append((bool(warunek), opis))  # noqa: E731

    for plik, sciezka in STRONY.items():
        _, c = czytaj(plik)
        ok(20 <= len(c.tytul) <= 60, f"{plik}: tytuł 20–60 znaków ({len(c.tytul)}: {c.tytul})")
        opis = c.meta.get("description", "")
        ok(70 <= len(opis) <= 160, f"{plik}: opis 70–160 znaków ({len(opis)})")
        ok(c.linki.get("canonical") == ADRES + sciezka, f"{plik}: adres kanoniczny {ADRES + sciezka}")
        ok(c.h1 == 1, f"{plik}: jeden nagłówek H1 ({c.h1})")
        for m in ("og:title", "og:description", "og:url", "og:image", "og:locale", "og:site_name", "twitter:card"):
            ok(c.meta.get(m), f"{plik}: znacznik {m}")
        ok(c.meta.get("og:url") == ADRES + sciezka, f"{plik}: og:url = adres kanoniczny")
        obraz = c.meta.get("og:image", "")
        ok(obraz.startswith(ADRES + "/img/") and (STRONA / obraz.removeprefix(ADRES + "/")).exists(), f"{plik}: obrazek udostępnień istnieje ({obraz})")
        for i in c.obrazki:
            nazwa = i.get("src", "?")
            ok("alt" in i, f"{plik}: {nazwa} ma alt")
            ok(i.get("width") and i.get("height"), f"{plik}: {nazwa} ma wymiary")

    tekst, c = czytaj("index.html")
    ok(len(c.jsonld) == 1, f"index.html: jeden blok JSON-LD ({len(c.jsonld)})")
    if c.jsonld:
        try:
            dane = json.loads(c.jsonld[0])
            typy = [g.get("@type") for g in dane.get("@graph", [])]
            ok({"SoftwareApplication", "WebSite", "FAQPage", "Person", "Organization"} <= set(typy), f"JSON-LD: typy {typy}")
            faq = next(g for g in dane["@graph"] if g.get("@type") == "FAQPage")
            ok([(q["name"], q["acceptedAnswer"]["text"]) for q in faq["mainEntity"]] == c.pytania,
               f"JSON-LD: FAQ zgodne z {len(c.pytania)} pytaniami na stronie (inaczej: --zapisz)")
            ok(json.loads(jsonld(c.pytania)) == dane, "JSON-LD: aktualny względem narzedzia/seo.py (inaczej: --zapisz)")
        except (ValueError, StopIteration, KeyError) as e:
            ok(False, f"JSON-LD: poprawny ({e})")
    ok(len(c.pytania) >= 5, f"index.html: pytania w FAQ ({len(c.pytania)})")
    ok(REPO_GITHUB in tekst, "index.html: link do repo na GitHubie")

    mapa = (STRONA / "sitemap.xml").read_text(encoding="utf-8")
    for plik, sciezka in STRONY.items():
        wpis = re.search(rf"<loc>{re.escape(ADRES + sciezka)}</loc><lastmod>(\d{{4}}-\d{{2}}-\d{{2}})</lastmod>", mapa)
        ok(wpis, f"sitemap.xml: {sciezka} z datą zmiany")
        if wpis:
            ok(datetime.fromisoformat(wpis[1]).date() <= date.today(), f"sitemap.xml: data {sciezka} nie z przyszłości")
    roboty = (STRONA / "robots.txt").read_text(encoding="utf-8")
    ok(not re.search(r"(?mi)^disallow:\s*/\s*$", roboty), "robots.txt: nie blokuje strony")
    ok(f"Sitemap: {ADRES}/sitemap.xml" in roboty, "robots.txt: wskazuje mapę strony")
    ok((STRONA / "404.html").exists(), "404.html istnieje")
    ok((STRONA / "llms.txt").exists(), "llms.txt istnieje")
    vercel = json.loads((STRONA / "vercel.json").read_text(encoding="utf-8"))
    hosty = {h["value"] for r in vercel.get("redirects", []) for h in r.get("has", []) if h.get("type") == "host"}
    ok({"www.pdfogarniam.pl", "pdfogarniam-pl.vercel.app"} <= hosty, f"vercel.json: przekierowania na domenę ({sorted(hosty)})")
    ignor = (STRONA / ".vercelignore").read_text(encoding="utf-8").split()
    ok({".env*", ".vercel", ".wrangler"} <= set(ignor), ".vercelignore: pliki robocze nie idą na stronę")

    for dobry, opis in wyniki:
        print(("OK    " if dobry else "BŁĄD  ") + html.unescape(opis))
    bledy = sum(not d for d, _ in wyniki)
    print(f"\n{len(wyniki) - bledy}/{len(wyniki)} warunków OK")
    return 1 if bledy else 0


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    if "--zapisz" in sys.argv:
        zapisz()
    sys.exit(sprawdz())
