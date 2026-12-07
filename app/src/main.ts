import '@embedpdf/viewer';
import './style.css';
import { teksty } from './teksty';

/** Rodzaje adnotacji, które traktujemy jako „komentarze” (usuwane przy „Zapisz bez komentarzy”).
 *  Tekst dopisany na stronie (free-text), podpisy (stamp, ink) i pola formularzy zostają. */
const KOMENTARZE = new Set([
  'text', 'note', 'popup', 'highlight', 'underline', 'strikeout', 'squiggly', 'caret',
  'insert-text', 'replace-text',
]);

// Typy minimalne: paczka web-componentu nie publikuje deklaracji pluginów.
type Ref = unknown;
interface Adnotacja { ref: Ref; subtype: string }
interface ApiAdnotacji {
  list(): Adnotacja[];
  delete(ref: Ref): Promise<unknown>;
  export(): Promise<unknown>;
  import(bundle: unknown, opts?: { history?: boolean }): Promise<unknown>;
}
interface Viewer {
  get(nazwa: 'annotation'): ApiAdnotacji;
  documents: {
    getActiveId(): string | null;
    download(id: string): Promise<ArrayBuffer | Uint8Array>;
    onOpened(fn: (e: { documentId: string }) => void): () => void;
  };
}
type ElementPrzegladarki = HTMLElement & { config: Record<string, unknown>; src: unknown; viewer?: Viewer };

const el = document.getElementById('przegladarka') as ElementPrzegladarki;
const wybor = document.getElementById('wybierz-plik') as HTMLInputElement;
const btnZapisz = document.getElementById('zapisz') as HTMLButtonElement;
const btnZapiszBez = document.getElementById('zapisz-bez') as HTMLButtonElement;
const nazwaPliku = document.getElementById('nazwa-pliku') as HTMLSpanElement;
const status = document.getElementById('status') as HTMLElement;

let nazwa = 'dokument.pdf';
let viewer: Viewer | undefined;

el.config = { locale: 'pl', theme: { accent: '#e8590c' } };

el.addEventListener('epdf:ready', (e) => {
  viewer = (e as CustomEvent<{ viewer: Viewer }>).detail?.viewer ?? el.viewer;
  // do testów w przeglądarce
  (window as unknown as { pdfogarniam: unknown }).pdfogarniam = { viewer, kopiaBezKomentarzy };
  viewer?.documents.onOpened(({ documentId }) => {
    // plik mógł przyjść z przycisku, przeciągnięcia albo menu przeglądarki: nazwa zawsze z dokumentu
    const dok = (viewer?.documents as unknown as { get(id: string): { name?: string } | null }).get(documentId);
    if (dok?.name) nazwa = dok.name;
    nazwaPliku.textContent = nazwa;
    btnZapisz.disabled = false;
    btnZapiszBez.disabled = false;
    ustawStatus(teksty.otwarto(nazwa));
  });
});

wybor.addEventListener('change', () => {
  const plik = wybor.files?.[0];
  if (!plik) return;
  nazwa = plik.name;
  nazwaPliku.textContent = plik.name;
  el.src = plik;
  wybor.value = '';
});

btnZapisz.addEventListener('click', () => void zapisz(false));
btnZapiszBez.addEventListener('click', () => void zapisz(true));

async function zapisz(bezKomentarzy: boolean): Promise<void> {
  if (!viewer) return;
  const id = viewer.documents.getActiveId();
  if (!id) return;
  try {
    if (!bezKomentarzy) {
      const bajty = await viewer.documents.download(id);
      pobierz(bajty, dopisek(nazwa, 'zmieniony'));
      ustawStatus(teksty.zapisano(dopisek(nazwa, 'zmieniony')));
    } else {
      const { bajty, pominieto } = await kopiaBezKomentarzy(viewer, id);
      pobierz(bajty, dopisek(nazwa, 'bez-komentarzy'));
      ustawStatus(teksty.zapisanoBez(pominieto));
    }
  } catch (err) {
    console.error(err);
    ustawStatus(teksty.bladZapisu);
  }
}

/** Zdejmuje komentarze, pobiera bajty i przywraca komentarze w otwartym dokumencie. */
export async function kopiaBezKomentarzy(
  v: Viewer,
  id: string,
): Promise<{ bajty: ArrayBuffer | Uint8Array; pominieto: number }> {
  const api = v.get('annotation');
  const doUsuniecia = api.list().filter((a) => KOMENTARZE.has(a.subtype));
  if (doUsuniecia.length === 0) return { bajty: await v.documents.download(id), pominieto: 0 };
  const kopia = await api.export();
  await Promise.all(doUsuniecia.map((a) => api.delete(a.ref)));
  try {
    return { bajty: await v.documents.download(id), pominieto: doUsuniecia.length };
  } finally {
    // przywróć stan sprzed zapisu: usuń resztę i wczytaj komplet z kopii
    await Promise.all(api.list().map((a) => api.delete(a.ref)));
    await api.import(kopia, { history: false });
  }
}

function pobierz(bajty: ArrayBuffer | Uint8Array, plik: string): void {
  const blob = new Blob([bajty as BlobPart], { type: 'application/pdf' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = plik;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

function dopisek(plik: string, slowo: string): string {
  return plik.replace(/(\.pdf)?$/i, `-${slowo}.pdf`);
}

function ustawStatus(t: string): void {
  status.textContent = t;
}
