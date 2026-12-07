/**
 * Próba lokalnego AI na telefonie (etap 0): pobranie modelu Gemma 4, polecenie → lista operacji (JSON),
 * pomiar na zestawie 100 poleceń. Operacji jeszcze NIE wykonujemy na dokumencie (etap 4/6).
 */
import { invoke } from '@tauri-apps/api/core';
import schemat from '../../schemat/operacje.v1.json';
import promptSystemowy from '../../schemat/prompt-systemowy.v0.txt?raw';
import zestawJsonl from '../../testy/polecenia/zestaw-v0.jsonl?raw';
import { zapiszPlik } from './platforma';

interface Model { id: string; nazwa: string; plik: string; url: string; rozmiar: number }

const MODELE: Model[] = [
  {
    id: 'e2b', nazwa: 'Gemma 4 E2B', plik: 'gemma-4-E2B-it.litertlm', rozmiar: 2_588_147_712,
    url: 'https://huggingface.co/litert-community/gemma-4-E2B-it-litert-lm/resolve/main/gemma-4-E2B-it.litertlm',
  },
  {
    id: 'e4b', nazwa: 'Gemma 4 E4B', plik: 'gemma-4-E4B-it.litertlm', rozmiar: 3_659_530_240,
    url: 'https://huggingface.co/litert-community/gemma-4-E4B-it-litert-lm/resolve/main/gemma-4-E4B-it.litertlm',
  },
];

/** Schemat do wymuszenia odpowiedzi (bez pól pomocniczych x-…, jak w testy/pomiar.py). */
const SCHEMAT_ODPOWIEDZI = JSON.stringify(
  Object.fromEntries(
    Object.entries(schemat as Record<string, unknown>).filter(
      ([k]) => !k.startsWith('x-') && !k.startsWith('$') && k !== 'title' && k !== 'description',
    ),
  ),
);

interface Stan {
  jest: boolean; rozmiar: number; pobiera: boolean; pobrano: number; calosc: number;
  blad: string | null; zaladowany: boolean; backend: string | null; wolneMiejsce: number;
}
interface Odpowiedz { tekst: string; sekundy: number; backend: string }
interface Polecenie { id: string; kat: string; n: number; polecenie: string; dokument?: string }

const model = <T>(polecenie: string, argumenty: Record<string, unknown>) =>
  invoke<T>('natywne', { wtyczka: 'model', polecenie, argumenty });
const mowa = <T>(polecenie: string, argumenty: Record<string, unknown> = {}) =>
  invoke<T>('natywne', { wtyczka: 'mowa', polecenie, argumenty });

interface StanMowy {
  naUrzadzeniu: boolean; mikrofon: boolean; sdk: number;
  polskiZainstalowany?: boolean; polskiDoPobrania?: boolean; zainstalowane?: string[]; bladSprawdzenia?: number;
}

/** Ta sama postać wiadomości co `wiadomosc_uzytkownika` w testy/pomiar.py. */
export function wiadomoscUzytkownika(p: { n: number; polecenie: string; dokument?: string }): string {
  const czesci = [`Liczba stron dokumentu: ${p.n}`];
  if (p.dokument) czesci.push(`<dokument>\n${p.dokument}\n</dokument>`);
  czesci.push(`Polecenie użytkownika: ${p.polecenie}`);
  return czesci.join('\n');
}

export async function zapytajModel(p: { n: number; polecenie: string; dokument?: string }): Promise<Odpowiedz> {
  return model<Odpowiedz>('zapytaj', {
    system: promptSystemowy, wiadomosc: wiadomoscUzytkownika(p), schemat: SCHEMAT_ODPOWIEDZI,
  });
}

const GB = (b: number) => (b / 1e9).toLocaleString('pl-PL', { maximumFractionDigits: 2 });

