import '@embedpdf/viewer';
import './style.css';
import { teksty } from './teksty';
import { uruchomPanelAi } from './ai';
import { uruchomCzat } from './czat';
import { podlaczDokument, ustawPrzegladarke, type Przegladarka } from './dokument';
import { wykonaj } from './polecenia';
import { dodajTekstWDowolnymMiejscu, oknoAi, podlaczZaznaczenie, przechwyc, uruchomEdycje, zamienFragment } from './edycja';
import { zapytajAi } from './silnik-ai';
import { oknoDruku } from './drukowanie';
import { oknoSzkicow, zapiszSzkic } from './szkice';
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
const btnSzkic = document.getElementById('zapisz-szkic') as HTMLButtonElement;
const btnSzkice = document.getElementById('szkice') as HTMLButtonElement;
const btnDodajTekst = document.getElementById('dodaj-tekst') as HTMLButtonElement;
const nazwaPliku = document.getElementById('nazwa-pliku') as HTMLSpanElement;
const status = document.getElementById('status') as HTMLElement;

let nazwa = 'dokument.pdf';
let katalog: string | undefined; // folder otwartego pliku (okno aplikacji), domyślne miejsce zapisu
let viewer: Viewer | undefined;
let nazwaWybranego: string | null = null; // nazwa pliku z naszego okna wyboru (bajty nie niosą nazwy)
let szkicId: number | undefined; // otwarty dokument pochodzi ze szkicu: „Zapisz szkic” nadpisuje ten sam
/** Nazwa, folder i szkic każdego otwartego dokumentu (przeglądarka ma karty: zapis dotyczy aktywnej). */
const plikiDokumentow = new Map<string, { nazwa: string; katalog?: string; szkicId?: number }>();

/** Czcionki z polskimi znakami (licencja SIL OFL), o tych samych szerokościach liter co oryginały:
 *  Liberation = Arial, Times New Roman i Courier, Carlito = Calibri (domyślna w Wordzie).
 *  Standardowe czcionki PDF (Helvetica, Times, Courier) nie mają ą, ę, ż — tekst wychodził w kwadratach. */
const czcionka = (plik: string) => new URL(`/czcionki/${plik}`, location.href).href;
el.config = {
  locale: 'pl',
  theme: { accent: '#e8590c' },
  fonts: [
    { key: 'liberation-sans', url: czcionka('LiberationSans-Regular.ttf'), label: 'Arial (Liberation Sans)' },
    { key: 'liberation-sans-bold', url: czcionka('LiberationSans-Bold.ttf'), weight: 700, label: 'Arial pogrubiony (Liberation Sans)' },
    { key: 'liberation-sans-italic', url: czcionka('LiberationSans-Italic.ttf'), italic: true, label: 'Arial pochylony (Liberation Sans)' },
    { key: 'liberation-sans-bold-italic', url: czcionka('LiberationSans-BoldItalic.ttf'), weight: 700, italic: true, label: 'Arial pogrubiony pochylony (Liberation Sans)' },
    { key: 'liberation-serif', url: czcionka('LiberationSerif-Regular.ttf'), label: 'Times New Roman (Liberation Serif)' },
    { key: 'liberation-serif-bold', url: czcionka('LiberationSerif-Bold.ttf'), weight: 700, label: 'Times pogrubiony (Liberation Serif)' },
    { key: 'liberation-serif-italic', url: czcionka('LiberationSerif-Italic.ttf'), italic: true, label: 'Times pochylony (Liberation Serif)' },
    { key: 'liberation-serif-bold-italic', url: czcionka('LiberationSerif-BoldItalic.ttf'), weight: 700, italic: true, label: 'Times pogrubiony pochylony (Liberation Serif)' },
    { key: 'liberation-mono', url: czcionka('LiberationMono-Regular.ttf'), label: 'Courier (Liberation Mono)' },
    { key: 'liberation-mono-bold', url: czcionka('LiberationMono-Bold.ttf'), weight: 700, label: 'Courier pogrubiony (Liberation Mono)' },
    { key: 'carlito', url: czcionka('Carlito-Regular.ttf'), label: 'Calibri (Carlito)' },
    { key: 'carlito-bold', url: czcionka('Carlito-Bold.ttf'), weight: 700, label: 'Calibri pogrubiony (Carlito)' },
    { key: 'carlito-italic', url: czcionka('Carlito-Italic.ttf'), italic: true, label: 'Calibri pochylony (Carlito)' },
    { key: 'carlito-bold-italic', url: czcionka('Carlito-BoldItalic.ttf'), weight: 700, italic: true, label: 'Calibri pogrubiony pochylony (Carlito)' },
  ],
  // brakujące litery (np. „ż” w okrojonej czcionce z dokumentu) silnik weźmie z Liberation Sans
  engine: { fallbackFonts: [{ key: 'liberation-sans-zapas', url: czcionka('LiberationSans-Regular.ttf') }] },
  // własne drukowanie (drukowanie.ts): wbudowane idzie przez window.print(), którego Android nie ma
  commands: [{
    id: 'pdfogarniam:drukuj',
    label: 'Drukuj',
    icon: 'print',
    shortcut: 'Mod+P',
    enabled: (k: { documentId: string | null }) => k.documentId != null,
    run: () => oknoDruku(nazwa, ustawStatus),
  }],
  // ikona drukarki zaraz za ikoną miniatur (na komputerze i telefonie), a „Drukuj” w menu dokumentu też nasze
  layout: (uklad: UkladPaska) => uklad
    .replace('document:print', 'pdfogarniam:drukuj')
    .add({ command: 'pdfogarniam:drukuj', importance: 5 }, { to: 'main', group: 'view', after: 'panel:thumbnails' }),
};

