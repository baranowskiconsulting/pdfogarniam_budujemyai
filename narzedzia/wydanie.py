"""
Wydanie pdfogarniam: pliki do pobrania, sumy SHA-256, strona/pobierz/info.json i (opcjonalnie) wysyłka na Cloudflare R2.

Wcześniej zbuduj (z folderu app):
  npx tauri build --bundles nsis                         → instalator Windows
  npx tauri android build --apk --target aarch64         → APK podpisany kluczem wydania (C:/dev/_tmp/pdfogarniam/klucze)

Użycie:
  python narzedzia/wydanie.py                 # przygotuj pliki w C:/dev/_tmp/pdfogarniam/wydanie/<wersja> i info.json
  python narzedzia/wydanie.py --wyslij        # to samo + wysyłka na R2 (wymaga `npx wrangler login`)
"""
from __future__ import annotations

import argparse
import hashlib
import json
import shutil
import subprocess
from datetime import date
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
APP = REPO / "app"
CEL = Path("C:/dev/_tmp/pdfogarniam/wydanie")
KUBEL = "pdfogarniam-pobierz"
ADRES = "https://pobierz.pdfogarniam.pl"


def wersja() -> str:
    return json.loads((APP / "src-tauri" / "tauri.conf.json").read_text(encoding="utf-8"))["version"]


def sha256(p: Path) -> str:
    h = hashlib.sha256()
    with p.open("rb") as f:
        for kawalek in iter(lambda: f.read(1 << 20), b""):
            h.update(kawalek)
    return h.hexdigest()


def main() -> None:
    arg = argparse.ArgumentParser()
    arg.add_argument("--wyslij", action="store_true", help="wyślij pliki na Cloudflare R2 przez wrangler")
    a = arg.parse_args()

    silniki = list((APP / "dist/assets").glob("*.wasm"))
    if len(silniki) != 1:
        raise SystemExit(f"W dist/assets jest {len(silniki)} plików .wasm zamiast jednego: @embedpdf/engine-runtime-wasm32 "
                         "i @embedpdf/viewer mają różne wersje (docs/pulapki.md)")

    w = wersja()
    folder = CEL / w
    folder.mkdir(parents=True, exist_ok=True)
    zrodla = {
        "windows": (APP / "src-tauri/target/release/bundle/nsis" / f"pdfogarniam_{w}_x64-setup.exe", f"pdfogarniam_{w}_x64-setup.exe"),
        # APK arm64 kopiowany po budowie do C:/dev/_tmp/pdfogarniam/wydanie (folder build ma tylko ostatni cel)
        "android": (CEL / "pdfogarniam-aarch64-release.apk", f"pdfogarniam_{w}_arm64.apk"),
    }
    info: dict = {"wersja": w, "data": date.today().isoformat()}
    for klucz, (zrodlo, nazwa) in zrodla.items():
        if not zrodlo or not Path(zrodlo).exists():
            raise SystemExit(f"Brak pliku dla {klucz}: {zrodlo}")
        cel = folder / nazwa
        shutil.copy2(zrodlo, cel)
        info[klucz] = {"plik": nazwa, "url": f"{ADRES}/{w}/{nazwa}", "rozmiar": cel.stat().st_size, "sha256": sha256(cel)}
        print(f"{klucz:8} {nazwa:40} {cel.stat().st_size:>11} B  {info[klucz]['sha256']}")

    (folder / "SHA256SUMS.txt").write_text(
        "".join(f"{info[k]['sha256']}  {info[k]['plik']}\n" for k in ("windows", "android")), encoding="utf-8")
    pobierz = REPO / "strona" / "pobierz"
    pobierz.mkdir(parents=True, exist_ok=True)
    (pobierz / "info.json").write_text(json.dumps(info, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"info.json -> {pobierz / 'info.json'}")

    if a.wyslij:
        typy = {"windows": "application/vnd.microsoft.portable-executable", "android": "application/vnd.android.package-archive"}
        for klucz in ("windows", "android"):
            p = info[klucz]
            subprocess.run([
                "npx", "--yes", "wrangler@4", "r2", "object", "put", f"{KUBEL}/{w}/{p['plik']}",
                "--file", str(folder / p["plik"]), "--remote",
                "--content-type", typy[klucz],
                "--content-disposition", f'attachment; filename="{p["plik"]}"',
                "--cache-control", "public, max-age=31536000, immutable",
            ], check=True, shell=True)
        print("Wysłano na R2.")


if __name__ == "__main__":
    main()
