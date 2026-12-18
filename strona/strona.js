/* pdfogarniam — strona: przełącznik motywu i okno pobierania (dwie zgody → pobranie).
   Rozpoznaje urządzenie: Windows → instalator, Android → APK, iPhone/iPad/Mac → „wkrótce”.
   Zaznaczenie zgód nie jest nigdzie zapisywane ani wysyłane. */
"use strict";
(() => {
  const $ = (s) => document.querySelector(s);

  // ---------------------------------------------------------------- motyw
  const przycisk = $("#btn-motyw");
  if (przycisk) {
    przycisk.addEventListener("click", () => {
      const ciemny = document.documentElement.dataset.theme
        ? document.documentElement.dataset.theme === "dark"
        : matchMedia("(prefers-color-scheme: dark)").matches;
      const nowy = ciemny ? "light" : "dark";
      document.documentElement.dataset.theme = nowy;
      try { localStorage.setItem("pdfogarniam.motyw", nowy); } catch (e) { /* tryb prywatny */ }
    });
  }

  // ---------------------------------------------------------------- menu na telefonie
  const btnMenu = $("#btn-menu");
  const menu = $("#menu");
  if (btnMenu && menu) {
    const ustaw = (otwarte) => {
      menu.classList.toggle("otwarte", otwarte);
      btnMenu.setAttribute("aria-expanded", String(otwarte));
      btnMenu.setAttribute("aria-label", otwarte ? "Zamknij menu" : "Otwórz menu");
    };
    btnMenu.addEventListener("click", (e) => { e.stopPropagation(); ustaw(!menu.classList.contains("otwarte")); });
    menu.addEventListener("click", (e) => { if (e.target.closest("a")) ustaw(false); });
    document.addEventListener("click", (e) => { if (!menu.contains(e.target)) ustaw(false); });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && menu.classList.contains("otwarte")) { ustaw(false); btnMenu.focus(); }
    });
  }

  // ---------------------------------------------------------------- urządzenie
  const ua = navigator.userAgent;
  const apple = /iPhone|iPad|iPod/i.test(ua) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(ua));
  const urzadzenie = /Android/i.test(ua) ? "android" : apple ? "iphone" : /Macintosh|Mac OS X/.test(ua) ? "mac" : "windows";
  document.documentElement.dataset.urzadzenie = urzadzenie;

  // ---------------------------------------------------------------- pobieranie
  const okno = $("#okno-pobierz");
  if (!okno) return;
  const zgodaRegulamin = $("#zgoda-regulamin");
  const zgodaPolityka = $("#zgoda-polityka");
  const linki = [...document.querySelectorAll("[data-plik]")];

  function odswiez() {
    const ok = zgodaRegulamin.checked && zgodaPolityka.checked;
    for (const a of linki) {
      a.setAttribute("aria-disabled", ok ? "false" : "true");
      a.tabIndex = ok ? 0 : -1;
    }
    $("#podpowiedz-zgody").hidden = ok;
  }

  function otworz() {
    zgodaRegulamin.checked = false;
    zgodaPolityka.checked = false;
    // na Androidzie pierwszy jest APK, na komputerze instalator Windows; Apple: informacja „wkrótce”
    $("#pliki").classList.toggle("android-pierwszy", urzadzenie === "android");
    $("#blok-apple").hidden = !(urzadzenie === "iphone" || urzadzenie === "mac");
    odswiez();
    if (typeof okno.showModal === "function") okno.showModal(); else okno.setAttribute("open", "");
  }

  for (const b of document.querySelectorAll("[data-pobierz]")) b.addEventListener("click", otworz);
  zgodaRegulamin.addEventListener("change", odswiez);
  zgodaPolityka.addEventListener("change", odswiez);
  $("#btn-zamknij").addEventListener("click", () => okno.close());
  okno.addEventListener("click", (e) => { if (e.target === okno) okno.close(); });
  for (const a of linki) {
    a.addEventListener("click", (e) => {
      if (a.getAttribute("aria-disabled") === "true") { e.preventDefault(); return; }
      setTimeout(() => okno.close(), 400);
    });
  }

  const wyslij = $("#btn-wyslij-link");
  if (wyslij) {
    wyslij.addEventListener("click", async () => {
      const dane = { title: "pdfogarniam", text: "pdfogarniam — edytor PDF z lokalnym AI:", url: location.origin + "/" };
      try {
        if (navigator.share) { await navigator.share(dane); return; }
        await navigator.clipboard.writeText(dane.url);
        wyslij.textContent = "Skopiowano link";
      } catch (e) { /* anulowane udostępnianie */ }
    });
  }

  // nazwy, rozmiary i sumy kontrolne plików (plik tworzy narzedzia/wydanie.py)
  // rozmiar tak, jak pokaże go system: Android liczy MB po 1 000 000 B, Windows po 1 048 576 B
  const mb = (b, klucz) => (b / (klucz === "android" ? 1e6 : 1048576)).toLocaleString("pl-PL", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + " MB";
  fetch("pobierz/info.json", { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : null))
    .then((info) => {
      if (!info) return;
      for (const el of document.querySelectorAll("[data-wersja]")) el.textContent = info.wersja;
      for (const klucz of ["windows", "android"]) {
        const p = info[klucz];
        if (!p) continue;
        $(`[data-plik="${klucz}"]`).href = p.url;
        $(`#info-${klucz}`).textContent = `${p.plik} · ${mb(p.rozmiar, klucz)}`;
        $(`#sha-${klucz}`).textContent = p.sha256;
        for (const el of document.querySelectorAll(`[data-rozmiar="${klucz}"]`)) el.textContent = mb(p.rozmiar, klucz);
      }
    })
    .catch(() => {});
})();
