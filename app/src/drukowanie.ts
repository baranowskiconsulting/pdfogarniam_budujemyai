/**
 * Drukowanie: własne okno (strony, jakość 600/1200 dpi) i natywny druk systemu.
 *
 * Wbudowany druk przeglądarki PDF idzie przez `window.print()`, którego WebView na Androidzie nie
 * obsługuje (okno stało z pełnym paskiem i blokowało aplikację), a na Windows nie da się w nim
 * wybrać rozdzielczości. Dlatego:
 * - **Windows:** systemowe okno drukowania, drukarka dostaje 600 albo 1200 dpi, a strony rysuje ten
 *   sam silnik co na ekranie (z dopisanym tekstem i komentarzami), pasami, w rozdzielczości, którą
 *   drukarka przyjęła (`src-tauri/src/druk.rs`);
 * - **Android:** PDF z wybranymi stronami trafia do drukowania Androida ze wskazówką rozdzielczości
 *   (`DrukPlugin.kt`).
 */
import { invoke } from '@tauri-apps/api/core';
import { aktywnyId, v } from './dokument';
import { opisBledu, otworzOkno } from './okno';
import { wTauri } from './platforma';
import { naAndroidzie } from './ustawienia';

interface InfoDruku {
  dpiX: number;
  dpiY: number;
  kartkaSzer: number;
  kartkaWys: number;
  marginesX: number;
  marginesY: number;
  drukarka: string;
}

interface Strona {
  ref: unknown;
  size: { width: number; height: number };
}

/** Wysokość pasa strony w pikselach: przy 1200 dpi pas A4 to ok. 40 MB zamiast 560 MB całej strony. */
const WIERSZE_PASA = 1024;

let trwa = false;

/** „1-3, 5” → indeksy stron od 0, rosnąco i bez powtórzeń; `null`, gdy zapis jest zły. */
export function zakresStron(tekst: string, liczba: number): number[] | null {
  const wynik = new Set<number>();
  for (const kawalek of tekst.split(/[,;]/).map((t) => t.trim()).filter(Boolean)) {
    const m = /^(\d+)\s*(?:[-–]\s*(\d+))?$/.exec(kawalek);
    if (!m) return null;
    const od = Number(m[1]);
    const doS = m[2] ? Number(m[2]) : od;
    if (od < 1 || doS < od || doS > liczba) return null;
    for (let s = od; s <= doS; s++) wynik.add(s - 1);
  }
  return wynik.size ? [...wynik].sort((a, b) => a - b) : null;
}

