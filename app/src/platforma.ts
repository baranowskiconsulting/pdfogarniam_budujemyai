/** Most platformy: to samo API dla okna Tauri (Windows/Mac/Android) i zwykłej przeglądarki (iPhone/PWA). */
import { open, save } from '@tauri-apps/plugin-dialog';
import { readFile, writeFile } from '@tauri-apps/plugin-fs';

export const wTauri = '__TAURI_INTERNALS__' in window;

export interface OtwartyPlik {
  nazwa: string;
  bajty: Uint8Array;
  sciezka?: string;
}

const FILTR_PDF = [{ name: 'PDF', extensions: ['pdf'] }];

/** Pokazuje okno wyboru pliku PDF. Zwraca null, gdy użytkownik zrezygnował. */
export async function wybierzPdf(poleWyboru: HTMLInputElement): Promise<OtwartyPlik | null> {
  if (wTauri) {
    const sciezka = await open({ multiple: false, directory: false, filters: FILTR_PDF });
    if (!sciezka || Array.isArray(sciezka)) return null;
    return { nazwa: nazwaZeSciezki(sciezka), bajty: await readFile(sciezka), sciezka };
  }
  return new Promise((gotowe) => {
    poleWyboru.value = '';
    poleWyboru.onchange = async () => {
      const plik = poleWyboru.files?.[0];
      gotowe(plik ? { nazwa: plik.name, bajty: new Uint8Array(await plik.arrayBuffer()) } : null);
    };
    poleWyboru.click();
  });
}

/** Zapisuje bajty: w oknie aplikacji przez okno „Zapisz jako”, w przeglądarce jako pobranie.
 *  Zwraca nazwę zapisanego pliku albo null, gdy użytkownik zrezygnował. */
export async function zapiszPdf(bajty: Uint8Array, proponowanaNazwa: string, katalog?: string): Promise<string | null> {
  if (wTauri) {
    const domyslna = katalog ? `${katalog}\\${proponowanaNazwa}` : proponowanaNazwa;
    const sciezka = await save({ defaultPath: domyslna, filters: FILTR_PDF });
    if (!sciezka) return null;
    await writeFile(sciezka, bajty);
    return nazwaZeSciezki(sciezka);
  }
  const blob = new Blob([bajty as BlobPart], { type: 'application/pdf' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = proponowanaNazwa;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  return proponowanaNazwa;
}

export function nazwaZeSciezki(sciezka: string): string {
  return sciezka.split(/[\\/]/).pop() ?? sciezka;
}

export function katalogZeSciezki(sciezka?: string): string | undefined {
  if (!sciezka) return undefined;
  const i = Math.max(sciezka.lastIndexOf('\\'), sciezka.lastIndexOf('/'));
  return i > 0 ? sciezka.slice(0, i) : undefined;
}
