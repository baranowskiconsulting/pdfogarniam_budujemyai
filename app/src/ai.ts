/**
 * Panel „AI”: ustawienia (tryb lokalny / Claude, wybór modelu, informacja RODO),
 * model na telefonie (tylko Gemma 4 E4B), mowa offline, a w trybie Claude — polecenie dla całego dokumentu.
 * Modele lokalne nie dostają ogólnych poleceń (za mało dokładne): u nich tylko „AI GO” na zaznaczeniu i czat.
 */
import { invoke } from '@tauri-apps/api/core';
import schemat from '../../schemat/operacje.v1.json';
import promptSystemowy from '../../schemat/prompt-systemowy.v0.txt?raw';
import zestawJsonl from '../../testy/polecenia/zestaw-v0.jsonl?raw';
import { wTauri, zapiszPlik } from './platforma';
import { czytajJson, modeleOllamy, stanClaude, stanWbudowanego, zapytajAi } from './silnik-ai';
import { aktywnyId, liczbaStron, wersja } from './dokument';
import { dyktuj, podpowiedzDyktowania, pobierzMoweKomputera, przerwijDyktowanie, stanMowyKomputera } from './mowa';
import { escHtml, opisBledu, otworzOkno } from './okno';
import { listaMikrofonow } from './nagrywanie';
import { czyNiszczaca, opisOperacji, problemy, wykonaj, type Narzedzia, type Operacja } from './polecenia';
import {
  DOMYSLNY_MODEL_OLLAMY, MODELE_CLAUDE, MODEL_KOMPUTERA, MODEL_TELEFONU, TEKST_RODO, naAndroidzie, opisModelu, ustawienia,
  zapiszUstawienia, type SilnikLokalny, type TrybAi,
} from './ustawienia';

/** Schemat do wymuszenia odpowiedzi (bez pól pomocniczych x-…, jak w testy/pomiar.py). */
const SCHEMAT_ODPOWIEDZI = Object.fromEntries(
  Object.entries(schemat as Record<string, unknown>).filter(
    ([k]) => !k.startsWith('x-') && !k.startsWith('$') && k !== 'title' && k !== 'description',
  ),
);

interface Stan {
  jest: boolean; rozmiar: number; pobiera: boolean; pobrano: number; calosc: number;
  blad: string | null; zaladowany: boolean; backend: string | null; wolneMiejsce: number;
}
interface Polecenie { id: string; kat: string; n: number; polecenie: string; dokument?: string }
interface StanMowy {
  naUrzadzeniu: boolean; mikrofon: boolean; sdk: number;
  polskiZainstalowany?: boolean; polskiDoPobrania?: boolean; zainstalowane?: string[];
}

const model = <T>(polecenie: string, argumenty: Record<string, unknown>) =>
  invoke<T>('natywne', { wtyczka: 'model', polecenie, argumenty });
const mowa = <T>(polecenie: string, argumenty: Record<string, unknown> = {}) =>
  invoke<T>('natywne', { wtyczka: 'mowa', polecenie, argumenty });

/** Ta sama postać wiadomości co `wiadomosc_uzytkownika` w testy/pomiar.py. */
export function wiadomoscUzytkownika(p: { n: number; polecenie: string; dokument?: string }): string {
  const czesci = [`Liczba stron dokumentu: ${p.n}`];
  if (p.dokument) czesci.push(`<dokument>\n${p.dokument}\n</dokument>`);
  czesci.push(`Polecenie użytkownika: ${p.polecenie}`);
  return czesci.join('\n');
}

const GB = (b: number) => (b / 1e9).toLocaleString('pl-PL', { maximumFractionDigits: 2 });

/**
 * Okno przed każdym dużym pobraniem (model AI, rozpoznawanie mowy): ile GB, czy starczy miejsca,
 * czego potrzeba. Aplikacja działa bez AI, więc nic nie pobiera się bez tego potwierdzenia.
 */