export function oknoDruku(nazwa: string, status: (t: string) => void): void {
  const id = aktywnyId();
  if (!id) {
    status('Najpierw otwórz dokument, który chcesz wydrukować.');
    return;
  }
  if (!wTauri) {
    status('Drukowanie działa w aplikacji pdfogarniam (Windows i Android).');
    return;
  }
  if (trwa) {
    status('Drukowanie już trwa — poczekaj, aż się skończy.');
    return;
  }
  const strony = v().documents.listPages(id) as Strona[];
  let biezaca = 0;
  try { biezaca = v().get('stage').getCurrentPageIndex() ?? 0; } catch { /* brak: pierwsza */ }

  const okno = otworzOkno('Drukuj', `
    <fieldset class="druk-grupa">
      <legend>Strony</legend>
      <label><input type="radio" name="druk-strony" value="wszystkie" checked> Wszystkie (${strony.length})</label>
      <label><input type="radio" name="druk-strony" value="biezaca"> Bieżąca (${biezaca + 1})</label>
      <label><input type="radio" name="druk-strony" value="zakres"> Wybrane:
        <input type="text" data-a="zakres" inputmode="numeric" placeholder="np. 1-3, 5" aria-label="Strony do wydrukowania"></label>
    </fieldset>
    <fieldset class="druk-grupa">
      <legend>Jakość druku</legend>
      <label><input type="radio" name="druk-dpi" value="600" checked> <span><strong>600 dpi</strong> — ostry tekst, szybciej</span></label>
      <label><input type="radio" name="druk-dpi" value="1200"> <span><strong>1200 dpi</strong> — najwyższa; wolniej, gdy drukarka ją obsługuje</span></label>
    </fieldset>
    <p class="info">${naAndroidzie
      ? 'Za chwilę otworzy się drukowanie Androida: tam wybierzesz drukarkę albo „Zapisz jako PDF”. Rozdzielczość trafi do drukarki; jeśli nie obsługuje 1200 dpi, wydrukuje w swojej najwyższej.'
      : 'Za chwilę otworzy się okno drukowania Windows: tam wybierzesz drukarkę i liczbę kopii. Dopisany tekst i komentarze drukują się tak, jak widać je na ekranie.'}</p>
    <p class="info" data-a="postep" aria-live="polite"></p>
    <div class="wiersz koniec">
      <button type="button" class="przycisk" data-a="anuluj">Anuluj</button>
      <button type="button" class="przycisk akcent" data-a="drukuj">Drukuj</button>
    </div>`, { klasa: 'okno-druku', poZamknieciu: () => { przerwano = true; } });

  let przerwano = false;
  const postep = okno.q<HTMLElement>('postep');
  const zakresPole = okno.q<HTMLInputElement>('zakres');
  zakresPole.addEventListener('focus', () => {
    (okno.el.querySelector('input[name="druk-strony"][value="zakres"]') as HTMLInputElement).checked = true;
  });
  okno.q('anuluj').addEventListener('click', () => {
    przerwano = true;
    if (!trwa) okno.zamknij();
    else postep.textContent = 'Przerywam…';
  });
  okno.q<HTMLButtonElement>('drukuj').addEventListener('click', async () => {
    const wybor = (okno.el.querySelector('input[name="druk-strony"]:checked') as HTMLInputElement).value;
    const indeksy = wybor === 'wszystkie' ? strony.map((_, i) => i)
      : wybor === 'biezaca' ? [biezaca]
      : zakresStron(zakresPole.value, strony.length);
    if (!indeksy) {
      postep.textContent = `Wpisz numery stron od 1 do ${strony.length}, np. 1-3, 5.`;
      zakresPole.focus();
      return;
    }
    const dpi = Number((okno.el.querySelector('input[name="druk-dpi"]:checked') as HTMLInputElement).value);
    const przycisk = okno.q<HTMLButtonElement>('drukuj');
    przycisk.disabled = true;
    trwa = true;
    przerwano = false;
    try {
      const wynik = naAndroidzie
        ? await drukujAndroid(id, indeksy, strony, nazwa, dpi, (t) => { postep.textContent = t; }, () => przerwano)
        : await drukujWindows(indeksy, strony, nazwa, dpi, (t) => { postep.textContent = t; }, () => przerwano);
      if (wynik) {
        status(wynik);
        okno.zamknij();
      } else {
        postep.textContent = '';
      }
    } catch (err) {
      console.error(err);
      postep.textContent = `Nie udało się wydrukować: ${opisBledu(err)}`;
    } finally {
      trwa = false;
      przycisk.disabled = false;
    }
  });
}

async function drukujAndroid(
  id: string, indeksy: number[], strony: Strona[], nazwa: string, dpi: number,
  postep: (t: string) => void, przerwane: () => boolean,
): Promise<string> {
  postep('Przygotowuję plik do druku…');
  // Drukowanie Androida rysuje sam PDF bez warstwy adnotacji: dopisany tekst i komentarze by
  // zniknęły. Dokument z adnotacjami drukujemy więc jako strony narysowane naszym silnikiem
  // (jak na ekranie) w wybranej rozdzielczości; bez adnotacji — oryginalny PDF, wektorowo.
  const adnotacje = (v().get('annotation').list?.() ?? []).length > 0;
  let bajty: Uint8Array;
  if (adnotacje) {
    const pdf = await pdfZObrazowStron(indeksy, strony, dpi, postep, przerwane);
    if (!pdf) return 'Drukowanie przerwane.';
    bajty = pdf;
  } else {
    bajty = indeksy.length === strony.length
      ? new Uint8Array(await v().documents.download(id))
      : await v().get('pageEdit').extract(indeksy);
  }
  postep('Otwieram drukowanie Androida…');
  // WebView Androida nie przesyła surowych bajtów (ciało idzie jako JSON), więc base64
  await invoke('drukuj_pdf', { dane: await base64(bajty), nazwa, dpi });
  return `Otwarto drukowanie Androida (${opisStron(indeksy.length)}, ${dpi} dpi).`;
}

/**
 * PDF ze stron narysowanych jak na ekranie (z adnotacjami), w `dpi`. Każda strona to pasy obrazu
 * (po `WIERSZE_PASA` wierszy, RGB, FlateDecode), więc nawet 1200 dpi nie zajmuje całej pamięci
 * telefonu. `null`: przerwano.
 */
