/**
 * Wykonanie listy operacji (schemat operacje.v1.json) na otwartym dokumencie.
 * Używane przy ogólnych poleceniach z Claude. Model nigdy nie dotyka pliku: zwraca listę,
 * użytkownik ją widzi i zatwierdza, a zmiany robi ten kod przez API przeglądarki PDF.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { aktywnyId, liczbaStron, oznaczZmiane, tekstStron, v } from './dokument';
import { przechwyc, zamienFragment } from './edycja';

export type Operacja =
  | { typ: 'usun_strony'; strony: number[] }
  | { typ: 'obroc_strony'; strony: number[]; kat: 90 | 180 | 270 }
  | { typ: 'przenies_strony'; strony: number[]; przed_strona: number }
  | { typ: 'wyodrebnij_strony'; strony: number[] }
  | { typ: 'scal_z_plikiem'; plik: string }
  | { typ: 'dodaj_komentarz'; strona: number; tekst: string }
  | { typ: 'zakresl'; fraza: string }
  | { typ: 'dodaj_tekst'; strona: number; tekst: string; pozycja: 'gora' | 'dol' }
  | { typ: 'dodaj_podpis'; strona: number }
  | { typ: 'zaczernij_wzorzec'; wzorzec: 'PESEL' | 'NIP' | 'telefon' | 'email' | 'IBAN' }
  | { typ: 'zaczernij_fraze'; fraza: string }
  | { typ: 'zamien_tekst'; fraza: string; nowy_tekst: string }
  | { typ: 'rozpoznaj_tekst' }
  | { typ: 'usun_komentarze' }
  | { typ: 'zapisz'; bez_komentarzy: boolean }
  | { typ: 'dopytaj'; pytanie: string };

const NISZCZACE = new Set(['usun_strony', 'zaczernij_wzorzec', 'zaczernij_fraze', 'zamien_tekst', 'usun_komentarze']);

export function czyNiszczaca(o: Operacja): boolean { return NISZCZACE.has(o.typ); }

const lista = (s: number[]) => s.join(', ');

export function opisOperacji(o: Operacja): string {
  switch (o.typ) {
    case 'usun_strony': return `Usuń strony: ${lista(o.strony)}`;
    case 'obroc_strony': return `Obróć strony ${lista(o.strony)} o ${o.kat}°`;
    case 'przenies_strony': return `Przenieś strony ${lista(o.strony)} przed stronę ${o.przed_strona}`;
    case 'wyodrebnij_strony': return `Zapisz strony ${lista(o.strony)} jako osobny plik`;
    case 'scal_z_plikiem': return `Dołącz na końcu inny plik PDF (${o.plik}) — wybierzesz go z dysku`;
    case 'dodaj_komentarz': return `Komentarz na stronie ${o.strona}: „${o.tekst}”`;
    case 'zakresl': return `Zakreśl: „${o.fraza}”`;
    case 'dodaj_tekst': return `Dopisz na stronie ${o.strona} (${o.pozycja === 'gora' ? 'u góry' : 'na dole'}): „${o.tekst}”`;
    case 'dodaj_podpis': return `Podpis na stronie ${o.strona} — złożysz go sam narzędziem „Podpis”`;
    case 'zaczernij_wzorzec': return `Zaczernij wszystkie: ${o.wzorzec}`;
    case 'zaczernij_fraze': return `Zaczernij: „${o.fraza}”`;
    case 'zamien_tekst': return `Zamień „${o.fraza}” na „${o.nowy_tekst}”`;
    case 'rozpoznaj_tekst': return 'Rozpoznaj tekst ze skanu (OCR) — dojdzie w kolejnym etapie';
    case 'usun_komentarze': return 'Usuń wszystkie komentarze';
    case 'zapisz': return o.bez_komentarzy ? 'Zapisz kopię bez komentarzy' : 'Zapisz kopię pliku';
    case 'dopytaj': return `AI pyta: ${o.pytanie}`;
  }
}

/** Sprawdza numery stron (model potrafi się pomylić o jeden albo wyjść poza dokument). */
export function problemy(ops: Operacja[]): string[] {
  const n = liczbaStron();
  const zle: string[] = [];
  const sprawdz = (s: number, gdzie: string) => { if (!Number.isInteger(s) || s < 1 || s > n) zle.push(`${gdzie}: strona ${s} nie istnieje (dokument ma ${n} stron)`); };
  for (const o of ops) {
    if ('strony' in o) o.strony.forEach((s) => sprawdz(s, opisOperacji(o)));
    if ('strona' in o) sprawdz(o.strona, opisOperacji(o));
    if (o.typ === 'przenies_strony' && (o.przed_strona < 1 || o.przed_strona > n + 1)) zle.push(`${opisOperacji(o)}: zła pozycja`);
  }
  if (ops.filter((o) => o.typ === 'usun_strony').flatMap((o) => (o as { strony: number[] }).strony).length >= n) {
    zle.push('Nie można usunąć wszystkich stron dokumentu.');
  }
  return zle;
}

