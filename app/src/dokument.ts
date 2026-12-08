/**
 * Wspólny dostęp do otwartego dokumentu w EmbedPDF: wtyczki, liczba stron, tekst stron (dla AI).
 * Paczka web-componentu nie publikuje typów wtyczek, więc typujemy je luźno.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
export type Wtyczka = Record<string, any>;
export interface Przegladarka {
  get(nazwa: string): Wtyczka;
  tryGet(nazwa: string): Wtyczka | null;
  documents: Wtyczka;
}

let przegladarka: Przegladarka | undefined;
let wersjaTresci = 0; // rośnie przy każdej zmianie treści (zaczernienie, edycja, nowe strony)
let pamiec: { id: string; wersja: number; strony: string[] } | null = null;

export function ustawPrzegladarke(v: Przegladarka): void {
  przegladarka = v;
  v.documents.onOpened?.(() => { wersjaTresci++; });
}

const podlaczone = new Set<string>();
/** Zdarzenia wtyczek działają dla aktywnego dokumentu: podłączamy je raz dla każdego otwartego pliku. */
export function podlaczDokument(id: string, dodatkowo: () => void): void {
  if (podlaczone.has(id)) return;
  podlaczone.add(id);
  const p = v();
  const zmiana = () => { wersjaTresci++; };
  p.get('redaction').onApplied?.(zmiana);
  p.get('annotation').onCreated?.(zmiana);
  p.get('annotation').onUpdated?.(zmiana);
  p.get('annotation').onDeleted?.(zmiana);
  p.documents.onPagesChanged?.(zmiana);
  try { p.get('commands').enableCategory('redaction'); } catch { /* starsza wersja */ }
  p.get('fonts').ensureLoaded?.().catch(() => {});
  dodatkowo();
}

export function v(): Przegladarka {
  if (!przegladarka) throw new Error('Przeglądarka PDF jeszcze się ładuje.');
  return przegladarka;
}

export function aktywnyId(): string | null {
  return przegladarka?.documents.getActiveId() ?? null;
}

export function liczbaStron(): number {
  const id = aktywnyId();
  return (id && przegladarka?.documents.get(id)?.pageCount) || 0;
}

export function oznaczZmiane(): void { wersjaTresci++; }

/** Licznik zmian treści: zaznaczenie zapamiętane przy starszej wersji nie może już niczego zmieniać. */
export function wersja(): number { return wersjaTresci; }

/** Tekst każdej strony (warstwa tekstowa PDF). Pamiętany do następnej zmiany dokumentu. */
export async function tekstStron(): Promise<string[]> {
  const id = aktywnyId();
  if (!id) throw new Error('Najpierw otwórz plik PDF.');
  if (pamiec && pamiec.id === id && pamiec.wersja === wersjaTresci) return pamiec.strony;
  const s = v().get('selection');
  // readTextInRange czyta stronę bez ruszania zaznaczenia użytkownika (selectPage psuł zaznaczenie
  // i przy dwóch równoczesnych odczytach mieszał strony)
  const strony: string[] = [];
  for (const p of v().documents.listPages(id) ?? []) {
    try {
      strony.push(String(await s.readTextInRange({ start: { page: p.ref, index: 0 }, end: { page: p.ref, index: 1_000_000_000 } })).trim());
    } catch {
      strony.push('');
    }
  }
  // tekst wpisany w edytorze (pola tekstowe) nie jest w warstwie tekstowej strony — dokładamy go
  try {
    for (const a of v().get('annotation').list()) {
      if (a.subtype !== 'free-text' || !a.contents) continue;
      const i = v().documents.getPageIndex(a.page);
      if (i >= 0 && i < strony.length) strony[i] += `\n${a.contents}`;
    }
  } catch { /* bez dopisków */ }
  if (aktywnyId() === id) pamiec = { id, wersja: wersjaTresci, strony };
  return strony;
}

/** Tekst dokumentu z oznaczeniem stron, przycięty do budżetu modelu. */
export async function tekstDokumentu(budzet: number): Promise<{ tekst: string; stron: number; przeczytano: number; pusty: boolean }> {
  const strony = await tekstStron();
  let tekst = '';
  let przeczytano = 0;
  for (const [i, t] of strony.entries()) {
    const kawalek = `[Strona ${i + 1}]\n${t || '(brak tekstu na tej stronie, np. skan)'}\n\n`;
    if (tekst.length + kawalek.length > budzet) {
      if (przeczytano === 0) { tekst = kawalek.slice(0, budzet); przeczytano = 1; }
      break;
    }
    tekst += kawalek;
    przeczytano = i + 1;
  }
  return { tekst: tekst.trim(), stron: strony.length, przeczytano, pusty: strony.every((t) => !t) };
}
