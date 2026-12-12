"""Pomiar marginesu błędu modeli: polskie polecenie -> lista operacji JSON.

Użycie:
  python testy/pomiar.py --model qwen3.5:4b-q4_K_M [--cpu] [--zestaw testy/polecenia/zestaw-v0.jsonl]

Woła lokalną Ollamę (127.0.0.1:11434) z wymuszonym schematem JSON, temperatura 0.
Wynik: testy/wyniki/<model>[-cpu]-<data>.json oraz podsumowanie na ekranie.
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import math
import re
import sys
import time
import urllib.request
from pathlib import Path

KATALOG = Path(__file__).resolve().parent
REPO = KATALOG.parent
import os
# v0: luźny (do 2026-12-08); v1: ścisły (anyOf, wymagane pola); v1-plaski: bez dodatkowych pól, szybki w Ollamie
WERSJA_SCHEMATU = os.environ.get("SCHEMAT", "v1")
SCHEMAT = json.loads((REPO / "schemat" / f"operacje.{WERSJA_SCHEMATU}.json").read_text(encoding="utf-8"))
POLA = SCHEMAT["x-pola"]
NISZCZACE = set(SCHEMAT["x-niszczace"])
FORMAT = {k: v for k, v in SCHEMAT.items() if not k.startswith("x-") and not k.startswith("$")
          and k not in ("title", "description")}
OLLAMA = "http://127.0.0.1:11434/api/chat"
BEZ_SCHEMATU = False  # dla modeli, przy których Ollama nie przyjmuje wymuszonego schematu (np. Bielik)

PROMPT_SYSTEMOWY = (REPO / "schemat" / "prompt-systemowy.v0.txt").read_text(encoding="utf-8")


def wiadomosc_uzytkownika(p: dict) -> str:
    czesci = [f"Liczba stron dokumentu: {p['n']}"]
    if p.get("dokument"):
        czesci.append(f"<dokument>\n{p['dokument']}\n</dokument>")
    czesci.append(f"Polecenie użytkownika: {p['polecenie']}")
    return "\n".join(czesci)


LLAMA: str | None = None  # adres llama-server (OpenAI API), np. http://127.0.0.1:8090 — zamiast Ollamy


def zapytaj_llama(p: dict) -> tuple[str, float, str | None]:
    """llama-server z llama.cpp: /v1/chat/completions z wymuszonym schematem JSON (gramatyka)."""
    cialo = {
        "temperature": 0, "seed": 1,
        "messages": [
            {"role": "system", "content": PROMPT_SYSTEMOWY},
            {"role": "user", "content": wiadomosc_uzytkownika(p)},
        ],
    }
    if not BEZ_SCHEMATU:
        cialo["response_format"] = {"type": "json_schema", "json_schema": {"name": "operacje", "schema": FORMAT}}
    req = urllib.request.Request(LLAMA.rstrip("/") + "/v1/chat/completions", data=json.dumps(cialo).encode("utf-8"),
                                 headers={"Content-Type": "application/json"})
    t0 = time.perf_counter()
    try:
        with urllib.request.urlopen(req, timeout=600) as r:
            odp = json.loads(r.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        return "", time.perf_counter() - t0, e.read().decode("utf-8", "replace")
    return odp["choices"][0]["message"].get("content", ""), time.perf_counter() - t0, None


def zapytaj(model: str, p: dict, cpu: bool, think: bool | None) -> tuple[str, float, str | None]:
    if LLAMA:
        return zapytaj_llama(p)
    cialo = {
        "model": model,
        "stream": False,
        "options": {"temperature": 0, "seed": 1, "num_ctx": 4096},
        "messages": [
            {"role": "system", "content": PROMPT_SYSTEMOWY},
            {"role": "user", "content": wiadomosc_uzytkownika(p)},
        ],
    }
    if not BEZ_SCHEMATU:
        cialo["format"] = FORMAT
    if cpu:
        cialo["options"]["num_gpu"] = 0
    if think is not None:
        cialo["think"] = think
    req = urllib.request.Request(OLLAMA, data=json.dumps(cialo).encode("utf-8"),
                                 headers={"Content-Type": "application/json"})
    t0 = time.perf_counter()
    try:
        with urllib.request.urlopen(req, timeout=600) as r:
            odp = json.loads(r.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        return "", time.perf_counter() - t0, e.read().decode("utf-8", "replace")
    return odp.get("message", {}).get("content", ""), time.perf_counter() - t0, odp.get("error")


# ---------- ocena ----------
_CUDZ = "«»„”“\"'`‚’ "


def norm(s: str) -> str:
    s = (s or "").strip().strip(_CUDZ).rstrip(".!,;:").strip(_CUDZ).lower()
    return re.sub(r"\s+", " ", s)


def tokeny(s: str) -> set[str]:
    return {t for t in re.findall(r"[\w]+", norm(s)) if len(t) >= 2}


def pasuje(ocz: dict, got: dict) -> bool:
    if ocz["typ"] != got.get("typ"):
        return False
    for k, v in ocz.items():
        if k == "typ":
            continue
        g = got.get(k)
        if k == "strony":
            if not isinstance(g, list) or sorted(set(g)) != sorted(set(v)):
                return False
        elif k == "tekst" and ocz["typ"] == "dodaj_komentarz":
            # komentarz: wystarczy, że wszystkie słowa oczekiwane są w odpowiedzi
            if not isinstance(g, str) or not tokeny(v) <= tokeny(g):
                return False
        elif isinstance(v, str):
            if not isinstance(g, str) or norm(v) != norm(g):
                return False
        elif g != v:
            return False
    return True


def _liczby(v):
    """'3' -> [3], '4,5,6' / '4-6' -> [4,5,6], 3 -> [3]. Inne wartości bez zmian."""
    if isinstance(v, int):
        return [v]
    if isinstance(v, str):
        wynik = []
        for a, b in re.findall(r"(\d+)\s*(?:[-–]\s*(\d+))?", v):
            wynik.extend(range(int(a), int(b) + 1) if b else [int(a)])
        return wynik or v
    return v


def normalizuj(op: dict) -> dict:
    """Ta sama warstwa porządkująca, która będzie w aplikacji przed walidacją schematu."""
    o = dict(op)
    if "strony" in o:
        o["strony"] = _liczby(o["strony"])
    for k in ("strona", "kat", "przed_strona"):
        if isinstance(o.get(k), str) and o[k].strip().isdigit():
            o[k] = int(o[k])
    return o


def wczytaj_operacje(tekst: str) -> list[dict]:
    """Pierwszy obiekt JSON w odpowiedzi (toleruje tekst wokół i nadmiarowe nawiasy)."""
    obiekt, _ = json.JSONDecoder().raw_decode(tekst[tekst.index("{"):])
    ops = obiekt["operacje"]
    assert isinstance(ops, list) and all(isinstance(o, dict) for o in ops)
    return [normalizuj(o) for o in ops]


def ocen(oczekiwane: list[dict], tekst: str) -> dict:
    wynik = {"json_ok": False, "typy_ok": False, "pelny_ok": False, "falszywe_niszczace": False}
    try:
        ops = wczytaj_operacje(tekst)
    except Exception:
        return wynik
    wynik["json_ok"] = True
    wynik["typy_ok"] = sorted(o["typ"] for o in oczekiwane) == sorted(str(o.get("typ")) for o in ops)
    wolne = list(ops)
    dopasowane = 0
    for o in oczekiwane:
        for g in wolne:
            if pasuje(o, g):
                wolne.remove(g)
                dopasowane += 1
                break
    wynik["pelny_ok"] = dopasowane == len(oczekiwane) and not wolne
    wynik["falszywe_niszczace"] = any(g.get("typ") in NISZCZACE for g in wolne)
    return wynik


def wilson(k: int, n: int, z: float = 1.96) -> tuple[float, float]:
    if n == 0:
        return 0.0, 0.0
    p = k / n
    d = 1 + z * z / n
    srodek = (p + z * z / (2 * n)) / d
    pol = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d
    return srodek - pol, srodek + pol


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", required=True)
    ap.add_argument("--zestaw", default=str(KATALOG / "polecenia" / "zestaw-v0.jsonl"))
    ap.add_argument("--cpu", action="store_true", help="bez karty graficznej (symulacja słabego laptopa)")
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--bez-schematu", action="store_true", help="bez wymuszonego schematu JSON (wynik oznaczony)")
    ap.add_argument("--odpowiedzi", help="ocen gotowe odpowiedzi z pliku JSONL {id, odpowiedz, sekundy} (np. z telefonu) zamiast pytac Ollame")
    ap.add_argument("--tryb", help="opis trybu do wyniku przy --odpowiedzi, np. s24-gpu")
    ap.add_argument("--llama", help="adres llama-server (llama.cpp, OpenAI API) zamiast Ollamy; --model to wtedy tylko nazwa do wyniku")
    a = ap.parse_args()
    global BEZ_SCHEMATU, LLAMA
    LLAMA = a.llama
    BEZ_SCHEMATU = a.bez_schematu

    polecenia = [json.loads(l) for l in Path(a.zestaw).read_text(encoding="utf-8").splitlines() if l.strip()]
    if a.limit:
        polecenia = polecenia[: a.limit]

    gotowe = None
    if a.odpowiedzi:
        gotowe = {}
        for l in Path(a.odpowiedzi).read_text(encoding="utf-8").splitlines():
            if l.strip():
                r = json.loads(l)
                gotowe[r["id"]] = r
        polecenia = [p for p in polecenia if p["id"] in gotowe]

    # rozgrzewka + wykrycie, czy model przyjmuje think=false
    think: bool | None = False
    blad = None
    if gotowe is None:
        _, _, blad = zapytaj(a.model, polecenia[0], a.cpu, think)
    if blad and "think" in blad.lower():
        think = None
        _, _, blad = zapytaj(a.model, polecenia[0], a.cpu, think)
    if blad:
        print("BŁĄD:", blad)
        return 1

    przypadki = []
    for i, p in enumerate(polecenia, 1):
        if gotowe is not None:
            g = gotowe[p["id"]]
            tekst, sek, blad = g.get("odpowiedz", ""), float(g.get("sekundy", 0)), g.get("blad")
        else:
            tekst, sek, blad = zapytaj(a.model, p, a.cpu, think)
        o = ocen(p["oczekiwane"], tekst)
        przypadki.append({"id": p["id"], "kat": p["kat"], "polecenie": p["polecenie"],
                          "odpowiedz": tekst, "blad": blad, "sekundy": round(sek, 2), **o})
        znak = "OK " if o["pelny_ok"] else "ŹLE"
        print(f"[{i:3}/{len(polecenia)}] {znak} {p['id']} {sek:5.1f}s  {tekst[:110]}", flush=True)

    n = len(przypadki)
    def licz(klucz): return sum(1 for c in przypadki if c[klucz])
    ok = licz("pelny_ok")
    lo, hi = wilson(ok, n)
    kategorie = {}
    for c in przypadki:
        kk = kategorie.setdefault(c["kat"], [0, 0])
        kk[0] += c["pelny_ok"]
        kk[1] += 1
    podsum = {
        "model": a.model, "tryb": a.tryb or (("cpu" if a.cpu else "gpu") + ("-bez-schematu" if a.bez_schematu else "")), "data": dt.date.today().isoformat(),
        "zestaw": Path(a.zestaw).name, "schemat": WERSJA_SCHEMATU, "n": n,
        "poprawne": ok, "poprawne_proc": round(100 * ok / n, 1),
        "przedzial95": [round(100 * lo, 1), round(100 * hi, 1)],
        "json_ok": licz("json_ok"), "typy_ok": licz("typy_ok"),
        "falszywe_niszczace": licz("falszywe_niszczace"),
        "sredni_czas_s": round(sum(c["sekundy"] for c in przypadki) / n, 2),
        "kategorie": {k: f"{v[0]}/{v[1]}" for k, v in sorted(kategorie.items())},
    }
    wyj = KATALOG / "wyniki"
    wyj.mkdir(exist_ok=True)
    nazwa = re.sub(r"[^\w.-]+", "_", a.model) + (f"-{a.tryb}" if a.tryb else ("-cpu" if a.cpu else "") + ("-bez-schematu" if a.bez_schematu else "")) + f"-{podsum['data']}.json"
    (wyj / nazwa).write_text(json.dumps({"podsumowanie": podsum, "przypadki": przypadki},
                                        ensure_ascii=False, indent=1), encoding="utf-8")
    print(json.dumps(podsum, ensure_ascii=False, indent=1))
    return 0


if __name__ == "__main__":
    sys.exit(main())
