/** Wszystkie teksty interfejsu w jednym miejscu (później: plik tłumaczeń). */
export const teksty = {
  otwarto: (plik: string) => `Otwarto: ${plik}. Dokument zostaje na Twoim urządzeniu.`,
  zapisano: (plik: string) => `Zapisano: ${plik}`,
  zapisanoBez: (plik: string, ile: number) =>
    `Zapisano ${plik} bez komentarzy (pominięto: ${ile}). Komentarze w otwartym dokumencie zostały.`,
  bladOtwarcia: (blad: unknown) => `Nie udało się otworzyć pliku. ${szczegol(blad)}`,
  bladZapisu: (blad: unknown) => `Nie udało się zapisać pliku. Spróbuj jeszcze raz. ${szczegol(blad)}`,
};

/** Krótki opis błędu do paska stanu (żeby przy zgłoszeniu było wiadomo, co poszło nie tak). */
function szczegol(blad: unknown): string {
  const t = blad instanceof Error ? blad.message : String(blad ?? '');
  return t ? `Szczegóły: ${t.slice(0, 200)}` : '';
}
