/**
 * Ustawienia AI (zapisane w pamięci aplikacji na tym urządzeniu).
 * Dwa tryby: „lokalnie” (model na tym urządzeniu: Gemma 4 E4B w aplikacji albo Ollama na komputerze,
 * Gemma 4 E4B na Androidzie)
 * albo „claude” (Claude Code na komputerze, z wyborem modelu).
 */
export type TrybAi = 'lokalnie' | 'claude';
export type SilnikLokalny = 'wbudowany' | 'ollama';

export interface Ustawienia {
  tryb: TrybAi;
  /** Model lokalny na komputerze: wbudowany w aplikację (Gemma 4 E4B, llama.cpp) albo z Ollamy. */
  silnikLokalny: SilnikLokalny;
  /** Nazwa modelu Ollamy na komputerze (na Androidzie zawsze Gemma 4 E4B). */
  modelLokalny: string;
  modelClaude: string;
  /** Czy użytkownik przeczytał informację RODO (pokazujemy ją przy pierwszym wyborze Claude). */
  rodoPrzeczytane: boolean;
  /** Mikrofon do dyktowania na komputerze (deviceId); pusty = domyślny systemu. */
  mikrofon?: string;
}

export const naAndroidzie = /Android/i.test(navigator.userAgent);

export const MODELE_CLAUDE = [
  { id: 'claude-opus-5-5', nazwa: 'Claude Opus 5.5 (najdokładniejszy)' },
  { id: 'claude-sonnet-5-5', nazwa: 'Claude Sonnet 5.5 (szybki i dokładny)' },
  { id: 'claude-haiku-5-5', nazwa: 'Claude Haiku 5.5 (najszybszy)' },
  { id: 'claude-fable-5-2', nazwa: 'Claude Fable 5.2' },
];

/** Na telefonie jeden model: Gemma 4 E4B (pomiar na S24: 95% poprawnych, 4,2 s). */
export const MODEL_TELEFONU = {
  id: 'e4b',
  nazwa: 'Gemma 4 E4B',
  plik: 'gemma-4-E4B-it.litertlm',
  rozmiar: 3_659_530_240,
  url: 'https://huggingface.co/litert-community/gemma-4-E4B-it-litert-lm/resolve/main/gemma-4-E4B-it.litertlm',
};

/** Model wbudowany w aplikację na komputerze (pobierany jednym przyciskiem, bez Ollamy).
 *  Pomiar 12.12 (100 poleceń, schemat v1, bez „myślenia”): 95%, ok. 1,4 s na karcie graficznej. */
export const MODEL_KOMPUTERA = {
  nazwa: 'Gemma 4 E4B',
  /** program llama.cpp (39 MB) + model (4,59 GB) */
  rozmiar: 39_010_051 + 4_590_807_392,
};

/** Domyślny model Ollamy na komputerze (jeśli jest zainstalowany). */
export const DOMYSLNY_MODEL_OLLAMY = 'gemma4:e4b-it-q4_K_M';

export const TEKST_RODO =
  'W trybie Claude treść dokumentu (zaznaczony fragment albo cały tekst przy czacie) jest wysyłana do ' +
  'Anthropic (Anthropic Ireland Ltd.) i może być przetwarzana poza EOG, m.in. w USA. Plany konsumenckie ' +
  'Claude (Free, Pro, Max) nie obejmują umowy powierzenia przetwarzania danych (art. 28 RODO, w Anthropic: ' +
  'Data Processing Addendum), a w zależności od ustawień konta rozmowy mogą służyć do trenowania modeli i być ' +
  'przechowywane do 5 lat. Jeśli wysyłasz dane osobowe swoich klientów bez planu Team, Enterprise albo API ' +
  'z umową DPA, możesz naruszyć RODO. Ta informacja nie jest poradą prawną.';

const KLUCZ = 'pdfogarniam.ustawienia.v1';
const DOMYSLNE: Ustawienia = {
  tryb: 'lokalnie',
  silnikLokalny: 'wbudowany',
  modelLokalny: DOMYSLNY_MODEL_OLLAMY,
  modelClaude: 'claude-opus-5-5',
  rodoPrzeczytane: false,
};

export function ustawienia(): Ustawienia {
  try {
    const zapisane = JSON.parse(localStorage.getItem(KLUCZ) ?? '{}') as Partial<Ustawienia>;
    // kto miał już ustawienia sprzed modelu wbudowanego (0.1.1), używał Ollamy: zostaje przy niej
    if (Object.keys(zapisane).length && !zapisane.silnikLokalny) zapisane.silnikLokalny = 'ollama';
    const u = { ...DOMYSLNE, ...zapisane };
    if (naAndroidzie) u.tryb = 'lokalnie'; // Claude działa tylko na komputerze
    return u;
  } catch {
    return { ...DOMYSLNE };
  }
}

/** Zdarzenie „zmiana” po każdym zapisie (czat i pasek zaznaczenia pokazują aktualny model). */
export const zmianyUstawien = new EventTarget();

export function zapiszUstawienia(zmiany: Partial<Ustawienia>): Ustawienia {
  const u = { ...ustawienia(), ...zmiany };
  localStorage.setItem(KLUCZ, JSON.stringify(u));
  zmianyUstawien.dispatchEvent(new Event('zmiana'));
  return u;
}

/** Krótki opis, kto odpowiada (do nagłówków czatu i paska zaznaczenia). */
export function opisModelu(u: Ustawienia = ustawienia()): string {
  if (u.tryb === 'claude') {
    const m = MODELE_CLAUDE.find((x) => x.id === u.modelClaude);
    return `${(m?.nazwa ?? u.modelClaude).replace(/ \(.*\)$/, '')} (dane idą do Anthropic)`;
  }
  if (naAndroidzie) return `${MODEL_TELEFONU.nazwa} na telefonie`;
  return u.silnikLokalny === 'wbudowany' ? `${MODEL_KOMPUTERA.nazwa} na tym komputerze` : `${u.modelLokalny} (Ollama) na tym komputerze`;
}