export function uruchomPanelAi(liczbaStron: () => number): void {
  const przycisk = document.getElementById('ai-przelacz') as HTMLButtonElement;
  const panel = document.getElementById('ai') as HTMLElement;
  panel.innerHTML = `
    <div class="ai-naglowek">
      <strong>Lokalne AI (próba)</strong>
      <button type="button" class="przycisk maly" data-a="zamknij" aria-label="Zamknij">✕</button>
    </div>
    <p class="ai-info">Model działa w całości na telefonie. Internet jest potrzebny tylko raz, do pobrania modelu.
      Polecenia i dokumenty nie opuszczają urządzenia.</p>
    <p class="ai-info"><strong>Wersja próbna:</strong> AI pokazuje listę zmian, ale jeszcze ich nie wprowadza do pliku.</p>
    <label class="ai-wiersz">Model
      <select data-a="model">${MODELE.map((m) => `<option value="${m.id}">${m.nazwa} (${GB(m.rozmiar)} GB)</option>`).join('')}</select>
    </label>
    <div class="ai-stan" data-a="stan">…</div>
    <div class="ai-wiersz">
      <button type="button" class="przycisk" data-a="pobierz">Pobierz model</button>
      <button type="button" class="przycisk" data-a="anuluj">Przerwij</button>
      <button type="button" class="przycisk" data-a="zaladuj">Uruchom</button>
      <button type="button" class="przycisk" data-a="usun">Usuń model</button>
    </div>
    <div class="ai-wiersz">
      <span class="ai-stan" data-a="stan-mowy">Mowa: …</span>
      <button type="button" class="przycisk" data-a="pobierz-jezyk" hidden>Pobierz polski (offline)</button>
    </div>
    <textarea data-a="polecenie" rows="4" placeholder="Np. usuń stronę 2 i zaczernij wszystkie numery PESEL"></textarea>
    <div class="ai-wiersz">
      <button type="button" class="przycisk" data-a="dyktuj">Dyktuj</button>
      <button type="button" class="przycisk" data-a="wyslij">Wyślij polecenie</button>
      <button type="button" class="przycisk" data-a="pomiar">Pomiar (100 poleceń)</button>
      <button type="button" class="przycisk" data-a="zapisz-pomiar" disabled>Zapisz wyniki</button>
    </div>
    <pre class="ai-wynik" data-a="wynik"></pre>`;

  const el = <T extends HTMLElement>(a: string) => panel.querySelector(`[data-a="${a}"]`) as T;
  const wybor = el<HTMLSelectElement>('model');
  const stanEl = el<HTMLElement>('stan');
  const wynik = el<HTMLElement>('wynik');
  const wybrany = () => MODELE.find((m) => m.id === wybor.value) ?? MODELE[0];
  let wynikiPomiaru: string[] = [];
  let odswiezanie: number | undefined;

  const pokaz = (t: string) => { wynik.textContent = t; };
  const blad = (e: unknown) => pokaz(`Błąd: ${e instanceof Error ? e.message : String(e)}`);

  async function odswiez(): Promise<Stan | null> {
    try {
      const m = wybrany();
      const s = await model<Stan>('stan', { plik: m.plik });
      let t: string;
      if (s.pobiera) t = `Pobieranie: ${GB(s.pobrano)} z ${GB(s.calosc || m.rozmiar)} GB (${Math.floor((100 * s.pobrano) / (s.calosc || m.rozmiar))}%)`;
      else if (s.zaladowany) t = `Gotowy (${s.backend === 'gpu' ? 'karta graficzna' : 'procesor'})`;
      else if (s.jest) t = 'Pobrany, nie uruchomiony';
      else t = `Nie pobrany. Wolne miejsce: ${GB(s.wolneMiejsce)} GB`;
      if (s.blad) t += ` — błąd pobierania: ${s.blad}`;
      stanEl.textContent = t;
      if (!s.pobiera && odswiezanie) { clearInterval(odswiezanie); odswiezanie = undefined; }
      return s;
    } catch (e) {
      stanEl.textContent = `Niedostępne: ${e instanceof Error ? e.message : String(e)}`;
      return null;
    }
  }

  async function odswiezMowe(): Promise<void> {
    const el2 = el<HTMLElement>('stan-mowy');
    const btn = el<HTMLButtonElement>('pobierz-jezyk');
    try {
      const s = await mowa<StanMowy>('stan');
      btn.hidden = !s.polskiDoPobrania;
      if (!s.naUrzadzeniu) el2.textContent = 'Mowa: ten telefon nie rozpoznaje mowy bez internetu';
      else if (s.polskiZainstalowany) el2.textContent = 'Mowa: polski offline gotowy';
      else if (s.polskiDoPobrania) el2.textContent = 'Mowa: polski offline do pobrania';
      else if (s.sdk < 33) el2.textContent = 'Mowa: rozpoznawanie na urządzeniu (Android < 13, bez sprawdzenia języka)';
      else el2.textContent = `Mowa: brak polskiego offline (${(s.zainstalowane ?? []).join(', ') || 'brak języków'})`;
    } catch (e) {
      el2.textContent = `Mowa: niedostępna (${e instanceof Error ? e.message : String(e)})`;
    }
  }

  przycisk.addEventListener('click', () => {
    panel.hidden = !panel.hidden;
    if (!panel.hidden) { void odswiez(); void odswiezMowe(); }
  });
  el('pobierz-jezyk').addEventListener('click', async () => {
    try { await mowa('pobierzJezyk'); pokaz('Telefon pobiera polski pakiet mowy. Sprawdź za chwilę.'); } catch (e) { blad(e); }
  });
  el('dyktuj').addEventListener('click', async () => {
    const pole = el<HTMLTextAreaElement>('polecenie');
    pokaz('Słucham… mów polecenie.');
    try {
      const r = await mowa<{ tekst: string }>('sluchaj');
      pole.value = r.tekst;
      pokaz(r.tekst ? 'Rozpoznano. Sprawdź tekst i stuknij „Wyślij polecenie”.' : 'Nic nie rozpoznano.');
    } catch (e) { blad(e); }
  });
  el('zamknij').addEventListener('click', () => { panel.hidden = true; });
  wybor.addEventListener('change', () => void odswiez());

  el('pobierz').addEventListener('click', async () => {
    const m = wybrany();
    try {
      await model('pobierz', { plik: m.plik, url: m.url, rozmiar: m.rozmiar });
      odswiezanie ??= window.setInterval(() => void odswiez(), 1000);
      void odswiez();
    } catch (e) { blad(e); }
  });
  el('anuluj').addEventListener('click', async () => { await model('anuluj', {}); void odswiez(); });
  el('usun').addEventListener('click', async () => {
    try { await model('usun', { plik: wybrany().plik }); void odswiez(); } catch (e) { blad(e); }
  });
  el('zaladuj').addEventListener('click', async () => {
    pokaz('Uruchamiam model…');
    try {
      const r = await model<{ backend: string; sekundy: number }>('zaladuj', { plik: wybrany().plik });
      pokaz(`Uruchomiony (${r.backend}) w ${r.sekundy.toFixed(1)} s`);
      void odswiez();
    } catch (e) { blad(e); }
  });

  el('wyslij').addEventListener('click', async () => {
    const tekst = el<HTMLTextAreaElement>('polecenie').value.trim();
    if (!tekst) return;
    pokaz('Myślę…');
    try {
      const r = await zapytajModel({ n: liczbaStron(), polecenie: tekst });
      pokaz(`${formatuj(r.tekst)}\n\n${r.sekundy.toFixed(2)} s, ${r.backend}`);
    } catch (e) { blad(e); }
  });

  el('pomiar').addEventListener('click', async () => {
    const polecenia: Polecenie[] = zestawJsonl.split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));
    wynikiPomiaru = [];
    (el('zapisz-pomiar') as HTMLButtonElement).disabled = true;
    let suma = 0;
    let backend = '';
    for (const [i, p] of polecenia.entries()) {
      pokaz(`Pomiar: ${i + 1} z ${polecenia.length}…`);
      try {
        const r = await zapytajModel(p);
        suma += r.sekundy;
        backend = r.backend;
        wynikiPomiaru.push(JSON.stringify({ id: p.id, odpowiedz: r.tekst, sekundy: Math.round(r.sekundy * 100) / 100 }));
      } catch (e) {
        wynikiPomiaru.push(JSON.stringify({ id: p.id, odpowiedz: '', sekundy: 0, blad: e instanceof Error ? e.message : String(e) }));
      }
    }
    pokaz(`Pomiar gotowy: ${polecenia.length} poleceń, średnio ${(suma / polecenia.length).toFixed(2)} s (${backend}).\n` +
      'Zapisz wyniki i wyślij plik do oceny (skrypt testy/pomiar.py --odpowiedzi).');
    (el('zapisz-pomiar') as HTMLButtonElement).disabled = false;
  });

  el('zapisz-pomiar').addEventListener('click', async () => {
    const bajty = new TextEncoder().encode(wynikiPomiaru.join('\n') + '\n');
    const nazwa = `pomiar-${wybrany().id}-${new Date().toISOString().slice(0, 10)}.jsonl`;
    try {
      const z = await zapiszPlik(bajty, nazwa, { name: 'Wyniki', extensions: ['jsonl', 'txt'] }, 'application/octet-stream');
      if (z) pokaz(`Zapisano: ${z}`);
    } catch (e) { blad(e); }
  });

  // do testów przez narzędzia deweloperskie (emulator)
  (window as unknown as { pdfogarniamAi: unknown }).pdfogarniamAi = { model, mowa, zapytajModel, MODELE };
}

function formatuj(tekst: string): string {
  try { return JSON.stringify(JSON.parse(tekst), null, 1); } catch { return tekst; }
}
