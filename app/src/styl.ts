/**
 * Styl zaznaczonych liter prosto z PDF: krój, pogrubienie, pochylenie, rozmiar i kolor.
 *
 * Przeglądarka PDF nie mówi, jaką czcionką napisany jest fragment, ale silnik pod spodem (PDFium) to wie.
 * Uruchamiamy ten sam plik silnika drugi raz (w instalatorze jest jeden: `embedpdf.wasm`), dajemy mu tylko
 * tę jedną stronę, odczytujemy litery i od razu ją zamykamy. Gdy cokolwiek się nie zgadza (inny tekst,
 * uszkodzony plik), zwracamy `null`, a edycja działa po staremu: czcionka dokumentu, rozmiar z wysokości.
 */
import { v } from './dokument';

/* eslint-disable @typescript-eslint/no-explicit-any */
export interface Styl {
  /** Nazwa dla `fontFamily`: czcionka z dokumentu, jeśli można nią pisać, inaczej dołączony odpowiednik. */
  czcionka: string;
  rozmiar: number;
  /** `#rrggbb` */
  kolor: string;
  /** Nazwa czcionki zapisana w PDF (brak: krój wybrany ręcznie albo nieznany). */
  zrodlo?: string;
}
/** `szer`: szerokość litery w dokumencie (punkty). */
export interface Litera { znak: string; styl: Styl; szer?: number }
export interface StylFragmentu {
  litery: Litera[];
  /** Od górnej krawędzi zaznaczenia do linii bazowej pierwszej litery (punkty); `null` przy tekście obróconym. */
  baza: number | null;
}

/** Krój odpowiednika Liberation po nazwie czcionki z PDF i znacznikach z jej opisu (ISO 32000, tabela „Font flags”). */
export function rodzaj(nazwa: string, flagi = 0): 'sans' | 'serif' | 'mono' {
  const n = nazwa.toLowerCase().replace(/[\s_-]/g, '');
  if (/mono|courier|consol|typewriter|menlo|cousine|lucidacons|code/.test(n)) return 'mono';
  if (/sans|arial|helvet|calibri|verdana|tahoma|segoe|roboto|lato|carlito|aptos|opensans|montserrat|poppins|inter|trebuc|univers|frutiger|futura|gothic|grotes/.test(n)) return 'sans';
  if (/serif|times|roman|georgia|garamond|cambria|caladea|palatino|antiqua|minion|century|bodoni|caslon|tinos|baskerville|constantia|charter|bookman|didot|merriw|playfair|libertin|^cm(r|bx|ti)/.test(n)) return 'serif';
  if (flagi & 1) return 'mono'; // FixedPitch
  if (flagi & 2) return 'serif'; // Serif
  return 'sans';
}

const prosta = (t: string) => t.replace(/^[A-Z]{6}\+/, '').toLowerCase().replace(/[^a-z0-9]/g, '');
/** „Arial Regular” i „ArialMT” to ta sama czcionka. */
const bezOdmiany = (t: string) => prosta(t).replace(/(regular|normal|book|mt|ps)+$/g, '');

function dobierzCzcionke(nazwa: string, flagi: number, waga: number, pochylonaMacierz: boolean): string {
  // waga z silnika to szacunek z grubości kresek (kursywa Timesa z Edge ma „610”): liczy się tylko,
  // gdy nazwa nic nie mówi, np. „CIDFont+F1”
  const bezNazwy = !/[a-z]{4}/i.test(nazwa.replace(/^[A-Z]{6}\+/, '').replace(/cid|font|type/gi, ''));
  const gruba = /bold|black|heavy|semibold|demi|grub/i.test(nazwa) || (flagi & 0x40000) !== 0 || (bezNazwy && waga >= 650);
  const pochylona = /ital|obliq|kurs/i.test(nazwa) || (flagi & 64) !== 0 || pochylonaMacierz;
  const lista = ((v().get('fonts').getFontList()?.fonts ?? []) as
    { name: string; source: string; familyName: string; postScriptName: string | null; canChoose: boolean; weight: number; italic: boolean }[])
    .filter((f) => f.source === 'document' && f.canChoose);
  // ta sama czcionka osadzona w dokumencie w całości: najlepszy wybór, nie ma różnicy
  const cel = bezOdmiany(nazwa);
  const zDokumentu = cel && (lista.find((f) => [f.postScriptName, f.name].some((x) => x && bezOdmiany(x) === cel))
    ?? lista.find((f) => bezOdmiany(f.familyName) === cel && f.weight >= 600 === gruba && f.italic === pochylona));
  if (zDokumentu) return zDokumentu.name;
  const odmiana = `${gruba ? '-bold' : ''}${pochylona ? '-italic' : ''}`;
  if (/calibri|carlito/i.test(nazwa)) return `carlito${odmiana}`;
  const kroj = rodzaj(nazwa, flagi);
  if (kroj === 'mono') return gruba ? 'liberation-mono-bold' : 'liberation-mono';
  return `liberation-${kroj}${odmiana}`;
}

