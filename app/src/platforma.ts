/** Most platformy: to samo API dla okna Tauri (Windows/Mac/Android) i zwykłej przeglądarki (iPhone/PWA). */
import { open, save } from '@tauri-apps/plugin-dialog';
import { readFile, writeFile } from '@tauri-apps/plugin-fs';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';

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
    const bajty = await readFile(sciezka);
    if (sciezka.startsWith('content://')) {
      // Android: adres bez nazwy pliku i bez folderu; nazwę zna tylko system
      const nazwa = (await invoke<string | null>('nazwa_pliku', { uri: sciezka })) ?? 'dokument.pdf';
      return { nazwa, bajty };
    }
    return { nazwa: nazwaZeSciezki(sciezka), bajty, sciezka };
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
export function zapiszPdf(bajty: Uint8Array, proponowanaNazwa: string, katalog?: string): Promise<string | null> {
  return zapiszPlik(bajty, proponowanaNazwa, { name: 'PDF', extensions: ['pdf'] }, 'application/pdf', katalog);
}

export async function zapiszPlik(
  bajty: Uint8Array,
  proponowanaNazwa: string,
  filtr: { name: string; extensions: string[] },
  mime: string,
  katalog?: string,
): Promise<string | null> {
  if (wTauri) {
    const domyslna = katalog ? `${katalog}\\${proponowanaNazwa}` : proponowanaNazwa;
    const sciezka = await save({ defaultPath: domyslna, filters: [filtr] });
    if (!sciezka) return null;
    await writeFile(sciezka, bajty);
    if (sciezka.startsWith('content://')) {
      return (await invoke<string | null>('nazwa_pliku', { uri: sciezka })) ?? proponowanaNazwa;
    }
    return nazwaZeSciezki(sciezka);
  }
  const blob = new Blob([bajty as BlobPart], { type: mime });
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

interface PlikZSystemu { nazwa: string; sciezka: string | null }

/** Pliki przekazane przez system (dwuklik, „Otwórz za pomocą”, „Udostępnij”).
 *  Wywołuje `otworz` dla każdego pliku: teraz (zimny start) i przy każdym kolejnym. */
export async function sluchajPlikowZSystemu(otworz: (p: OtwartyPlik) => Promise<void>): Promise<void> {
  if (!wTauri) return;
  let trwa = false;
  const wczytajWszystkie = async () => {
    if (trwa) return;
    trwa = true;
    try {
      for (;;) {
        const lista = await invoke<PlikZSystemu[]>('oczekujace_pliki');
        if (lista.length === 0) break;
        const bufor = await invoke<ArrayBuffer>('wczytaj_oczekujacy');
        await otworz({ nazwa: lista[0].nazwa, bajty: new Uint8Array(bufor), sciezka: lista[0].sciezka ?? undefined });
      }
    } finally {
      trwa = false;
    }
  };
  await listen('pliki-z-systemu', () => void wczytajWszystkie());
  await wczytajWszystkie();
}