async function pdfZObrazowStron(
  indeksy: number[], strony: Strona[], dpi: number, postep: (t: string) => void, przerwane: () => boolean,
): Promise<Uint8Array | null> {
  const render = v().get('render');
  const kod = new TextEncoder();
  const czesci: Uint8Array[] = [];
  const przesuniecia: number[] = [];
  let dlugosc = 0;
  const dopisz = (b: Uint8Array | string) => {
    const u = typeof b === 'string' ? kod.encode(b) : b;
    czesci.push(u);
    dlugosc += u.length;
  };
  const obiekt = (nr: number, tresc: string, strumien?: Uint8Array) => {
    przesuniecia[nr] = dlugosc;
    if (strumien) {
      dopisz(`${nr} 0 obj\n${tresc}\nstream\n`);
      dopisz(strumien);
      dopisz('\nendstream\nendobj\n');
    } else {
      dopisz(`${nr} 0 obj\n${tresc}\nendobj\n`);
    }
  };
  dopisz('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n');
  // 1: katalog, 2: drzewo stron; dalej po kolei obiekty stron, treści i pasów
  let nastepny = 3;
  const strNr: number[] = [];
  for (const [n, i] of indeksy.entries()) {
    const s = strony[i];
    const szerPt = s.size.width;
    const wysPt = s.size.height;
    const skala = dpi / 72;
    const pasPt = WIERSZE_PASA / skala;
    const pasy: { nr: number; y: number; h: number }[] = [];
    for (let gora = 0; gora < wysPt; gora += pasPt) {
      if (przerwane()) return null;
      const wys = Math.min(pasPt, wysPt - gora);
      postep(`Przygotowuję stronę ${n + 1} z ${indeksy.length}… ${Math.min(100, Math.round(((gora + wys) / wysPt) * 100))}%`);
      const obraz = await render.renderPage(s.ref, {
        scale: skala, rect: { x: 0, y: gora, width: szerPt, height: wys }, format: 'bmp',
      });
      const bmp: Uint8Array = obraz.source.kind === 'bytes'
        ? obraz.source.bytes
        : new Uint8Array(await (await obraz.blob()).arrayBuffer());
      const { szer, wys: wysPx, rgb } = bmpNaRgb(bmp);
      const nr = nastepny++;
      const spak = await scisnij(rgb);
      obiekt(nr, `<< /Type /XObject /Subtype /Image /Width ${szer} /Height ${wysPx} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /Length ${spak.length} >>`, spak);
      pasy.push({ nr, y: gora, h: wys });
    }
    // treść strony: każdy pas na swoim miejscu (PDF liczy y od dołu)
    const tresc = pasy.map((p, k) =>
      `q ${szerPt.toFixed(3)} 0 0 ${p.h.toFixed(3)} 0 ${(wysPt - p.y - p.h).toFixed(3)} cm /P${k} Do Q`).join('\n');
    const trescNr = nastepny++;
    const trescB = kod.encode(tresc);
    obiekt(trescNr, `<< /Length ${trescB.length} >>`, trescB);
    const stronaNr = nastepny++;
    const zasoby = pasy.map((p, k) => `/P${k} ${p.nr} 0 R`).join(' ');
    obiekt(stronaNr, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${szerPt} ${wysPt}] /Resources << /XObject << ${zasoby} >> >> /Contents ${trescNr} 0 R >>`);
    strNr.push(stronaNr);
  }
  obiekt(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obiekt(2, `<< /Type /Pages /Kids [${strNr.map((n) => `${n} 0 R`).join(' ')}] /Count ${strNr.length} >>`);
  const xref = dlugosc;
  let tabela = `xref\n0 ${nastepny}\n0000000000 65535 f \n`;
  for (let nr = 1; nr < nastepny; nr++) tabela += `${String(przesuniecia[nr]).padStart(10, '0')} 00000 n \n`;
  dopisz(tabela);
  dopisz(`trailer\n<< /Size ${nastepny} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const wynik = new Uint8Array(dlugosc);
  let o = 0;
  for (const c of czesci) { wynik.set(c, o); o += c.length; }
  return wynik;
}

/** BMP z silnika (32 bity, RGBA w polach bitowych albo BGRA) → piksele RGB wiersz po wierszu od góry. */
function bmpNaRgb(bmp: Uint8Array): { szer: number; wys: number; rgb: Uint8Array } {
  const d = new DataView(bmp.buffer, bmp.byteOffset, bmp.byteLength);
  const poczatek = d.getUint32(10, true);
  const naglowek = d.getUint32(14, true);
  const szer = d.getInt32(18, true);
  const wysPole = d.getInt32(22, true);
  const wys = Math.abs(wysPole);
  const kompresja = d.getUint32(30, true);
  // przesunięcia kanałów z masek (BI_BITFIELDS) albo domyślnie BGRA
  let [ir, ig, ib] = [2, 1, 0];
  if (kompresja === 3) {
    const p = 14 + (naglowek >= 52 ? 40 : naglowek);
    const kanal = (m: number) => Math.round(Math.log2(m & -m) / 8);
    [ir, ig, ib] = [kanal(d.getUint32(p, true)), kanal(d.getUint32(p + 4, true)), kanal(d.getUint32(p + 8, true))];
  }
  const rgb = new Uint8Array(szer * wys * 3);
  for (let r = 0; r < wys; r++) {
    const zr = poczatek + (wysPole < 0 ? r : wys - 1 - r) * szer * 4;
    let c = r * szer * 3;
    for (let x = 0, z = zr; x < szer; x++, z += 4) {
      rgb[c++] = bmp[z + ir];
      rgb[c++] = bmp[z + ig];
      rgb[c++] = bmp[z + ib];
    }
  }
  return { szer, wys, rgb };
}

/** zlib (FlateDecode) przez wbudowany kompresor przeglądarki. */
async function scisnij(dane: Uint8Array): Promise<Uint8Array> {
  const strumien = new Blob([dane as BlobPart]).stream().pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(strumien).arrayBuffer());
}

