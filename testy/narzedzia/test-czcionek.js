/**
 * Sprawdza zamianę tekstu w uruchomionej aplikacji (`npm run dev`, konsola strony):
 *   const t = await import('/@fs/C:/dev/pdfogarniam_budujemyai/testy/narzedzia/test-czcionek.js');
 *   await t.sprawdz('rozne-czcionki.pdf', 0, 'Dane wyciągu', 'Dane wyciągu');
 * Zamiana na TEN SAM tekst nie powinna zostawić śladu: `roznica` to udział zmienionych pikseli liter,
 * `przesuniecie` — o ile punktów nowy tekst stoi obok starego (najlepsze dopasowanie).
 */
const SKALA = 4;
const czekaj = (ms) => new Promise((r) => setTimeout(r, ms));

export async function otworz(plik) {
  for (let i = 0; i < 60 && !window.pdfogarniam?.viewer; i++) await czekaj(500);
  const v = window.pdfogarniam.viewer;
  const r = await fetch(`/@fs/C:/dev/pdfogarniam_budujemyai/testy/pliki-wzorcowe/${plik}`);
  if (!r.ok) throw new Error(`${plik}: ${r.status}`);
  await v.documents.open({ kind: 'bytes', bytes: new Uint8Array(await r.arrayBuffer()), name: plik });
  await czekaj(1800);
  return v;
}

async function obraz(v, ref, rect) {
  const img = await v.get('render').renderPage(ref, { scale: SKALA, rect, format: 'bmp' });
  const b = img.source.bytes, d = new DataView(b.buffer, b.byteOffset), p = d.getUint32(10, true);
  const szary = new Uint8Array(img.width * img.height);
  for (let i = 0; i < szary.length; i++) szary[i] = (b[p + i * 4] + b[p + i * 4 + 1] + b[p + i * 4 + 2]) / 3;
  return { w: img.width, h: img.height, szary, url: URL.createObjectURL(new Blob([b], { type: 'image/bmp' })) };
}

function porownaj(a, b, dx, dy) {
  let roz = 0, atrament = 0;
  for (let y = 10; y < a.h - 10; y++) for (let x = 10; x < a.w - 10; x++) {
    const p = a.szary[y * a.w + x], q = b.szary[(y + dy) * b.w + x + dx];
    roz += Math.abs(p - q); atrament += 255 - p;
  }
  return roz / Math.max(1, atrament);
}

/** Zaznacza `fraza` (pierwsze wystąpienie na stronie) i zamienia na `nowy`. */
export async function sprawdz(plik, strona, fraza, nowy, opcje = {}) {
  // bez `nowy`: zamiana na ten sam tekst
  const v = opcje.bezOtwierania ? window.pdfogarniam.viewer : await otworz(plik);
  const ref = v.documents.listPages(v.documents.getActiveId())[strona].ref;
  const hity = [...(await v.get('search').findAll({ text: fraza }))];
  const h = hity.find((x) => JSON.stringify(x.page) === JSON.stringify(ref));
  if (!h) return { fraza, blad: 'nie znaleziono' };
  // `opcje.dlugosc`: zaznacz tyle znaków od początku frazy (np. cały akapit na kilka linii)
  v.get('selection').select({ start: { page: h.page, index: h.start }, end: { page: h.page, index: h.start + (opcje.dlugosc ?? h.count) } });
  await czekaj(300);
  const z = await window.pdfogarniam.przechwyc();
  nowy ??= fraza = z.tekst;
  const o = z.prostokaty.reduce((s, p) => ({ y: Math.min(s.y, p.y), y2: Math.max(s.y2, p.y + p.height) }), { y: 1e9, y2: 0 });
  const rect = { x: 30, y: o.y - 6, width: 535, height: o.y2 - o.y + 12 };
  const przed = await obraz(v, ref, rect);
  const t0 = performance.now();
  const wynik = await window.pdfogarniam.zamienFragment(z, nowy);
  const ms = Math.round(performance.now() - t0);
  const po = await obraz(v, ref, rect);
  obrazy.push({ plik, fraza, przed: przed.url, po: po.url });
  const ad = v.get('annotation').list().filter((a) => a.subtype === 'free-text').pop();
  const b = ad?.richText?.body;
  const r = { fraza, ms, ...wynik, czcionka: ad?.fontFamily ?? (b && `${b.family} ${b.weight}${b.italic ? ' italic' : ''}`), rozmiar: ad?.fontSize ?? b?.size, kolor: ad?.fontColor ?? b?.color,
    kawalki: ad?.richText?.paragraphs?.flatMap((p) => p.runs).map((k) => `${k.text}${k.style ? ` {${[k.style.family, k.style.weight, k.style.italic ? 'italic' : '', k.style.size, k.style.color].filter(Boolean).join(' ')}}` : ''}`) };
  if (nowy === fraza) {
    let naj = [porownaj(przed, po, 0, 0), 0, 0];
    r.roznica = +naj[0].toFixed(3);
    for (let dy = -8; dy <= 8; dy++) for (let dx = -8; dx <= 8; dx++) {
      const p = porownaj(przed, po, dx, dy);
      if (p < naj[0]) naj = [p, dx, dy];
    }
    r.przesuniecie = [naj[1] / SKALA, naj[2] / SKALA];
    r.poDopasowaniu = +naj[0].toFixed(3);
  }
  return r;
}

const obrazy = [];
/** Pokazuje pary „przed / po” z ostatnich prób na całym ekranie (zrzut do obejrzenia); `pokaz(false)` chowa. */
export function pokaz(od = 0, ile = 6) {
  document.getElementById('test-czcionek')?.remove();
  if (od === false) return;
  const d = document.createElement('div');
  d.id = 'test-czcionek';
  d.style.cssText = 'position:fixed;inset:0;z-index:99999;background:#8fa3b5;overflow:auto;padding:6px;font:11px sans-serif;color:#000';
  for (const o of obrazy.slice(od, od + ile)) {
    d.insertAdjacentHTML('beforeend', `<div>${o.plik} — ${o.fraza}</div><img src="${o.przed}" style="width:100%;display:block;margin-bottom:2px"><img src="${o.po}" style="width:100%;display:block;margin-bottom:8px">`);
  }
  document.body.append(d);
}
