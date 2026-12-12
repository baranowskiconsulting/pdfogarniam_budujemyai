/**
 * Jedno wejście do AI dla całej aplikacji. Wybiera model według ustawień:
 * - lokalnie na komputerze: Gemma 4 E4B wbudowana w aplikację (llama.cpp) albo Ollama (tylko 127.0.0.1, przez Rust),
 * - lokalnie na Androidzie: Gemma 4 E4B (LiteRT-LM, wtyczka w Kotlinie),
 * - Claude: Claude Code na komputerze (przez Rust, bez narzędzi).
 */
import { invoke } from '@tauri-apps/api/core';
import { wTauri } from './platforma';
import { MODEL_TELEFONU, naAndroidzie, ustawienia } from './ustawienia';

export interface OdpowiedzAi { tekst: string; sekundy: number }

export interface Zapytanie {
  system: string;
  wiadomosc: string;
  /** Schemat JSON odpowiedzi (wymusza poprawny JSON). Bez schematu: zwykły tekst. */
  schemat?: object;
  /** Niska temperatura = odpowiedzi trzymają się dokumentu. Model na telefonie zawsze liczy deterministycznie. */
  temperatura?: number;
}

/** Ile znaków tekstu dokumentu zmieści się w pamięci modelu (z zapasem na polecenie i odpowiedź). */
export function budzetZnakow(): number {
  const u = ustawienia();
  if (u.tryb === 'claude') return 400_000;
  return naAndroidzie ? 12_000 : 36_000; // telefon: model z kontekstem 8192 tokenów
}

interface StanModelu { jest: boolean; zaladowany: boolean; pobiera: boolean }

const natywne = <T>(wtyczka: string, polecenie: string, argumenty: Record<string, unknown> = {}) =>
  invoke<T>('natywne', { wtyczka, polecenie, argumenty });

export async function zapytajAi(z: Zapytanie): Promise<OdpowiedzAi> {
  const u = ustawienia();
  const schemat = z.schemat ? JSON.stringify(z.schemat) : null;
  const temperatura = z.temperatura ?? 0.1;

  if (!wTauri) return zapytajOllameZPrzegladarki(u.modelLokalny, z, temperatura); // przeglądarka: tylko Ollama

  if (u.tryb === 'claude') {
    if (naAndroidzie) throw new Error('Claude działa tylko w aplikacji na komputer. Na telefonie użyj modelu lokalnego.');
    return invoke<OdpowiedzAi>('ai_claude', { model: u.modelClaude, system: z.system, wiadomosc: z.wiadomosc, schemat });
  }

  if (naAndroidzie) {
    const s = await natywne<StanModelu>('model', 'stan', { plik: MODEL_TELEFONU.plik });
    if (s.pobiera) throw new Error('Model jeszcze się pobiera. Poczekaj do końca pobierania (Ustawienia AI).');
    if (!s.jest) throw new Error('Najpierw pobierz model Gemma 4 E4B: przycisk AI na górze → „Pobierz model”.');
    if (!s.zaladowany) await natywne('model', 'zaladuj', { plik: MODEL_TELEFONU.plik, maxTokenow: 8192 });
    const r = await natywne<{ tekst: string; sekundy: number }>('model', 'zapytaj', {
      system: z.system, wiadomosc: z.wiadomosc, schemat,
    });
    return { tekst: r.tekst, sekundy: r.sekundy };
  }

  return invoke<OdpowiedzAi>('ai_lokalne', {
    silnik: u.silnikLokalny, model: u.modelLokalny, system: z.system, wiadomosc: z.wiadomosc, schemat, temperatura, kontekst: 16384,
  });
}

export interface StanWbudowanego {
  gotowy: boolean; pobiera: boolean; pobrano: number; calosc: number; blad: string | null;
  doPobrania: number; wolneMiejsce: number | null; dziala: boolean; karta: boolean | null;
}
/** Model wbudowany na komputerze: pobrany? pobiera się? działa na karcie czy procesorze? */
export function stanWbudowanego(): Promise<StanWbudowanego> {
  return invoke<StanWbudowanego>('ai_wbudowany_stan');
}

/** Lista modeli Ollamy na komputerze (bez modeli chmurowych). */
export async function modeleOllamy(): Promise<string[]> {
  if (!wTauri) {
    const r = await fetch('http://127.0.0.1:11434/api/tags');
    const j = (await r.json()) as { models: { name: string }[] };
    return j.models.map((m) => m.name).filter((n) => !/[:-]cloud$/.test(n));
  }
  return invoke<string[]>('ai_lokalne_modele');
}

export interface StanClaude { jest: boolean; sciezka: string | null; wersja: string | null; blad: string | null }
export async function stanClaude(): Promise<StanClaude> {
  if (!wTauri || naAndroidzie) return { jest: false, sciezka: null, wersja: null, blad: 'Tylko w aplikacji na komputer.' };
  return invoke<StanClaude>('ai_claude_stan');
}

/** Tylko do prób w przeglądarce (npm run dev): Ollama bezpośrednio z localhost. */
async function zapytajOllameZPrzegladarki(model: string, z: Zapytanie, temperatura: number): Promise<OdpowiedzAi> {
  if (/[:-]cloud$/.test(model)) throw new Error('Modele chmurowe Ollamy są zablokowane (dane wyszłyby z komputera).');
  const t0 = performance.now();
  const r = await fetch('http://127.0.0.1:11434/api/chat', {
    method: 'POST',
    body: JSON.stringify({
      model, stream: false, think: false, keep_alive: '10m',
      options: { temperature: temperatura, num_ctx: 16384 },
      format: z.schemat,
      messages: [{ role: 'system', content: z.system }, { role: 'user', content: z.wiadomosc }],
    }),
  });
  if (!r.ok) throw new Error(`Ollama: ${r.status} ${await r.text()}`);
  const j = (await r.json()) as { message: { content: string } };
  return { tekst: j.message.content, sekundy: (performance.now() - t0) / 1000 };
}

/** Wyciąga pierwszy obiekt JSON z odpowiedzi (Claude czasem dodaje tekst wokół). */
export function czytajJson<T>(tekst: string): T {
  try { return JSON.parse(tekst) as T; } catch { /* szukamy dalej */ }
  const a = tekst.indexOf('{');
  const b = tekst.lastIndexOf('}');
  if (a >= 0 && b > a) return JSON.parse(tekst.slice(a, b + 1)) as T;
  throw new Error('Model nie zwrócił poprawnej odpowiedzi. Spróbuj jeszcze raz.');
}