/** To, czego używamy z układu pasków przeglądarki PDF (`Layout` z @embedpdf/core-ui). */
interface UkladPaska {
  replace(id: string, item: string): UkladPaska;
  add(item: { command: string; importance?: number }, gdzie: { to: string; group?: string; after?: string }): UkladPaska;
}

uruchomPanelAi({
  zapisz: (bez) => zapisz(bez),
  zapiszStrony: async (bajty, strony) => {
    const z = await zapiszPdf(bajty, dopisek(nazwa, `strony-${strony.join('-')}`), katalog);
    if (z) ustawStatus(teksty.zapisano(z));
  },
  wybierzPdfDoScalenia: async () => (await wybierzPdf(wybor))?.bajty ?? null,
}, ustawStatus);
uruchomCzat();

el.addEventListener('epdf:ready', (e) => {
  viewer = (e as CustomEvent<{ viewer: Viewer }>).detail?.viewer ?? el.viewer;
  if (!viewer) return;
  const przegl = viewer as unknown as Przegladarka;
  ustawPrzegladarke(przegl);
  uruchomEdycje(ustawStatus);
  // pliki od systemu dopiero gdy przeglądarka PDF jest gotowa
  sluchajPlikowZSystemu((p) => otworzPlik(p)).catch((err) => {
    console.error(err);
    ustawStatus(teksty.bladOtwarcia(err));
  });
  // do testów w przeglądarce
  (window as unknown as { pdfogarniam: unknown }).pdfogarniam = { viewer, kopiaBezKomentarzy, przechwyc, zamienFragment, wykonaj, oknoAi, zapytajAi };
  viewer?.documents.onOpened(({ documentId }) => {
    // zdarzenia zaznaczenia i zmian (w tym włączenie zaczerniania) dla tego dokumentu
    queueMicrotask(() => {
      try { podlaczDokument(documentId, podlaczZaznaczenie); } catch (err) { console.error(err); }
    });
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
    btnSzkic.disabled = false;
    btnDodajTekst.disabled = false;
    szkicId = szkicIdOtwierany;
    szkicIdOtwierany = undefined;
    plikiDokumentow.set(documentId, { nazwa, katalog, szkicId });
    ustawStatus(szkicId !== undefined ? `Otwarto szkic: ${nazwa}. Zapisz szkic nadpisze ten szkic.` : teksty.otwarto(nazwa));
  });
  // przełączenie karty dokumentu: nazwa, folder i szkic aktywnego dokumentu
  (viewer?.documents as unknown as { onActiveChanged?(fn: () => void): unknown }).onActiveChanged?.(() => {
    const id = viewer?.documents.getActiveId();
    const p = id ? plikiDokumentow.get(id) : undefined;
    if (!p) return;
    ({ nazwa, katalog, szkicId } = p);
    nazwaPliku.textContent = nazwa;
  });
});

let szkicIdOtwierany: number | undefined;

async function otworzPlik(plik: OtwartyPlik, zeSzkicu?: number): Promise<void> {
  szkicIdOtwierany = zeSzkicu;
  nazwa = plik.nazwa;
  nazwaWybranego = plik.nazwa;
  katalog = katalogZeSciezki(plik.sciezka);
  nazwaPliku.textContent = plik.nazwa;
  try {
    if (viewer) await viewer.documents.open({ kind: 'bytes', bytes: plik.bajty });
    else el.src = plik.bajty;
  } catch (err) {
    szkicIdOtwierany = undefined; // inaczej następny plik dostałby numer tego szkicu
    nazwaWybranego = null;
    throw err;
  }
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
btnDodajTekst.addEventListener('click', () => dodajTekstWDowolnymMiejscu());
btnSzkice.addEventListener('click', () => void oknoSzkicow(async (s) => {
  try {
    await otworzPlik({ nazwa: s.nazwa, bajty: new Uint8Array(s.bajty) } as OtwartyPlik, s.id);
  } catch (err) {
    console.error(err);
    ustawStatus(teksty.bladOtwarcia(err));
  }
}));
btnSzkic.addEventListener('click', async () => {
  const id = viewer?.documents.getActiveId();
  if (!viewer || !id) return;
  try {
    const bajty = new Uint8Array(await viewer.documents.download(id));
    const p = plikiDokumentow.get(id) ?? { nazwa };
    p.szkicId = await zapiszSzkic(p.nazwa, bajty, p.szkicId);
    plikiDokumentow.set(id, p);
    szkicId = p.szkicId;
    ustawStatus(`Szkic zapisany w aplikacji (${nazwa}). Otworzysz go przyciskiem „Szkice”.`);
  } catch (err) {
    console.error(err);
    ustawStatus(`Nie udało się zapisać szkicu. ${teksty.bladZapisu(err)}`);
  }
});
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
