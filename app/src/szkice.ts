/**
 * Szkice: zapis zmienionego PDF w pamięci aplikacji (IndexedDB na tym urządzeniu), do dokończenia później.
 * Nic nie wychodzi poza urządzenie.
 */
import { escHtml, opisBledu, otworzOkno } from './okno';

export interface Szkic { id: number; nazwa: string; zapisano: string; rozmiar: number }
interface SzkicZBajtami extends Szkic { bajty: Uint8Array }

const BAZA = 'pdfogarniam';
const MAGAZYN = 'szkice';

function baza(): Promise<IDBDatabase> {
  return new Promise((ok, blad) => {
    const r = indexedDB.open(BAZA, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore(MAGAZYN, { keyPath: 'id', autoIncrement: true }); };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => blad(r.error);
  });
}

function zadanie<T>(tryb: IDBTransactionMode, f: (m: IDBObjectStore) => IDBRequest): Promise<T> {
  return baza().then((db) => new Promise<T>((ok, blad) => {
    const t = db.transaction(MAGAZYN, tryb);
    const r = f(t.objectStore(MAGAZYN));
    t.oncomplete = () => { ok(r.result as T); db.close(); };
    t.onerror = () => { blad(t.error); db.close(); };
  }));
}

/** Zapisuje szkic; gdy `id` podane, nadpisuje ten sam szkic. Zwraca id. */
export function zapiszSzkic(nazwa: string, bajty: Uint8Array, id?: number): Promise<number> {
  const wpis: Omit<SzkicZBajtami, 'id'> & { id?: number } = {
    nazwa, bajty, rozmiar: bajty.byteLength, zapisano: new Date().toISOString(),
  };
  if (id !== undefined) wpis.id = id;
  return zadanie<number>('readwrite', (m) => m.put(wpis));
}

export async function listaSzkicow(): Promise<Szkic[]> {
  const wszystkie = await zadanie<SzkicZBajtami[]>('readonly', (m) => m.getAll());
  return wszystkie
    .map(({ id, nazwa, zapisano, rozmiar }) => ({ id, nazwa, zapisano, rozmiar }))
    .sort((a, b) => b.zapisano.localeCompare(a.zapisano));
}

export function wczytajSzkic(id: number): Promise<SzkicZBajtami | undefined> {
  return zadanie<SzkicZBajtami | undefined>('readonly', (m) => m.get(id));
}

export function usunSzkic(id: number): Promise<void> {
  return zadanie<void>('readwrite', (m) => m.delete(id));
}

const MB = (b: number) => `${(b / 1e6).toLocaleString('pl-PL', { maximumFractionDigits: 1 })} MB`;

/** Okno z listą szkiców. `otworz` dostaje szkic do otwarcia w przeglądarce. */
export async function oknoSzkicow(otworz: (s: SzkicZBajtami) => Promise<void>): Promise<void> {
  const o = otworzOkno('Szkice na tym urządzeniu', `
    <p class="info">Szkic to zapisana w aplikacji wersja z Twoimi zmianami. Zostaje tylko na tym urządzeniu.</p>
    <div class="szkice-lista" data-a="lista">Wczytuję…</div>`);
  const lista = o.q<HTMLElement>('lista');
  const rysuj = async () => {
    try {
      const s = await listaSzkicow();
      lista.innerHTML = s.length
        ? s.map((x) => `
          <div class="szkic">
            <div><strong>${escHtml(x.nazwa)}</strong>
              <div class="info">${new Date(x.zapisano).toLocaleString('pl-PL')} · ${MB(x.rozmiar)}</div></div>
            <span class="wiersz">
              <button type="button" class="przycisk akcent" data-otworz="${x.id}">Otwórz</button>
              <button type="button" class="przycisk" data-usun="${x.id}">Usuń</button>
            </span>
          </div>`).join('')
        : '<p class="info">Nie masz jeszcze szkiców. Użyj „Zapisz szkic”, gdy dokument jest otwarty.</p>';
      lista.querySelectorAll<HTMLButtonElement>('[data-otworz]').forEach((b) => {
        b.onclick = async () => {
          const s2 = await wczytajSzkic(Number(b.dataset.otworz));
          if (s2) { o.zamknij(); await otworz(s2); }
        };
      });
      lista.querySelectorAll<HTMLButtonElement>('[data-usun]').forEach((b) => {
        b.onclick = async () => {
          if (b.dataset.potwierdz !== '1') { b.dataset.potwierdz = '1'; b.textContent = 'Na pewno usunąć?'; return; }
          await usunSzkic(Number(b.dataset.usun));
          await rysuj();
        };
      });
    } catch (e) {
      lista.textContent = `Nie udało się wczytać szkiców. ${opisBledu(e)}`;
    }
  };
  await rysuj();
}