const KOMENTARZE = new Set(['text', 'note', 'popup', 'highlight', 'underline', 'strikeout', 'squiggly', 'caret', 'insert-text', 'replace-text']);

/** Kolejność: zmiany tekstu przed operacjami na stronach (te w kolejności podanej przez model), zapis na końcu. */
const PIERWSZE = new Set(['zamien_tekst', 'zaczernij_fraze', 'zaczernij_wzorzec', 'zakresl', 'usun_komentarze']);
const OSTATNIE = new Set(['dodaj_podpis', 'rozpoznaj_tekst', 'zapisz', 'dopytaj']);
const etap = (o: Operacja) => (PIERWSZE.has(o.typ) ? 0 : OSTATNIE.has(o.typ) ? 2 : 1);

export interface Narzedzia {
  zapisz(bezKomentarzy: boolean): Promise<void>;
  zapiszStrony(bajty: Uint8Array, strony: number[]): Promise<void>;
  wybierzPdfDoScalenia(): Promise<Uint8Array | null>;
}

/**
 * Gdzie są teraz strony oryginału: `poz[i]` = numer strony z oryginału (1…n) stojącej na pozycji i.
 * Model podaje numery stron oryginału; po usunięciu albo przeniesieniu strony przeliczamy je tutaj.
 */
let poz: number[] = [];
function teraz(orig: number): number {
  const i = poz.indexOf(orig);
  if (i < 0) throw new Error(`strona ${orig} została już usunięta albo nie istnieje`);
  return i; // indeks 0-based w bieżącym dokumencie
}

