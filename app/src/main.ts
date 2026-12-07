import '@embedpdf/viewer';
import './style.css';
import { teksty } from './teksty';
import { uruchomPanelAi } from './ai';
import { wybierzPdf, zapiszPdf, katalogZeSciezki, sluchajPlikowZSystemu, type OtwartyPlik } from './platforma';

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
    open(wejscie: { kind: 'bytes'; bytes: Uint8Array }): Promise<unknown>;
  };
}
type ElementPrzegladarki = HTMLElement & { config: Record<string, unknown>; src: unknown; viewer?: Viewer };

const el = document.getElementById('przegladarka') as ElementPrzegladarki;
const wybor = document.getElementById('wybierz-plik') as HTMLInputElement;
const btnOtworz = document.getElementById('otworz') as HTMLButtonElement;
const btnZapisz = document.getElementById('zapisz') as HTMLButtonElement;
const btnZapiszBez = document.getElementById('zapisz-bez') as HTMLButtonElement;
const nazwaPliku = document.getElementById('nazwa-pliku') as HTMLSpanElement;
const status = document.getElementById('status') as HTMLElement;

let nazwa = 'dokument.pdf';
let katalog: string | undefined; // folder otwartego pliku (okno aplikacji), domyślne miejsce zapisu
let viewer: Viewer | undefined;
let nazwaWybranego: string | null = null; // nazwa pliku z naszego okna wyboru (bajty nie niosą nazwy)

el.config = { locale: 'pl', theme: { accent: '#e8590c' } };

uruchomPanelAi(() => {
  // liczba stron otwartego dokumentu (dla modelu: „ostatnia strona”, strony spoza dokumentu)
  const id = viewer?.documents.getActiveId();
  const dok = id ? (viewer?.documents as unknown as { get(id: string): { document?: { pageCount?: number }; pageCount?: number } | null }).get(id) : null;
  return dok?.document?.pageCount ?? dok?.pageCount ?? 1;
});

el.addEventListener('epdf:ready', (e) => {
  viewer = (e as CustomEvent<{ viewer: Viewer }>).detail?.viewer ?? el.viewer;
  // pliki od systemu dopiero gdy przeglądarka PDF jest gotowa
  sluchajPlikowZSystemu((p) => otworzPlik(p)).catch((err) => {
    console.error(err);
    ustawStatus(teksty.bladOtwarcia(err));
  });
  // do testów w przeglądarce
  (window as unknown as { pdfogarniam: unknown }).pdfogarniam = { viewer, kopiaBezKomentarzy };
  viewer?.documents.onOpened(({ documentId }) => {
    // plik mógł przyjść z przycisku, przeciągnięcia albo menu przeglądarki: nazwa zawsze z dokumentu
    const dokumenty = viewer?.documents as unknown as {
      get(id: string): { name?: string } | null;
      rename(id: string, nazwa: string): unknown;
    };
    if (nazwaWybranego) {
      nazwa = nazwaWybranego;
      nazwaWybranego = null;
      dokumenty.rename(documentId, nazwa);
    } else {
      const dok = dokumenty.get(documentId);
      if (dok?.name) nazwa = dok.name;
      katalog = undefined; // plik przeciągnięty albo otwarty z menu przeglądarki: folder nieznany
    }
    nazwaPliku.textContent = nazwa;
    btnZapisz.disabled = false;
    btnZapiszBez.disabled = false;
    ustawStatus(teksty.otwarto(nazwa));
  });
});

async function otworzPlik(plik: OtwartyPlik): Promise<void> {
  nazwa = plik.nazwa;
  nazwaWybranego = plik.nazwa;
  katalog = katalogZeSciezki(plik.sciezka);
  nazwaPliku.textContent = plik.nazwa;
  if (viewer) await viewer.documents.open({ kind: 'bytes', bytes: plik.bajty });
  else el.src = plik.bajty;
}

btnOtworz.addEventListener('click', async () => {
  try {
    const plik = await wybierzPdf(wybor);
    if (plik) await otworzPlik(plik);
  } catch (err) {
    console.error(err);
    ustawStatus(teksty.bladOtwarcia(err));
  }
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
      const zapisany = await zapiszPdf(new Uint8Array(bajty), dopisek(nazwa, 'zmieniony'), katalog);
      if (zapisany) ustawStatus(teksty.zapisano(zapisany));
    } else {
      const { bajty, pominieto } = await kopiaBezKomentarzy(viewer, id);
      const zapisany = await zapiszPdf(new Uint8Array(bajty), dopisek(nazwa, 'bez-komentarzy'), katalog);
      if (zapisany) ustawStatus(teksty.zapisanoBez(zapisany, pominieto));
    }
  } catch (err) {
    console.error(err);
    ustawStatus(teksty.bladZapisu(err));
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

function dopisek(plik: string, slowo: string): string {
  return plik.replace(/(\.pdf)?$/i, `-${slowo}.pdf`);
}

function ustawStatus(t: string): void {
  status.textContent = t;
}