export function potwierdzPobranie(o: {
  co: string; rozmiar: number; naDysku?: number; wolne?: number | null; ram?: string; uwaga?: string;
}): Promise<boolean> {
  return new Promise((rozstrzygnij) => {
    let wynik = false;
    const brakMiejsca = o.wolne != null && o.wolne < o.rozmiar * 1.1;
    const okno = otworzOkno(`Pobrać ${o.co}?`, `
      <ul class="lista-pobrania">
        <li>Do pobrania: <strong>ok. ${GB(o.rozmiar)} GB</strong> (jednorazowo, najlepiej przez Wi-Fi).</li>
        <li>Zajmie na dysku: <strong>ok. ${GB(Math.max(o.naDysku ?? o.rozmiar, o.rozmiar))} GB</strong>.</li>
        ${o.wolne != null ? `<li>Wolne miejsce: ${GB(o.wolne)} GB${brakMiejsca ? ' — <strong>za mało</strong>, zwolnij miejsce przed pobraniem.' : '.'}</li>` : ''}
        ${o.ram ? `<li>${escHtml(o.ram)}</li>` : ''}
        ${o.uwaga ? `<li>${escHtml(o.uwaga)}</li>` : ''}
        <li>To dodatek: edycja, zaczernianie, komentarze, szkice i druk działają bez niego.</li>
      </ul>
      <div class="wiersz koniec">
        <button type="button" class="przycisk" data-a="nie">Anuluj</button>
        <button type="button" class="przycisk akcent" data-a="tak" ${brakMiejsca ? 'disabled' : ''}>Pobierz</button>
      </div>`, { poZamknieciu: () => rozstrzygnij(wynik) });
    okno.q('nie').addEventListener('click', () => okno.zamknij());
    okno.q('tak').addEventListener('click', () => { wynik = true; okno.zamknij(); });
  });
}

export function pokazRodo(): void {
  const o = otworzOkno('Informacja (RODO)', `
    <p>${escHtml(TEKST_RODO)}</p>
    <div class="wiersz koniec"><button type="button" class="przycisk akcent" data-a="rozumiem">Rozumiem</button></div>`);
  o.q('rozumiem').onclick = () => { zapiszUstawienia({ rodoPrzeczytane: true }); o.zamknij(); };
}