/** Czcionka dołączona do aplikacji (main.ts → config.fonts): znamy jej dokładne szerokości liter. */
export const dolaczona = (czcionka: string): boolean => /^(liberation|carlito)(-|$)/.test(czcionka);

let silnik: Promise<any> | null = null;
function pdfium(): Promise<any> {
  silnik ??= (async () => {
    const [{ default: start }, { default: adres }] = await Promise.all([
      import('@embedpdf/engine-runtime-wasm32'), import('@embedpdf/engine-runtime-wasm32/wasm-url'),
    ]);
    const m = await start({ locateFile: () => adres });
    m._FPDF_InitLibrary();
    return m;
  })();
  silnik.catch(() => { silnik = null; });
  return silnik;
}

/** Porównanie tekstu bez odstępów i łączników (PDF zapisuje je różnie). */
const rdzen = (t: string) => t.replace(/[\s\u0000-\u001f\u00ad\u2010-\u2015\ufffe\uffff-]/g, '');

/**
 * Litery strony `strona` od indeksu `od` do `do_` (bez niego) ze stylem. `tekst` to ten sam fragment
 * odczytany przez przeglądarkę: jeśli silnik widzi co innego, nie zgadujemy.
 */
export async function odczytajStyl(strona: any, od: number, do_: number, tekst: string): Promise<StylFragmentu | null> {
  let m: any;
  let dane = 0, dok = 0, kartka = 0, tp = 0, bufor = 0;
  try {
    const i = v().documents.getPageIndex(strona);
    const bajty: Uint8Array = await v().get('pageEdit').extract([i]); // sama strona: szybko także w dużych plikach
    m = await pdfium();
    dane = m._malloc(bajty.length);
    m.HEAPU8.set(bajty, dane);
    dok = m._FPDF_LoadMemDocument(dane, bajty.length, 0);
    if (!dok) return null;
    kartka = m._FPDF_LoadPage(dok, 0);
    tp = kartka && m._FPDFText_LoadPage(kartka);
    if (!tp) return null;
    const ile = m._FPDFText_CountChars(tp);
    if (od < 0 || do_ > ile || od >= do_) return null;

    const NAZWA = 512;
    bufor = m._malloc(NAZWA + 64);
    const liczby = bufor + NAZWA; // miejsce na wyniki liczbowe (wyrównane do 8 bajtów)
    const f32 = (k: number) => m.HEAPF32[(liczby >> 2) + k];
    const pamiec = new Map<string, string>();
    const litery: Litera[] = [];
    // zaznaczenie sięga do najwyższej litery w linii, a czcionki w jednej linii mogą mieć różne wysokości
    let pierwszaLinia: { y: number; gora: number } | null = null;
    let obrocony = false;
    let poprzedni: { x: number; y: number } | null = null;
    for (let k = od; k < do_; k++) {
      const dl = m._FPDFText_GetFontInfo(tp, k, bufor, NAZWA, liczby);
      const nazwa = dl > 1 ? new TextDecoder().decode(m.HEAPU8.slice(bufor, bufor + Math.min(dl, NAZWA) - 1)) : '';
      const flagi = dl > 1 ? m.HEAP32[liczby >> 2] : 0;
      const waga = m._FPDFText_GetFontWeight(tp, k);
      // rozmiar na stronie = rozmiar czcionki × skala z macierzy tekstu (Word i Chrome zapisują go na różne sposoby)
      let skala = 1, pochylonaMacierz = false;
      if (m._FPDFText_GetMatrix(tp, k, liczby)) {
        const [a, b, c, d] = [f32(0), f32(1), f32(2), f32(3)];
        skala = Math.hypot(c, d) || 1;
        if (Math.abs(b) > 0.01 * Math.hypot(a, b)) obrocony = true;
        else pochylonaMacierz = Math.abs(c) > 0.1 * Math.abs(d);
      }
      const rozmiar = Math.round(m._FPDFText_GetFontSize(tp, k) * skala * 100) / 100;
      let kolor = '#000000';
      if (m._FPDFText_GetFillColor(tp, k, liczby, liczby + 4, liczby + 8, liczby + 12)) {
        kolor = `#${[0, 1, 2].map((n) => m.HEAPU32[(liczby >> 2) + n].toString(16).padStart(2, '0')).join('')}`;
      }
      // niewidoczna warstwa tekstu w skanie po OCR (tryb 3): jej kolor nic nie znaczy
      const obiekt = m._FPDFText_GetTextObject(tp, k);
      if (obiekt && m._FPDFTextObj_GetTextRenderMode(obiekt) === 3) kolor = '#000000';
      const klucz = `${nazwa}|${flagi}|${waga}|${pochylonaMacierz}`;
      let czcionka = pamiec.get(klucz);
      if (czcionka === undefined) { czcionka = dobierzCzcionke(nazwa, flagi, waga, pochylonaMacierz); pamiec.set(klucz, czcionka); }
      let szer: number | undefined;
      let poczatek: { x: number; y: number } | null = null;
      if (m._FPDFText_GetLooseCharBox(tp, k, liczby + 16)) {
        const [lewo, gora, prawo] = [f32(4), f32(5), f32(6)]; // FS_RECTF: lewo, góra, prawo, dół
        if (prawo > lewo) szer = prawo - lewo;
        if (m._FPDFText_GetCharOrigin(tp, k, liczby, liczby + 8)) {
          poczatek = { x: m.HEAPF64[liczby >> 3], y: m.HEAPF64[(liczby + 8) >> 3] };
          if (gora > poczatek.y) {
            pierwszaLinia ??= { y: poczatek.y, gora };
            if (Math.abs(poczatek.y - pierwszaLinia.y) < 0.5) pierwszaLinia.gora = Math.max(pierwszaLinia.gora, gora);
          }
        }
      }
      // ramka pochylonej litery obejmuje jej ogonek, a w ligaturze („fi” jednym znakiem) obie litery mają
      // ramkę całości: prawdziwa szerokość to odstęp do następnej litery
      const przed = litery[litery.length - 1];
      if (przed?.szer && poprzedni && poczatek && Math.abs(poczatek.y - poprzedni.y) < 0.5) {
        const odstep = poczatek.x - poprzedni.x;
        if (odstep > -0.01 && odstep < przed.szer) przed.szer = Math.max(0, odstep);
      }
      poprzedni = poczatek;
      litery.push({ znak: String.fromCodePoint(m._FPDFText_GetUnicode(tp, k) || 32), styl: { czcionka, rozmiar, kolor, zrodlo: nazwa }, szer });
    }
    if (rdzen(litery.map((l) => l.znak).join('')) !== rdzen(tekst)) return null;
    if (litery.some((l) => !(l.styl.rozmiar >= 1 && l.styl.rozmiar <= 400))) return null;
    return { litery, baza: pierwszaLinia && !obrocony ? pierwszaLinia.gora - pierwszaLinia.y : null };
  } catch (e) {
    console.warn('styl fragmentu', e);
    return null;
  } finally {
    if (m) {
      if (tp) m._FPDFText_ClosePage(tp);
      if (kartka) m._FPDF_ClosePage(kartka);
      if (dok) m._FPDF_CloseDocument(dok);
      if (dane) m._free(dane);
      if (bufor) m._free(bufor);
    }
  }
}