/** Wykonuje operacje. Zwraca opis każdej (co zrobiono / dlaczego nie). */
export async function wykonaj(ops: Operacja[], narzedzia: Narzedzia): Promise<string[]> {
  const raport: string[] = [];
  poz = Array.from({ length: liczbaStron() }, (_, i) => i + 1);
  const posortowane = ops.map((o, i) => ({ o, i })).sort((a, b) => etap(a.o) - etap(b.o) || a.i - b.i).map((x) => x.o);
  for (const o of posortowane) {
    try {
      const wynik = await jedna(o, narzedzia);
      // „[!]” na końcu = operacja wykonana tylko częściowo (np. nie każdy numer udało się zaczernić)
      const czesciowo = wynik.endsWith(' [!]');
      raport.push(`${czesciowo ? '⚠' : '✓'} ${opisOperacji(o)}${wynik.replace(' [!]', '')}`);
    } catch (e) {
      raport.push(`✗ ${opisOperacji(o)}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  oznaczZmiane();
  return raport;
}

async function jedna(o: Operacja, narzedzia: Narzedzia): Promise<string> {
  const przegl = v();
  const strony = przegl.get('pageEdit');
  const ann = przegl.get('annotation');
  const idx = (s: number[]) => s.map(teraz);
  switch (o.typ) {
    case 'usun_strony': {
      const ktore = idx(o.strony);
      await strony.delete(ktore);
      poz = poz.filter((_, i) => !ktore.includes(i));
      return '';
    }
    case 'obroc_strony': await strony.rotateBy(idx(o.strony), o.kat === 270 ? -90 : o.kat); return '';
    case 'przenies_strony': {
      const ktore = idx(o.strony).sort((a, b) => a - b);
      const przed = o.przed_strona > Math.max(...poz) ? null : teraz(o.przed_strona);
      await strony.reorder(ktore, przed === null ? 'end' : { before: przed });
      const przenoszone = ktore.map((i) => poz[i]);
      const reszta = poz.filter((_, i) => !ktore.includes(i));
      const gdzie = przed === null ? reszta.length : Math.max(0, reszta.indexOf(poz[przed]));
      poz = [...reszta.slice(0, gdzie), ...przenoszone, ...reszta.slice(gdzie)];
      return '';
    }
    case 'wyodrebnij_strony': {
      const bajty: Uint8Array = await strony.extract(idx(o.strony));
      await narzedzia.zapiszStrony(bajty, o.strony);
      return '';
    }
    case 'scal_z_plikiem': {
      const bajty = await narzedzia.wybierzPdfDoScalenia();
      if (!bajty) return ' (pominięto: nie wybrano pliku)';
      await strony.insertFromBytes(bajty);
      return '';
    }
    case 'dodaj_komentarz':
      await ann.create(teraz(o.strona), { subtype: 'text', rect: { x: 24, y: 24, width: 24, height: 24 }, contents: o.tekst });
      return ' (ikonka w lewym górnym rogu strony)';
    case 'zakresl': {
      const hity = await znajdz(o.fraza);
      for (const h of hity) {
        przegl.get('selection').select(zakresHitu(h));
        await ann.createFromSelection('highlight');
      }
      return hity.length ? ` (${hity.length}×)` : ' (nie znaleziono)';
    }
    case 'dodaj_tekst': {
      const s = rozmiar(teraz(o.strona));
      const y = o.pozycja === 'gora' ? 20 : s.height - 56; // miejsce na dwie linie
      const { annotation } = await ann.create(teraz(o.strona), {
        subtype: 'free-text', rect: { x: 40, y, width: s.width - 80, height: 34 }, contents: o.tekst,
        fontFamily: 'liberation-sans', fontSize: 11, fontColor: '#000000', // z polskimi literami
      });
      try { await ann.update(annotation.ref, { strokeWidth: 0 }); } catch { /* bez ramki i tak */ }
      return '';
    }
    case 'dodaj_podpis': return ' — użyj „Wstawianie → Podpis” w pasku przeglądarki';
    case 'zaczernij_fraze': return zaczernij([o.fraza]);
    case 'zaczernij_wzorzec': {
      const teksty = (await tekstStron()).join('\n');
      const trafienia = [...new Set(znajdzWzorzec(o.wzorzec, teksty))];
      if (!trafienia.length) return ' (nie znaleziono w tekście dokumentu)';
      return zaczernij(trafienia);
    }
    case 'zamien_tekst': {
      // od lewej do prawej, za każdym razem szukamy od nowa: zamiana przepisuje resztę linii
      // (z tą samą zamianą), więc dalsze wystąpienia w tej linii znikają z warstwy tekstu
      let ile = 0;
      let zaDlugie = 0;
      for (let proba = 0; proba < 200; proba++) {
        const [h] = await znajdz(o.fraza);
        if (!h) break;
        przegl.get('selection').select(zakresHitu(h));
        // prostokąty z zaznaczenia mają wysokość linii (jak przy ręcznej edycji), więc wielkość czcionki wychodzi ta sama
        const z = await przechwyc();
        // przechwyc() dołącza kropkę albo przecinek z końca linii: muszą wrócić za nowym tekstem
        const dolaczone = z ? Math.max(0, z.zakres.end.index - zakresHitu(h).end.index) : 0;
        const koncowka = dolaczone && o.nowy_tekst ? z!.tekst.slice(-dolaczone) : '';
        const { nachodzi } = await zamienFragment(
          z ?? { tekst: o.fraza, strona: h.page, prostokaty: h.segments.map((s: any) => s.rect), zakres: zakresHitu(h) },
          o.nowy_tekst.endsWith(koncowka) ? o.nowy_tekst : o.nowy_tekst + koncowka, undefined, undefined, [o.fraza, o.nowy_tekst],
        );
        ile++;
        if (nachodzi) zaDlugie++;
      }
      if (!ile) return ' (nie znaleziono)';
      if (zaDlugie) return ` (${ile}×; w ${zaDlugie} miejscach nowy tekst nachodzi na następną linię — sprawdź) [!]`;
      return ` (${ile}×)`;
    }
    case 'rozpoznaj_tekst': return ' (jeszcze niedostępne)';
    case 'usun_komentarze': {
      const doUsuniecia = ann.list().filter((a: any) => KOMENTARZE.has(a.subtype));
      for (const a of doUsuniecia) await ann.delete(a.ref);
      return ` (${doUsuniecia.length})`;
    }
    case 'zapisz': await narzedzia.zapisz(o.bez_komentarzy); return '';
    case 'dopytaj': return '';
  }
}

function rozmiar(strona: number): { width: number; height: number } {
  const id = aktywnyId();
  const s = id ? v().documents.listPages(id)?.[strona]?.size : null;
  return s ?? { width: 595, height: 842 };
}

function zakresHitu(h: any) {
  // koniec zakresu jest wyłączny (sprawdzone: count-1 gubił ostatnią literę)
  return { start: { page: h.page, index: h.start }, end: { page: h.page, index: h.start + h.count } };
}

async function znajdz(fraza: string): Promise<any[]> {
  const s = v().get('search');
  return [...(await s.findAll({ text: fraza }))];
}

/** Prawdziwe zaczernienie (treść znika z pliku) wszystkich wystąpień fraz. */
async function zaczernij(frazy: string[]): Promise<string> {
  const przegl = v();
  const red = przegl.get('redaction');
  const refs: any[] = [];
  const nieznalezione: string[] = [];
  for (const f of frazy) {
    const hity = await znajdz(f);
    if (!hity.length) nieznalezione.push(f);
    for (const h of hity) {
      for (const seg of h.segments) {
        const { mark } = await red.markArea(h.page, seg.rect);
        refs.push(mark.ref);
      }
    }
  }
  if (refs.length) await red.apply(refs);
  if (!nieznalezione.length) return refs.length ? ` (${refs.length} miejsc)` : ' (nie znaleziono)';
  // dane znalezione w tekście, ale nie na stronie (np. numer złamany między liniami): użytkownik musi to wiedzieć
  return ` (zaczerniono ${refs.length} miejsc; NIE udało się zaczernić: ${nieznalezione.join(', ')} — zrób to ręcznie narzędziem „Zaczernianie”) [!]`;
}

/** Wzorce danych osobowych z kontrolą sum (model wybiera tylko rodzaj, numery znajduje kod). */
export function znajdzWzorzec(w: string, tekst: string): string[] {
  const t = tekst.replace(/­/g, '-');
  const wszystkie = (re: RegExp) => [...t.matchAll(re)].map((m) => m[0]);
  switch (w) {
    case 'PESEL': return wszystkie(/(?<!\d)\d{11}(?!\d)/g).filter(peselOk);
    case 'NIP': return wszystkie(/(?<!\d)\d{3}[-  ]?\d{3}[-  ]?\d{2}[-  ]?\d{2}(?!\d)|(?<!\d)\d{3}-?\d{2}-?\d{2}-?\d{3}(?!\d)/g).filter((x) => nipOk(x.replace(/[-  ]/g, '')));
    // PDF-y często mają twarde spacje (U+00A0) między grupami cyfr
    case 'telefon': return wszystkie(/(?:\+48[  ]?)?(?<!\d)\d{3}[  -]?\d{3}[  -]?\d{3}(?!\d)/g);
    case 'email': return wszystkie(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g);
    // z kodem kraju (PL61 1090 …) albo polski numer bez „PL” (26 cyfr, np. 61 1090 1014 …); zawsze z sumą kontrolną
    case 'IBAN': return [
      ...wszystkie(/\b[A-Z]{2}\d{2}(?:[ \u00a0]?\d{4}){4,7}(?:[ \u00a0]?\d{1,4})?/g).filter((x) => ibanOk(x)),
      ...wszystkie(/(?<![\dA-Za-z])\d{2}(?:[ \u00a0]?\d{4}){6}(?!\d)/g).filter((x) => ibanOk('PL' + x)),
    ];
    default: return [];
  }
}

function peselOk(p: string): boolean {
  const w = [1, 3, 7, 9, 1, 3, 7, 9, 1, 3];
  const s = w.reduce((a, x, i) => a + x * Number(p[i]), 0);
  return (10 - (s % 10)) % 10 === Number(p[10]);
}

/** Suma kontrolna IBAN (ISO 13616, mod 97): kod kraju i cyfry kontrolne na koniec, litery na liczby. */
export function ibanOk(iban: string): boolean {
  const z = iban.replace(/[\s\u00a0]/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(z)) return false;
  let reszta = 0;
  for (const c of z.slice(4) + z.slice(0, 4)) {
    const liczba = c >= 'A' ? String(c.charCodeAt(0) - 55) : c;
    for (const cyfra of liczba) reszta = (reszta * 10 + Number(cyfra)) % 97;
  }
  return reszta === 1;
}

function nipOk(n: string): boolean {
  if (n.length !== 10) return false;
  const w = [6, 5, 7, 2, 3, 4, 5, 6, 7];
  const s = w.reduce((a, x, i) => a + x * Number(n[i]), 0) % 11;
  return s !== 10 && s === Number(n[9]);
}
