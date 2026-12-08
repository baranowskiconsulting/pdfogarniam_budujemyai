/** Proste okno (arkusz) nad dokumentem: na komputerze na środku, na telefonie od dołu ekranu. */
export interface Okno { el: HTMLElement; zamknij(): void; q<T extends HTMLElement = HTMLElement>(a: string): T }

export function otworzOkno(tytul: string, tresc: string, opcje: { klasa?: string; poZamknieciu?: () => void } = {}): Okno {
  const tlo = document.createElement('div');
  tlo.className = 'okno-tlo';
  tlo.innerHTML = `
    <div class="okno ${opcje.klasa ?? ''}" role="dialog" aria-modal="true" aria-label="${escHtml(tytul)}">
      <div class="okno-naglowek">
        <strong>${escHtml(tytul)}</strong>
        <button type="button" class="przycisk maly" data-a="zamknij-okno" aria-label="Zamknij">✕</button>
      </div>
      <div class="okno-tresc">${tresc}</div>
    </div>`;
  document.body.append(tlo);
  const zamknij = () => {
    tlo.remove();
    document.removeEventListener('keydown', esc);
    opcje.poZamknieciu?.();
  };
  const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') zamknij(); };
  document.addEventListener('keydown', esc);
  tlo.querySelector('[data-a="zamknij-okno"]')!.addEventListener('click', zamknij);
  tlo.addEventListener('mousedown', (e) => { if (e.target === tlo) zamknij(); });
  const el = tlo.querySelector('.okno') as HTMLElement;
  return { el, zamknij, q: <T extends HTMLElement>(a: string) => el.querySelector(`[data-a="${a}"]`) as T };
}

export function escHtml(t: string): string {
  return t.replace(/[&<>"']/g, (z) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[z]!);
}

export function opisBledu(e: unknown): string {
  return e instanceof Error ? e.message : typeof e === 'string' ? e : JSON.stringify(e);
}