/** `null`: okno systemu anulowano. */
async function drukujWindows(
  indeksy: number[], strony: Strona[], nazwa: string, dpi: number,
  postep: (t: string) => void, przerwane: () => boolean,
): Promise<string | null> {
  postep('Wybierz drukarkę w oknie Windows…');
  const info = await invoke<InfoDruku | null>('druk_rozpocznij', { nazwa, dpi });
  if (!info) return null;
  const render = v().get('render');
  try {
    for (const [n, i] of indeksy.entries()) {
      if (przerwane()) throw new Error('przerwano');
      const s = strony[i];
      const szerPt = s.size.width;
      const wysPt = s.size.height;
      // strona w prawdziwym rozmiarze; większa niż kartka — zmniejszona, żeby się zmieściła
      const k = Math.min(1, info.kartkaSzer / (szerPt * info.dpiX / 72), info.kartkaWys / (wysPt * info.dpiY / 72));
      const skala = (info.dpiY / 72) * k; // piksele na punkt PDF w pionie (pas rysujemy 1:1 w pionie)
      const docSzer = Math.round(szerPt * info.dpiX / 72 * k);
      const docWys = Math.round(wysPt * info.dpiY / 72 * k);
      const x0 = Math.round((info.kartkaSzer - docSzer) / 2) - info.marginesX;
      const y0 = Math.round((info.kartkaWys - docWys) / 2) - info.marginesY;
      const pasPt = WIERSZE_PASA / skala;
      await invoke('druk_strona');
      for (let gora = 0; gora < wysPt; gora += pasPt) {
        if (przerwane()) throw new Error('przerwano');
        const wys = Math.min(pasPt, wysPt - gora);
        postep(`Strona ${n + 1} z ${indeksy.length}… ${Math.min(100, Math.round(((gora + wys) / wysPt) * 100))}%`);
        const obraz = await render.renderPage(s.ref, {
          scale: skala,
          rect: { x: 0, y: gora, width: szerPt, height: wys },
          format: 'bmp',
        });
        const bmp: Uint8Array = obraz.source.kind === 'bytes'
          ? obraz.source.bytes
          : new Uint8Array(await (await obraz.blob()).arrayBuffer());
        // miejsce na kartce liczone z granic pasa, żeby pasy stykały się bez szczelin
        const yOd = Math.round(gora * skala);
        const yDo = Math.round((gora + wys) * skala);
        await invoke('druk_pas', bmp, {
          headers: {
            'x-x': String(x0), 'x-y': String(y0 + yOd), 'x-w': String(docSzer), 'x-h': String(yDo - yOd),
          },
        });
      }
      await invoke('druk_strona_koniec');
    }
    await invoke('druk_zakoncz');
  } catch (err) {
    await invoke('druk_anuluj').catch(() => {});
    if (err instanceof Error && err.message === 'przerwano') {
      return 'Drukowanie przerwane.';
    }
    throw err;
  }
  const dpiTekst = info.dpiX === info.dpiY ? `${info.dpiX} dpi` : `${info.dpiX}×${info.dpiY} dpi`;
  const mniej = Math.min(info.dpiX, info.dpiY) < dpi ? ` (drukarka przyjęła ${dpiTekst} zamiast ${dpi})` : ` w ${dpiTekst}`;
  return `Wysłano ${opisStron(indeksy.length)} do drukarki „${info.drukarka}”${mniej}.`;
}

/** Bajty → base64 przez czytnik plików przeglądarki (szybko także dla dużych dokumentów). */
function base64(bajty: Uint8Array): Promise<string> {
  return new Promise((ok, blad) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).slice(String(r.result).indexOf(',') + 1));
    r.onerror = () => blad(r.error);
    r.readAsDataURL(new Blob([bajty as BlobPart], { type: 'application/pdf' }));
  });
}

function opisStron(n: number): string {
  if (n === 1) return '1 stronę';
  const d = n % 10;
  const s = n % 100;
  return `${n} ${d >= 2 && d <= 4 && (s < 12 || s > 14) ? 'strony' : 'stron'}`;
}
