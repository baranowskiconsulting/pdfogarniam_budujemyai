/**
 * Dyktowanie do pola tekstowego.
 * Android: systemowe rozpoznawanie mowy NA TELEFONIE (polski offline, nic nie wychodzi do internetu).
 * Komputer: na razie dyktowanie Windows (Win+H) — lokalny Whisper w kolejnym etapie.
 */
import { invoke } from '@tauri-apps/api/core';
import { wTauri } from './platforma';
import { naAndroidzie } from './ustawienia';

export const dyktowanieNaUrzadzeniu = wTauri && naAndroidzie;

export function podpowiedzDyktowania(): string {
  return dyktowanieNaUrzadzeniu
    ? 'Mów po polsku. Rozpoznawanie działa na telefonie, bez internetu.'
    : 'Na komputerze kliknij w pole i naciśnij Win+H (dyktowanie Windows; Microsoft może przetwarzać nagranie u siebie).';
}

/** Słucha i dopisuje rozpoznany tekst do pola. Zwraca rozpoznany tekst. */
export async function dyktuj(pole: HTMLTextAreaElement | HTMLInputElement, status?: (t: string) => void): Promise<string> {
  if (!dyktowanieNaUrzadzeniu) {
    pole.focus();
    status?.(podpowiedzDyktowania());
    return '';
  }
  status?.('Słucham… mów teraz.');
  const r = await invoke<{ tekst: string }>('natywne', { wtyczka: 'mowa', polecenie: 'sluchaj', argumenty: {} });
  const t = (r.tekst ?? '').trim();
  if (t) pole.value = pole.value.trim() ? `${pole.value.trim()} ${t}` : t;
  status?.(t ? 'Rozpoznano. Sprawdź tekst.' : 'Nic nie rozpoznano. Spróbuj jeszcze raz.');
  return t;
}
