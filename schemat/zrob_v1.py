"""Buduje schemat/operacje.v1.json z v0: każda operacja jako osobny wariant (anyOf) z WYMAGANYMI
polami i bez dodatkowych pól. Wymuszanie odpowiedzi (Ollama `format`, LiteRT-LM `ResponseFormat.json`)
odcina wtedy zmyślone pola typu "pola", "argumenty", "parametry".
Uruchom: python schemat/zrob_v1.py"""
import json
from pathlib import Path

TU = Path(__file__).resolve().parent
v0 = json.loads((TU / "operacje.v0.json").read_text(encoding="utf-8"))
pola_def = v0["properties"]["operacje"]["items"]["properties"]
x_pola = dict(v0["x-pola"])
x_pola["dopytaj"] = ["pytanie"]  # pytanie do użytkownika jest obowiązkowe

warianty = []
for typ, pola in x_pola.items():
    props = {"typ": {"const": typ}}
    for p in pola:
        d = dict(pola_def[p])
        if p == "strony":
            d = {"type": "array", "items": {"type": "integer", "minimum": 1}, "minItems": 1}
        if p in ("strona", "przed_strona"):
            d = {"type": "integer", "minimum": 1}
        props[p] = d
    warianty.append({"type": "object", "properties": props, "required": ["typ", *pola], "additionalProperties": False})

v1 = {
    "$schema": v0["$schema"],
    "$id": "https://pdfogarniam.pl/schemat/operacje.v1.json",
    "title": "Lista operacji pdfogarniam (wersja 1: ścisła)",
    "description": v0["description"] + " Wersja 1: każda operacja ma tylko swoje pola, wszystkie wymagane.",
    "type": "object",
    "properties": {"operacje": {"type": "array", "items": {"anyOf": warianty}}},
    "required": ["operacje"],
    "additionalProperties": False,
    "x-pola": x_pola,
    "x-niszczace": v0["x-niszczace"],
}
(TU / "operacje.v1.json").write_text(json.dumps(v1, ensure_ascii=False, indent=1) + "\n", encoding="utf-8", newline="\n")

# Wariant płaski: jeden obiekt z polami z v0, ale BEZ dodatkowych pól. Zapas na wypadek, gdyby anyOf
# okazał się wolny w Ollamie (8.12 pomiar był zakłócony: kartę zajmował inny model, do sprawdzenia).
plaski = json.loads(json.dumps(v0))
it = plaski["properties"]["operacje"]["items"]
it["additionalProperties"] = False
it["properties"]["strony"] = {"type": "array", "items": {"type": "integer", "minimum": 1}, "minItems": 1}
plaski["required"] = ["operacje"]
plaski["additionalProperties"] = False
plaski["$id"] = "https://pdfogarniam.pl/schemat/operacje.v1-plaski.json"
plaski["title"] = "Lista operacji pdfogarniam (wersja 1, płaska: bez dodatkowych pól)"
plaski["x-pola"] = x_pola
(TU / "operacje.v1-plaski.json").write_text(json.dumps(plaski, ensure_ascii=False, indent=1) + "\n", encoding="utf-8", newline="\n")
print("zapisano operacje.v1.json (", len(warianty), "wariantow) i operacje.v1-plaski.json")