export function uruchomPanelAi(narzedzia: Narzedzia, ustawStatus: (t: string) => void): void {
  const przycisk = document.getElementById('ai-przelacz') as HTMLButtonElement;
  const panel = document.getElementById('ai') as HTMLElement;
  const u0 = ustawienia();
  panel.innerHTML = `
    <div class="ai-naglowek">
      <strong>Ustawienia AI</strong>
      <button type="button" class="przycisk maly" data-a="zamknij" aria-label="Zamknij">✕</button>
    </div>
    <fieldset class="ai-tryb">
      <legend>Kto ma pracować na dokumencie?</legend>
      <label><input type="radio" name="tryb" value="lokalnie"> <strong>Lokalnie</strong> — model na tym urządzeniu, nic nie wychodzi z ${naAndroidzie ? 'telefonu' : 'komputera'}</label>
      <label><input type="radio" name="tryb" value="claude" ${naAndroidzie || !wTauri ? 'disabled' : ''}> <strong>Claude</strong> (Anthropic) — z wyborem modelu${naAndroidzie ? ' (tylko w aplikacji na komputer)' : ''}</label>
    </fieldset>

    ${!naAndroidzie && wTauri ? `
    <div class="ai-wiersz">
      <span><strong>Dyktowanie:</strong> <span class="ai-stan" data-a="stan-mowy-pc">…</span></span>
      <button type="button" class="przycisk" data-a="pobierz-mowe-pc" hidden>Pobierz rozpoznawanie mowy (ok. 0,5 GB)</button>
    </div>
    <label class="ai-wiersz">Mikrofon
      <select data-a="mikrofon"><option value="">Domyślny mikrofon systemu</option></select>
    </label>` : ''}

    <section data-a="sekcja-lokalnie">
      ${naAndroidzie ? `
        <p class="ai-info">Model: <strong>${MODEL_TELEFONU.nazwa}</strong> (${GB(MODEL_TELEFONU.rozmiar)} GB). Pomiar na Samsungu S24: 95% poprawnych poleceń, ok. 4 s na odpowiedź.
          Internet jest potrzebny tylko raz, do pobrania modelu.</p>
        <div class="ai-stan" data-a="stan">…</div>
        <div class="ai-wiersz">
          <button type="button" class="przycisk" data-a="pobierz">Pobierz model</button>
          <button type="button" class="przycisk" data-a="anuluj">Przerwij</button>
          <button type="button" class="przycisk" data-a="usun">Usuń model</button>
        </div>
        <div class="ai-wiersz">
          <span class="ai-stan" data-a="stan-mowy">Mowa: …</span>
          <button type="button" class="przycisk" data-a="pobierz-jezyk" hidden>Pobierz polski (offline)</button>
        </div>` : `
        <fieldset class="ai-tryb">
          <legend>Model na tym komputerze</legend>
          <label><input type="radio" name="silnik" value="wbudowany"> <strong>${MODEL_KOMPUTERA.nazwa} w aplikacji</strong> (polecany) — bez dodatkowych programów</label>
          <div class="ai-podsekcja" data-a="sekcja-wbudowany">
            <div class="ai-stan" data-a="stan-wbudowany">…</div>
            <div class="ai-wiersz">
              <button type="button" class="przycisk" data-a="pobierz-wbudowany" hidden>Pobierz model (ok. ${GB(MODEL_KOMPUTERA.rozmiar)} GB)</button>
              <button type="button" class="przycisk" data-a="usun-wbudowany" hidden>Usuń model</button>
            </div>
          </div>
          <label><input type="radio" name="silnik" value="ollama"> <strong>Ollama</strong> — dla zaawansowanych, własny program z ollama.com</label>
          <div class="ai-podsekcja" data-a="sekcja-ollama">
            <label class="ai-wiersz">Model Ollamy
              <select data-a="model-ollamy"><option>${escHtml(u0.modelLokalny)}</option></select>
              <button type="button" class="przycisk maly" data-a="odswiez-ollame">Odśwież</button>
            </label>
            <div class="ai-stan" data-a="stan-ollamy"></div>
          </div>
        </fieldset>`}
      <p class="ai-info">Model lokalny zmienia tylko <strong>zaznaczony fragment</strong> (zaznacz tekst → „Komentarz / AI GO”) i odpowiada w <strong>czacie z dokumentem</strong>.
        Polecenia dla całego dokumentu wykonuje tylko Claude, bo małe modele za często się w nich mylą.</p>
    </section>

    <section data-a="sekcja-claude" hidden>
      <label class="ai-wiersz">Model Claude
        <select data-a="model-claude">${MODELE_CLAUDE.map((m) => `<option value="${m.id}">${m.nazwa}</option>`).join('')}</select>
      </label>
      <div class="ai-stan" data-a="stan-claude"></div>
      <div class="ai-rodo"><strong>Dane idą do Anthropic.</strong> ${escHtml(TEKST_RODO)}</div>
      <label class="etykieta">Polecenie dla całego dokumentu
        <textarea data-a="polecenie" rows="3" placeholder="Np. usuń stronę 2, zaczernij wszystkie numery PESEL i zamień „netto” na „brutto”"></textarea></label>
      <div class="ai-wiersz">
        <button type="button" class="przycisk" data-a="dyktuj">🎤 Dyktuj</button>
        <button type="button" class="przycisk akcent" data-a="wyslij">Pokaż zmiany</button>
      </div>
      <div class="ai-wynik" data-a="wynik" hidden></div>
    </section>

    ${naAndroidzie ? `
    <details class="ai-testy">
      <summary>Narzędzia testowe (pomiar dokładności)</summary>
      <div class="ai-wiersz">
        <button type="button" class="przycisk" data-a="pomiar">Pomiar (100 poleceń)</button>
        <button type="button" class="przycisk" data-a="zapisz-pomiar" disabled>Zapisz wyniki</button>
      </div>
      <pre class="ai-pomiar" data-a="pomiar-wynik"></pre>
    </details>` : ''}`;

  const el = <T extends HTMLElement>(a: string) => panel.querySelector(`[data-a="${a}"]`) as T;
  const radio = [...panel.querySelectorAll<HTMLInputElement>('input[name="tryb"]')];

  const pokazTryb = () => {
    const u = ustawienia();
    radio.forEach((r) => { r.checked = r.value === u.tryb; });
    el('sekcja-lokalnie').hidden = u.tryb !== 'lokalnie';
    el('sekcja-claude').hidden = u.tryb !== 'claude';
    przycisk.classList.toggle('ostrzezenie', u.tryb === 'claude');
    przycisk.title = `AI: ${opisModelu(u)}`;
  };
  pokazTryb();

  radio.forEach((r) => r.addEventListener('change', () => {
    const tryb = r.value as TrybAi;
    const u = zapiszUstawienia({ tryb });
    pokazTryb();
    if (tryb === 'claude') {
      if (!u.rodoPrzeczytane) pokazRodo();
      void odswiezClaude();
    }
    ustawStatus(`AI: ${opisModelu(u)}`);
  }));

  przycisk.addEventListener('click', () => {
    panel.hidden = !panel.hidden;
    if (panel.hidden) { przerwijDyktowanie(); return; }
    pokazTryb();
    if (naAndroidzie && wTauri) { void usunStaryModel().then(odswiezTelefon); void odswiezMowe(); }
    else if (!naAndroidzie) { pokazSilnik(); void odswiezMowePc(); void odswiezMikrofony(); if (ustawienia().tryb === 'claude') void odswiezClaude(); }
  });
  el('zamknij').addEventListener('click', () => { panel.hidden = true; przerwijDyktowanie(); });
  // Esc też zamyka panel (chyba że otwarte jest okno, np. potwierdzenie pobrania — wtedy najpierw ono)
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || panel.hidden || document.querySelector('.okno-tlo')) return;
    panel.hidden = true;
    przerwijDyktowanie();
  });

  // ---------- Claude ----------
  const wyborClaude = el<HTMLSelectElement>('model-claude');
  wyborClaude.value = u0.modelClaude;
  wyborClaude.addEventListener('change', () => { zapiszUstawienia({ modelClaude: wyborClaude.value }); pokazTryb(); });

  async function odswiezClaude(): Promise<void> {
    const s = await stanClaude().catch((e) => ({ jest: false, wersja: null, blad: opisBledu(e), sciezka: null }));
    el('stan-claude').textContent = s.jest
      ? `Claude Code ${s.wersja ?? ''} gotowy (używa Twojego konta Claude).`
      : `Nie widzę Claude Code na tym komputerze. ${s.blad ?? ''} Zainstaluj Claude Code i zaloguj się.`;
  }

  const wynik = el<HTMLElement>('wynik');
  el('dyktuj').addEventListener('click', async () => {
    try { await dyktuj(el<HTMLTextAreaElement>('polecenie'), (t) => { wynik.hidden = false; wynik.textContent = t; }, el<HTMLButtonElement>('dyktuj')); }
    catch (e) { wynik.hidden = false; wynik.textContent = opisBledu(e); }
  });
  el('wyslij').addEventListener('click', async () => {
    const tekst = el<HTMLTextAreaElement>('polecenie').value.trim();
    if (!tekst) return;
    const n = liczbaStron();
    wynik.hidden = false;
    if (!n) { wynik.textContent = 'Najpierw otwórz plik PDF.'; return; }
    wynik.textContent = `Claude myśli (${opisModelu()})…`;
    const btn = el<HTMLButtonElement>('wyslij');
    btn.disabled = true;
    try {
      const r = await zapytajAi({ system: promptSystemowy, wiadomosc: wiadomoscUzytkownika({ n, polecenie: tekst }), schemat: SCHEMAT_ODPOWIEDZI, temperatura: 0 });
      const ops = (czytajJson<{ operacje: Operacja[] }>(r.tekst).operacje ?? []);
      pokazOperacje(ops, r.sekundy);
    } catch (e) {
      wynik.textContent = `Nie udało się. ${opisBledu(e)}`;
    } finally { btn.disabled = false; }
  });

  function pokazOperacje(ops: Operacja[], sekundy: number): void {
    const pytania = ops.filter((o) => o.typ === 'dopytaj');
    const zmiany = ops.filter((o) => o.typ !== 'dopytaj');
    const zle = problemy(zmiany);
    wynik.innerHTML = `
      ${pytania.map((p) => `<p class="ai-pytanie">${escHtml(opisOperacji(p))}</p>`).join('')}
      ${zmiany.length ? `<p><strong>Proponowane zmiany</strong> (${sekundy.toFixed(1)} s):</p>
        <ol>${zmiany.map((o) => `<li>${czyNiszczaca(o) ? '⚠ ' : ''}${escHtml(opisOperacji(o))}</li>`).join('')}</ol>
        ${zle.length ? `<p class="ai-blad">Nie wykonam, bo: ${zle.map(escHtml).join('; ')}. Popraw polecenie.</p>` :
          `<p class="ai-info">⚠ = zmiana, która coś usuwa z pliku. Cofniesz ją strzałką „Cofnij”.</p>
           <div class="ai-wiersz"><button type="button" class="przycisk akcent" data-a="wykonaj">Wykonaj zmiany</button></div>`}` :
        (pytania.length ? '' : '<p>Brak zmian do wykonania.</p>')}`;
    const btn = wynik.querySelector<HTMLButtonElement>('[data-a="wykonaj"]');
    // lista dotyczy dokumentu w tej wersji: po przełączeniu pliku albo innej zmianie trzeba zapytać od nowa
    const dok = aktywnyId();
    const wersjaListy = wersja();
    if (btn) btn.onclick = async () => {
      if (aktywnyId() !== dok || wersja() !== wersjaListy) {
        wynik.innerHTML = '<p class="ai-blad">Dokument zmienił się od przygotowania listy. Kliknij „Pokaż zmiany” jeszcze raz.</p>';
        return;
      }
      btn.disabled = true;
      btn.textContent = 'Wykonuję…';
      try {
        const raport = await wykonaj(zmiany, narzedzia);
        wynik.innerHTML = `<p><strong>Gotowe:</strong></p><ul>${raport.map((r) => `<li>${escHtml(r)}</li>`).join('')}</ul>`;
        ustawStatus('Zmiany z polecenia wprowadzone. Zapisz szkic albo pobierz PDF.');
      } catch (e) {
        wynik.innerHTML = `<p class="ai-blad">Nie udało się wykonać zmian. ${escHtml(opisBledu(e))}</p>`;
      }
    };
  }

  // ---------- mowa na komputerze (Whisper) ----------
  let odswiezanieMowy: number | undefined;
  async function odswiezMowePc(): Promise<void> {
    const stan = panel.querySelector<HTMLElement>('[data-a="stan-mowy-pc"]');
    const btn = panel.querySelector<HTMLButtonElement>('[data-a="pobierz-mowe-pc"]');
    if (!stan || !btn) return;
    const s = await stanMowyKomputera();
    if (!s) { stan.textContent = 'niedostępne'; return; }
    if (s.gotowe) stan.textContent = 'gotowe — Whisper na tym komputerze, nagrania nie wychodzą z komputera.';
    else if (s.pobiera) stan.textContent = `pobieranie ${s.calosc ? Math.floor((100 * s.pobrano) / s.calosc) : 0}%…`;
    else stan.textContent = `nie pobrane (do tego czasu Win+H — dyktowanie Windows, przez serwery Microsoftu).${s.blad ? ` Błąd: ${s.blad}` : ''}`;
    btn.hidden = s.gotowe || s.pobiera;
    if (s.pobiera) odswiezanieMowy ??= window.setInterval(() => void odswiezMowePc(), 1000);
    else if (odswiezanieMowy) { clearInterval(odswiezanieMowy); odswiezanieMowy = undefined; }
  }
  async function odswiezMikrofony(): Promise<void> {
    const wybor = panel.querySelector<HTMLSelectElement>('[data-a="mikrofon"]');
    if (!wybor) return;
    try {
      const lista = await listaMikrofonow();
      const wybrany = ustawienia().mikrofon ?? '';
      wybor.innerHTML = '<option value="">Domyślny mikrofon systemu</option>' +
        lista.map((m) => `<option value="${escHtml(m.id)}" ${m.id === wybrany ? 'selected' : ''}>${escHtml(m.nazwa)}</option>`).join('');
    } catch { /* bez listy: zostaje domyślny */ }
  }
  panel.querySelector('[data-a="mikrofon"]')?.addEventListener('change', (e) => {
    zapiszUstawienia({ mikrofon: (e.target as HTMLSelectElement).value || undefined });
  });

  panel.querySelector('[data-a="pobierz-mowe-pc"]')?.addEventListener('click', async () => {
    const ok = await potwierdzPobranie({
      co: 'rozpoznawanie mowy (Whisper)', rozmiar: 497_000_000,
      uwaga: 'Nagrania rozpoznawane są na tym komputerze i nie wychodzą z niego.',
    });
    if (!ok) return;
    try { await pobierzMoweKomputera(); } catch (e) { panel.querySelector('[data-a="stan-mowy-pc"]')!.textContent = opisBledu(e); }
    void odswiezMowePc();
  });

  // ---------- model na komputerze: wbudowany albo Ollama ----------
  const radioSilnik = [...panel.querySelectorAll<HTMLInputElement>('input[name="silnik"]')];
  function pokazSilnik(): void {
    if (naAndroidzie) return;
    const u = ustawienia();
    radioSilnik.forEach((r) => { r.checked = r.value === u.silnikLokalny; });
    el('sekcja-wbudowany').hidden = u.silnikLokalny !== 'wbudowany';
    el('sekcja-ollama').hidden = u.silnikLokalny !== 'ollama';
    if (u.silnikLokalny === 'wbudowany') void odswiezWbudowany();
    else void odswiezOllame();
  }
  radioSilnik.forEach((r) => r.addEventListener('change', () => {
    const u = zapiszUstawienia({ silnikLokalny: r.value as SilnikLokalny });
    pokazSilnik();
    pokazTryb();
    ustawStatus(`AI: ${opisModelu(u)}`);
  }));

  let odswiezanieWbudowanego: number | undefined;
  async function odswiezWbudowany(): Promise<void> {
    const stan = el<HTMLElement>('stan-wbudowany');
    try {
      const s = await stanWbudowanego();
      let t: string;
      if (s.pobiera) t = `Pobieranie: ${GB(s.pobrano)} z ${GB(s.calosc)} GB (${s.calosc ? Math.floor((100 * s.pobrano) / s.calosc) : 0}%)…`;
      else if (s.gotowy && s.dziala) t = `Gotowy — ${s.karta === false ? 'liczy na procesorze (wolniej)' : 'liczy na karcie graficznej'}. Dokument nie wychodzi z komputera.`;
      else if (s.gotowy) t = 'Pobrany. Uruchomi się przy pierwszym pytaniu (kilka–kilkanaście sekund), potem odpowiada szybko.';
      else t = 'Nie pobrany. Aplikacja działa bez niego — model jest potrzebny tylko do AI GO i czatu.';
      if (s.blad) t += ` Błąd: ${s.blad}`;
      stan.textContent = t;
      el('pobierz-wbudowany').hidden = s.gotowy || s.pobiera;
      el('usun-wbudowany').hidden = !s.gotowy || s.pobiera;
      if (s.pobiera) odswiezanieWbudowanego ??= window.setInterval(() => void odswiezWbudowany(), 1000);
      else if (odswiezanieWbudowanego) { clearInterval(odswiezanieWbudowanego); odswiezanieWbudowanego = undefined; }
    } catch (e) {
      stan.textContent = `Niedostępne: ${opisBledu(e)}`;
    }
  }
  if (!naAndroidzie && wTauri) {
    el('pobierz-wbudowany').addEventListener('click', async () => {
      const s = await stanWbudowanego().catch(() => null);
      const ok = await potwierdzPobranie({
        co: `model ${MODEL_KOMPUTERA.nazwa}`,
        rozmiar: s?.doPobrania || MODEL_KOMPUTERA.rozmiar,
        naDysku: MODEL_KOMPUTERA.rozmiar,
        wolne: s?.wolneMiejsce,
        ram: 'Zalecane 16 GB pamięci RAM. Z kartą graficzną odpowiada w 1–3 s, bez niej wolniej.',
        uwaga: 'Źródła: program llama.cpp z GitHuba (ggml-org) i model z Hugging Face (ggml-org), sprawdzane sumą SHA-256.',
      });
      if (!ok) return;
      try { await invoke('ai_wbudowany_pobierz'); } catch (e) { el('stan-wbudowany').textContent = opisBledu(e); return; }
      void odswiezWbudowany();
    });
    el('usun-wbudowany').addEventListener('click', async () => {
      try { await invoke('ai_wbudowany_usun'); } catch (e) { el('stan-wbudowany').textContent = opisBledu(e); return; }
      void odswiezWbudowany();
    });
  }

  // ---------- Ollama (komputer) ----------
  async function odswiezOllame(): Promise<void> {
    if (naAndroidzie) return;
    const wybor = el<HTMLSelectElement>('model-ollamy');
    const stan = el<HTMLElement>('stan-ollamy');
    try {
      const lista = await modeleOllamy();
      const u = ustawienia();
      if (!lista.length) { stan.textContent = 'Ollama działa, ale nie ma modeli. Pobierz np. gemma4:e4b-it-q4_K_M.'; return; }
      const wybrany = lista.includes(u.modelLokalny) ? u.modelLokalny : (lista.includes(DOMYSLNY_MODEL_OLLAMY) ? DOMYSLNY_MODEL_OLLAMY : lista[0]);
      wybor.innerHTML = lista.map((m) => `<option ${m === wybrany ? 'selected' : ''}>${escHtml(m)}</option>`).join('');
      if (wybrany !== u.modelLokalny) zapiszUstawienia({ modelLokalny: wybrany });
      stan.textContent = `Ollama gotowa: ${lista.length} modeli. Polecany: Gemma 4 E4B (dokładny i szybki).`;
    } catch (e) {
      stan.textContent = opisBledu(e);
    }
  }
  if (!naAndroidzie) {
    el<HTMLSelectElement>('model-ollamy').addEventListener('change', (e) => {
      zapiszUstawienia({ modelLokalny: (e.target as HTMLSelectElement).value });
      pokazTryb();
    });
    el('odswiez-ollame').addEventListener('click', () => void odswiezOllame());
  }

  // ---------- telefon: model i mowa ----------
  if (!naAndroidzie) return;
  let odswiezanie: number | undefined;
  let staryUsuniety = false;
  /** Na telefonie zostaje tylko E4B (decyzja z 8.12): wcześniej pobrany E2B zwalnia 2,6 GB miejsca. */
  async function usunStaryModel(): Promise<void> {
    if (staryUsuniety) return;
    staryUsuniety = true;
    try {
      const s = await model<Stan>('stan', { plik: 'gemma-4-E2B-it.litertlm' });
      if (s.jest) {
        await model('usun', { plik: 'gemma-4-E2B-it.litertlm' });
        el('stan-mowy').insertAdjacentHTML('beforebegin', '<p class="ai-info">Usunięto stary model Gemma 4 E2B (2,6 GB): aplikacja używa teraz tylko E4B.</p>');
      }
    } catch { /* brak starego modelu */ }
  }
  async function odswiezTelefon(): Promise<void> {
    const stanEl = el<HTMLElement>('stan');
    try {
      const m = MODEL_TELEFONU;
      const s = await model<Stan>('stan', { plik: m.plik });
      let t: string;
      if (s.pobiera) t = `Pobieranie: ${GB(s.pobrano)} z ${GB(s.calosc || m.rozmiar)} GB (${Math.floor((100 * s.pobrano) / (s.calosc || m.rozmiar))}%)`;
      else if (s.zaladowany) t = `Gotowy (${s.backend === 'gpu' ? 'karta graficzna' : 'procesor'})`;
      else if (s.jest) t = 'Pobrany. Uruchomi się przy pierwszym użyciu.';
      else t = `Nie pobrany. Wolne miejsce: ${GB(s.wolneMiejsce)} GB`;
      if (s.blad) t += ` — błąd pobierania: ${s.blad}`;
      stanEl.textContent = t;
      // tylko przyciski, które mają teraz sens
      el('pobierz').hidden = s.jest || s.pobiera;
      el('anuluj').hidden = !s.pobiera;
      el('usun').hidden = !s.jest || s.pobiera;
      if (!s.pobiera && odswiezanie) { clearInterval(odswiezanie); odswiezanie = undefined; }
    } catch (e) {
      stanEl.textContent = `Niedostępne: ${opisBledu(e)}`;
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
      else if (s.sdk < 33) el2.textContent = 'Mowa: rozpoznawanie na urządzeniu';
      else el2.textContent = `Mowa: brak polskiego offline (${(s.zainstalowane ?? []).join(', ') || 'brak języków'})`;
    } catch (e) {
      el2.textContent = `Mowa: niedostępna (${opisBledu(e)})`;
    }
  }
  el('pobierz-jezyk').addEventListener('click', async () => {
    try { await mowa('pobierzJezyk'); el('stan-mowy').textContent = 'Telefon pobiera polski pakiet mowy. Sprawdź za chwilę.'; }
    catch (e) { el('stan-mowy').textContent = opisBledu(e); }
  });
  el('pobierz').addEventListener('click', async () => {
    const m = MODEL_TELEFONU;
    const s = await model<Stan>('stan', { plik: m.plik }).catch(() => null);
    const ok = await potwierdzPobranie({
      co: `model ${m.nazwa}`, rozmiar: m.rozmiar, wolne: s?.wolneMiejsce,
      ram: 'Zalecane 8 GB pamięci RAM w telefonie (np. Samsung S24).',
    });
    if (!ok) return;
    try {
      await model('pobierz', { plik: m.plik, url: m.url, rozmiar: m.rozmiar });
      odswiezanie ??= window.setInterval(() => void odswiezTelefon(), 1000);
      void odswiezTelefon();
    } catch (e) { el('stan').textContent = opisBledu(e); }
  });
  el('anuluj').addEventListener('click', async () => { await model('anuluj', {}); void odswiezTelefon(); });
  el('usun').addEventListener('click', async () => {
    try { await model('usun', { plik: MODEL_TELEFONU.plik }); void odswiezTelefon(); } catch (e) { el('stan').textContent = opisBledu(e); }
  });

  // ---------- pomiar dokładności (narzędzia testowe) ----------
  let wynikiPomiaru: string[] = [];
  const pomiarWynik = el<HTMLElement>('pomiar-wynik');
  el('pomiar').addEventListener('click', async () => {
    const polecenia: Polecenie[] = zestawJsonl.split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));
    wynikiPomiaru = [];
    (el('zapisz-pomiar') as HTMLButtonElement).disabled = true;
    let suma = 0;
    for (const [i, p] of polecenia.entries()) {
      pomiarWynik.textContent = `Pomiar: ${i + 1} z ${polecenia.length}…`;
      try {
        const r = await zapytajAi({ system: promptSystemowy, wiadomosc: wiadomoscUzytkownika(p), schemat: SCHEMAT_ODPOWIEDZI, temperatura: 0 });
        suma += r.sekundy;
        wynikiPomiaru.push(JSON.stringify({ id: p.id, odpowiedz: r.tekst, sekundy: Math.round(r.sekundy * 100) / 100 }));
      } catch (e) {
        wynikiPomiaru.push(JSON.stringify({ id: p.id, odpowiedz: '', sekundy: 0, blad: opisBledu(e) }));
      }
    }
    pomiarWynik.textContent = `Pomiar gotowy: ${polecenia.length} poleceń, średnio ${(suma / polecenia.length).toFixed(2)} s.`;
    (el('zapisz-pomiar') as HTMLButtonElement).disabled = false;
  });
  el('zapisz-pomiar').addEventListener('click', async () => {
    const bajty = new TextEncoder().encode(wynikiPomiaru.join('\n') + '\n');
    const nazwa = `pomiar-${MODEL_TELEFONU.id}-${new Date().toISOString().slice(0, 10)}.jsonl`;
    try {
      const z = await zapiszPlik(bajty, nazwa, { name: 'Wyniki', extensions: ['jsonl', 'txt'] }, 'application/octet-stream');
      if (z) pomiarWynik.textContent = `Zapisano: ${z}`;
    } catch (e) { pomiarWynik.textContent = opisBledu(e); }
  });

  // do testów przez narzędzia deweloperskie (emulator)
  (window as unknown as { pdfogarniamAi: unknown }).pdfogarniamAi = { model, mowa, MODEL_TELEFONU, podpowiedzDyktowania };
}
