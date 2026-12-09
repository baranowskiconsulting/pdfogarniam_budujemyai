/**
 * Dyktowanie do pola tekstowego — zawsze na urządzeniu:
 * - Android: systemowe rozpoznawanie mowy NA TELEFONIE (polski offline),
 * - komputer: Whisper (whisper.cpp, model „small”) pobrany raz do aplikacji; nagranie nie wychodzi z komputera.
 * Jeśli Whisper nie jest jeszcze pobrany, podpowiadamy dyktowanie Windows (Win+H) z uczciwą informacją.
 */
import { invoke } from '@tauri-apps/api/core';
import { nagrywaj, type Nagranie } from './nagrywanie';
import { wTauri } from './platforma';
import { naAndroidzie, ustawienia } from './ustawienia';

export const dyktowanieNaUrzadzeniu = wTauri && naAndroidzie;
const naKomputerze = wTauri && !naAndroidzie;

export interface StanMowyKomputera { gotowe: boolean; pobiera: boolean; pobrano: number; calosc: number; blad: string | null }

export async function stanMowyKomputera(): Promise<StanMowyKomputera | null> {
  if (!naKomputerze) return null;
  try { return await invoke<StanMowyKomputera>('mowa_komputer_stan'); } catch { return null; }
}

export function pobierzMoweKomputera(): Promise<void> {
  return invoke('mowa_komputer_pobierz');
}

export function podpowiedzDyktowania(): string {
  if (dyktowanieNaUrzadzeniu) return 'Mów po polsku. Rozpoznawanie działa na telefonie, bez internetu.';
  if (naKomputerze) return 'Kliknij 🎤, mów, kliknij ponownie, aby zakończyć. Rozpoznawanie działa na komputerze (Whisper).';
  return 'Dyktowanie działa w aplikacji (w przeglądarce kliknij w pole i naciśnij Win+H).';
}

let trwa: { nagranie: Nagranie; przycisk?: HTMLButtonElement; etykieta?: string } | null = null;

/**
 * Słucha i dopisuje rozpoznany tekst do pola. Na komputerze pierwsze kliknięcie zaczyna nagrywanie,
 * drugie kończy i rozpoznaje. Zwraca rozpoznany tekst (pusty, gdy dopiero zaczęło nagrywać).
 */
export async function dyktuj(
  pole: HTMLTextAreaElement | HTMLInputElement,
  status?: (t: string) => void,
  przycisk?: HTMLButtonElement,
): Promise<string> {
  if (dyktowanieNaUrzadzeniu) {
    status?.('Słucham… mów teraz.');
    const r = await invoke<{ tekst: string }>('natywne', { wtyczka: 'mowa', polecenie: 'sluchaj', argumenty: {} });
    return dopisz(pole, r.tekst, status);
  }
  if (!naKomputerze) {
    pole.focus();
    status?.(podpowiedzDyktowania());
    return '';
  }
  // komputer: drugie kliknięcie TEGO SAMEGO przycisku kończy nagranie; inny przycisk przerywa stare
  if (trwa && trwa.przycisk !== przycisk) przerwijDyktowanie();
  if (trwa) {
    const { nagranie, przycisk: p, etykieta } = trwa;
    trwa = null;
    if (p && etykieta !== undefined) p.textContent = etykieta;
    status?.('Rozpoznaję mowę na komputerze…');
    const { wav, maks } = await nagranie.zatrzymaj();
    if (wav.length < 16_000) { status?.('Nagranie za krótkie. Spróbuj jeszcze raz.'); return ''; }
    if (maks < 0.004) {
      // np. wirtualny mikrofon (NVIDIA Broadcast) bez włączonego programu oddaje ciszę
      status?.(`Mikrofon „${nagranie.mikrofon}” nic nie usłyszał. Wybierz inny mikrofon w ⚙ AI → „Mikrofon” i spróbuj jeszcze raz.`);
      return '';
    }
    // bajty jako surowa treść zapytania (bez zamiany na tablicę liczb)
    const tekst = await invoke<string>('mowa_komputer_rozpoznaj', wav);
    return dopisz(pole, tekst, status);
  }
  if (startuje) {
    // drugie kliknięcie w trakcie pytania o mikrofon: nie otwieraj drugiego, ale powiedz, na co czekamy
    status?.('Czekam na dostęp do mikrofonu. Jeśli widzisz pytanie o zgodę (może być pod innymi oknami), kliknij „Zezwól”.');
    return '';
  }
  startuje = true;
  try {
    return await zacznij(pole, status, przycisk);
  } finally {
    startuje = false;
  }
}

let startuje = false;

async function zacznij(
  pole: HTMLTextAreaElement | HTMLInputElement,
  status?: (t: string) => void,
  przycisk?: HTMLButtonElement,
): Promise<string> {
  const stan = await stanMowyKomputera();
  if (!stan?.gotowe) {
    pole.focus();
    status?.(stan?.pobiera
      ? 'Rozpoznawanie mowy jeszcze się pobiera (⚙ AI). Do tego czasu: kliknij w pole i naciśnij Win+H (dyktowanie Windows — Microsoft może przetwarzać nagranie u siebie).'
      : 'Pobierz raz rozpoznawanie mowy: ⚙ AI → „Pobierz rozpoznawanie mowy”. Do tego czasu: Win+H (dyktowanie Windows — Microsoft może przetwarzać nagranie u siebie).');
    return '';
  }
  try {
    status?.('Włączam mikrofon… Jeśli pojawi się pytanie o zgodę, kliknij „Zezwól”.');
    trwa = {
      nagranie: await nagrywaj({
        urzadzenie: ustawienia().mikrofon,
        // limit długości (rozpoznawanie ma 2 minuty na całość)
        poLimicie: () => status?.('Minęło 90 sekund — kliknij „Zakończ”. Dalsza część nie jest już nagrywana.'),
        poziom: (p) => {
          const kreski = Math.min(10, Math.round(Math.sqrt(p) * 14));
          status?.(`Nagrywam (${trwa?.nagranie.mikrofon ?? 'mikrofon'})… ${'▮'.repeat(kreski)}${'▯'.repeat(10 - kreski)}  Kliknij „Zakończ”, gdy skończysz.`);
        },
      }),
      przycisk, etykieta: przycisk?.textContent ?? undefined,
    };
  } catch (e) {
    throw new Error(`Brak dostępu do mikrofonu. ${e instanceof Error ? e.message : String(e)}`);
  }
  if (przycisk) przycisk.textContent = '⏹ Zakończ';
  status?.('Nagrywam… mów po polsku, potem kliknij „Zakończ”.');
  return '';
}

/** Zamknięcie okna w trakcie nagrywania: wyłącz mikrofon i niczego nie rozpoznawaj. */
export function przerwijDyktowanie(): void {
  if (!trwa) return;
  trwa.nagranie.anuluj();
  if (trwa.przycisk && trwa.etykieta !== undefined) trwa.przycisk.textContent = trwa.etykieta;
  trwa = null;
}

function dopisz(pole: HTMLTextAreaElement | HTMLInputElement, tekst: string, status?: (t: string) => void): string {
  const t = (tekst ?? '').trim();
  if (t) pole.value = pole.value.trim() ? `${pole.value.trim()} ${t}` : t;
  status?.(t ? 'Rozpoznano. Sprawdź tekst.' : 'Nic nie rozpoznano. Spróbuj jeszcze raz.');
  return t;
}