const tenSam = (a: Styl, b: Styl) => a.czcionka === b.czcionka && a.kolor === b.kolor && Math.abs(a.rozmiar - b.rozmiar) < 0.05;

/** Styl, którym napisana jest większość fragmentu (odstępy się nie liczą). */
export function stylGlowny(litery: Litera[]): Styl | null {
  const ile = new Map<string, { styl: Styl; n: number }>();
  for (const l of litery) {
    if (!l.znak.trim()) continue;
    const k = `${l.styl.czcionka}|${l.styl.rozmiar}|${l.styl.kolor}`;
    const w = ile.get(k) ?? { styl: l.styl, n: 0 };
    w.n++;
    ile.set(k, w);
  }
  return [...ile.values()].sort((a, b) => b.n - a.n)[0]?.styl ?? litery[0]?.styl ?? null;
}

export interface Kawalek { tekst: string; styl: Styl }

/** Litery → kawałki w jednym stylu. Odstęp dołącza do poprzedniego kawałka: sam nie tworzy nowego stylu. */
export function naKawalki(litery: Litera[]): Kawalek[] {
  const wynik: Kawalek[] = [];
  for (const l of litery) {
    const ost = wynik[wynik.length - 1];
    if (ost && (!l.znak.trim() || tenSam(ost.styl, l.styl))) ost.tekst += l.znak;
    else wynik.push({ tekst: l.znak, styl: l.styl });
  }
  return wynik;
}

/** Skleja sąsiednie kawałki w tym samym stylu i pomija puste. */
export function scal(kawalki: Kawalek[]): Kawalek[] {
  const wynik: Kawalek[] = [];
  for (const k of kawalki) {
    if (!k.tekst) continue;
    const ost = wynik[wynik.length - 1];
    if (ost && (tenSam(ost.styl, k.styl) || !k.tekst.trim())) ost.tekst += k.tekst;
    else wynik.push({ ...k });
  }
  return wynik;
}
