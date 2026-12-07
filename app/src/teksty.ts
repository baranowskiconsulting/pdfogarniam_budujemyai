/** Wszystkie teksty interfejsu w jednym miejscu (później: plik tłumaczeń). */
export const teksty = {
  otwarto: (plik: string) => `Otwarto: ${plik}. Dokument zostaje na Twoim urządzeniu.`,
  zapisano: (plik: string) => `Zapisano: ${plik}`,
  zapisanoBez: (plik: string, ile: number) =>
    `Zapisano ${plik} bez komentarzy (pominięto: ${ile}). Komentarze w otwartym dokumencie zostały.`,
  bladOtwarcia: 'Nie udało się otworzyć pliku.',
  bladZapisu: 'Nie udało się zapisać pliku. Spróbuj jeszcze raz.',
};
