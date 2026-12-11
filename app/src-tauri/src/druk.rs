//! Drukowanie.
//!
//! **Windows:** systemowe okno drukowania (wybór drukarki, kopie), a potem drukarka dostaje
//! rozdzielczość 600 albo 1200 dpi (`DEVMODE.dmPrintQuality`). Strony rysuje ten sam silnik PDF,
//! który pokazuje je na ekranie (z dopisanym tekstem i komentarzami), w rozdzielczości, którą
//! drukarka faktycznie przyjęła, i wysyła je **pasami** (`druk_pas`), żeby 1200 dpi nie zajęło
//! całej pamięci (strona A4 w 1200 dpi to ok. 560 MB w całości).
//!
//! **Android:** PDF trafia do systemowego drukowania Androida (`DrukPlugin.kt`) razem ze wskazówką
//! rozdzielczości; drukarkę i resztę ustawień wybiera się w oknie systemu.

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InfoDruku {
  /// rozdzielczość, którą drukarka przyjęła (może być niższa niż prośba)
  dpi_x: i32,
  dpi_y: i32,
  /// cała kartka w punktach drukarki
  kartka_szer: i32,
  kartka_wys: i32,
  /// margines, którego drukarka nie zadrukuje (początek obszaru rysowania na kartce)
  margines_x: i32,
  margines_y: i32,
  drukarka: String,
}

fn naglowek(request: &tauri::ipc::Request<'_>, nazwa: &str) -> Result<String, String> {
  let w = request
    .headers()
    .get(nazwa)
    .ok_or_else(|| format!("brak nagłówka {nazwa}"))?
    .to_str()
    .map_err(|_| format!("zły nagłówek {nazwa}"))?;
  Ok(w.to_string())
}

fn liczba(request: &tauri::ipc::Request<'_>, nazwa: &str) -> Result<i32, String> {
  naglowek(request, nazwa)?.parse::<i32>().map_err(|_| format!("zły nagłówek {nazwa}"))
}

/// Nagłówki HTTP przenoszą tylko ASCII: nazwa pliku przychodzi zakodowana jak w adresie (`%C5%BC`).
fn odkoduj(t: &str) -> String {
  let b = t.as_bytes();
  let mut wynik = Vec::with_capacity(b.len());
  let mut i = 0;
  while i < b.len() {
    if b[i] == b'%' && i + 2 < b.len() {
      let cyfra = |c: u8| (c as char).to_digit(16);
      if let (Some(a), Some(c)) = (cyfra(b[i + 1]), cyfra(b[i + 2])) {
        wynik.push((a * 16 + c) as u8);
        i += 3;
        continue;
      }
    }
    wynik.push(b[i]);
    i += 1;
  }
  String::from_utf8_lossy(&wynik).into_owned()
}

/// Bajty z ciała zapytania. Na komputerze przychodzą surowe; WebView Androida przesyła ciało jako
/// JSON, więc tam JS wysyła `{ "dane": "<base64>" }` (ok. 3 razy mniej niż tablica liczb).
fn bajty(request: &tauri::ipc::Request<'_>) -> Result<Vec<u8>, String> {
  use base64::Engine;
  match request.body() {
    tauri::ipc::InvokeBody::Raw(b) => Ok(b.clone()),
    tauri::ipc::InvokeBody::Json(v) => {
      let tekst = v.get("dane").and_then(|d| d.as_str()).ok_or("Brak pliku do druku.")?;
      base64::engine::general_purpose::STANDARD
        .decode(tekst)
        .map_err(|_| "Plik do druku ma zły format.".to_string())
    }
  }
}

// ───────────────────────────── Windows ─────────────────────────────

#[cfg(windows)]
mod win {
  use super::InfoDruku;
  use std::sync::Mutex;
  use windows::Win32::Foundation::{GlobalFree, HGLOBAL, HWND};
  use windows::Win32::Graphics::Gdi::{
    CreateDCW, DIB_RGB_COLORS, DM_PRINTQUALITY, DM_YRESOLUTION, DEVMODEW, DeleteDC, GetDeviceCaps, HALFTONE, HDC,
    LOGPIXELSX, LOGPIXELSY, PHYSICALHEIGHT, PHYSICALOFFSETX, PHYSICALOFFSETY, PHYSICALWIDTH, SRCCOPY, SetStretchBltMode,
    StretchDIBits, BITMAPINFO, BITMAPINFOHEADER, BI_RGB,
  };
  use windows::Win32::Storage::Xps::{AbortDoc, DOCINFOW, EndDoc, EndPage, StartDocW, StartPage};
  use windows::Win32::System::Memory::{GlobalLock, GlobalUnlock};
  use windows::Win32::UI::Controls::Dialogs::{
    DEVNAMES, PD_NOPAGENUMS, PD_NOSELECTION, PD_USEDEVMODECOPIESANDCOLLATE, PRINTDLGW, PrintDlgW,
  };
  use windows::core::PCWSTR;

  /// Otwarte zadanie drukowania: kontekst drukarki (HDC jako liczba, żeby przechodził między wątkami).
  struct Zadanie {
    hdc: isize,
    strona_otwarta: bool,
  }
  static ZADANIE: Mutex<Option<Zadanie>> = Mutex::new(None);

  fn hdc(z: &Zadanie) -> HDC {
    HDC(z.hdc as *mut core::ffi::c_void)
  }

  /// Okno drukowania Windows → kontekst drukarki z rozdzielczością `dpi` → początek dokumentu.
  /// `None`: użytkownik anulował okno.
  pub fn rozpocznij(okno: isize, nazwa: &str, dpi: i16) -> Result<Option<InfoDruku>, String> {
    anuluj(); // pozostałość po przerwanym druku
    #[cfg(debug_assertions)]
    if let Ok(t) = std::env::var("PDFOGARNIAM_DRUK_TEST") {
      return test_bez_okna(&t, nazwa, dpi).map(Some);
    }
    let mut pd = PRINTDLGW {
      lStructSize: size_of::<PRINTDLGW>() as u32,
      hwndOwner: HWND(okno as *mut core::ffi::c_void),
      Flags: PD_NOPAGENUMS | PD_NOSELECTION | PD_USEDEVMODECOPIESANDCOLLATE,
      nCopies: 1,
      ..Default::default()
    };
    // okno modalne: wywołanie bez async działa w wątku głównym aplikacji
    if !unsafe { PrintDlgW(&mut pd) }.as_bool() {
      zwolnij(pd.hDevMode, pd.hDevNames);
      return Ok(None);
    }
    let wynik = z_okna(&pd, nazwa, dpi);
    zwolnij(pd.hDevMode, pd.hDevNames);
    wynik.map(Some)
  }

  fn zwolnij(a: HGLOBAL, b: HGLOBAL) {
    unsafe {
      if !a.is_invalid() {
        let _ = GlobalFree(Some(a));
      }
      if !b.is_invalid() {
        let _ = GlobalFree(Some(b));
      }
    }
  }

  /// Drukarka i jej ustawienia wybrane w oknie systemu.
  fn z_okna(pd: &PRINTDLGW, nazwa: &str, dpi: i16) -> Result<InfoDruku, String> {
    if pd.hDevNames.is_invalid() || pd.hDevMode.is_invalid() {
      return Err("System nie podał ustawień drukarki.".into());
    }
    unsafe {
      // nazwa drukarki z DEVNAMES (przesunięcia w znakach UTF-16 od początku struktury)
      let dn = GlobalLock(pd.hDevNames) as *const DEVNAMES;
      if dn.is_null() {
        return Err("System nie podał nazwy drukarki.".into());
      }
      let urzadzenie = (dn as *const u16).add((*dn).wDeviceOffset as usize);
      let mut dl = 0;
      while *urzadzenie.add(dl) != 0 {
        dl += 1;
      }
      let drukarka = String::from_utf16_lossy(std::slice::from_raw_parts(urzadzenie, dl));
      let _ = GlobalUnlock(pd.hDevNames);
      let dm = GlobalLock(pd.hDevMode) as *mut DEVMODEW;
      if dm.is_null() {
        return Err("System nie podał ustawień drukarki.".into());
      }
      let wynik = utworz_dc(&drukarka, dm, nazwa, dpi, None);
      let _ = GlobalUnlock(pd.hDevMode);
      wynik
    }
  }

  /// Tylko wersja deweloperska: `PDFOGARNIAM_DRUK_TEST="Microsoft Print to PDF|C:\\ścieżka\\wynik.pdf"`
  /// drukuje bez okna systemu prosto do pliku, żeby sprawdzić cały druk automatycznie.
  #[cfg(debug_assertions)]
  fn test_bez_okna(t: &str, nazwa: &str, dpi: i16) -> Result<InfoDruku, String> {
    use windows::Win32::Graphics::Gdi::DM_OUT_BUFFER;
    use windows::Win32::Graphics::Printing::{ClosePrinter, DocumentPropertiesW, OpenPrinterW, PRINTER_HANDLE};
    let (drukarka, plik) = t.split_once('|').ok_or("PDFOGARNIAM_DRUK_TEST: drukarka|plik")?;
    let drukarka_w: Vec<u16> = drukarka.encode_utf16().chain(std::iter::once(0)).collect();
    unsafe {
      let mut h = PRINTER_HANDLE::default();
      OpenPrinterW(PCWSTR(drukarka_w.as_ptr()), &mut h, None).map_err(|e| e.to_string())?;
      let rozmiar = DocumentPropertiesW(None, h, PCWSTR(drukarka_w.as_ptr()), None, None, 0);
      let mut bufor = vec![0u8; rozmiar.max(0) as usize + 64];
      let dm = bufor.as_mut_ptr() as *mut DEVMODEW;
      let ok = DocumentPropertiesW(None, h, PCWSTR(drukarka_w.as_ptr()), Some(dm), None, DM_OUT_BUFFER.0);
      let _ = ClosePrinter(h);
      if ok < 0 {
        return Err("DocumentPropertiesW nie podało ustawień".into());
      }
      utworz_dc(drukarka, dm, nazwa, dpi, Some(plik))
    }
  }

  /// Kontekst drukarki z rozdzielczością `dpi` i początek dokumentu (`wyjscie`: druk do pliku).
  unsafe fn utworz_dc(drukarka: &str, dm: *mut DEVMODEW, nazwa: &str, dpi: i16, wyjscie: Option<&str>) -> Result<InfoDruku, String> {
    unsafe {
      let urzadzenie_w: Vec<u16> = drukarka.encode_utf16().chain(std::iter::once(0)).collect();
      // ustawienia wybrane w oknie + nasza rozdzielczość
      (*dm).dmFields |= DM_PRINTQUALITY | DM_YRESOLUTION;
      (*dm).Anonymous1.Anonymous1.dmPrintQuality = dpi;
      (*dm).dmYResolution = dpi;
      let dc = CreateDCW(PCWSTR::null(), PCWSTR(urzadzenie_w.as_ptr()), PCWSTR::null(), Some(dm));
      if dc.is_invalid() {
        return Err(format!("Nie udało się połączyć z drukarką „{drukarka}”."));
      }
      let drukarka = drukarka.to_string();

      let nazwa_w: Vec<u16> = nazwa.encode_utf16().chain(std::iter::once(0)).collect();
      let wyjscie_w: Option<Vec<u16>> = wyjscie.map(|w| w.encode_utf16().chain(std::iter::once(0)).collect());
      let di = DOCINFOW {
        cbSize: size_of::<DOCINFOW>() as i32,
        lpszDocName: PCWSTR(nazwa_w.as_ptr()),
        lpszOutput: wyjscie_w.as_ref().map_or(PCWSTR::null(), |w| PCWSTR(w.as_ptr())),
        ..Default::default()
      };
      if StartDocW(dc, &di) <= 0 {
        let _ = DeleteDC(dc);
        return Err(format!("Drukarka „{drukarka}” nie przyjęła dokumentu (może jest wyłączona albo anulowano zapis do pliku)."));
      }
      SetStretchBltMode(dc, HALFTONE);
      let info = InfoDruku {
        dpi_x: GetDeviceCaps(Some(dc), LOGPIXELSX),
        dpi_y: GetDeviceCaps(Some(dc), LOGPIXELSY),
        kartka_szer: GetDeviceCaps(Some(dc), PHYSICALWIDTH),
        kartka_wys: GetDeviceCaps(Some(dc), PHYSICALHEIGHT),
        margines_x: GetDeviceCaps(Some(dc), PHYSICALOFFSETX),
        margines_y: GetDeviceCaps(Some(dc), PHYSICALOFFSETY),
        drukarka,
      };
      *ZADANIE.lock().unwrap() = Some(Zadanie { hdc: dc.0 as isize, strona_otwarta: false });
      Ok(info)
    }
  }

  pub fn strona() -> Result<(), String> {
    let mut g = ZADANIE.lock().unwrap();
    let z = g.as_mut().ok_or("Nie rozpoczęto drukowania.")?;
    if unsafe { StartPage(hdc(z)) } <= 0 {
      return Err("Drukarka nie przyjęła nowej strony.".into());
    }
    z.strona_otwarta = true;
    Ok(())
  }

  /// Pas strony (plik BMP z silnika PDF) w miejsce `x, y` o rozmiarze `w × h` punktów drukarki.
  pub fn pas(bmp: &[u8], x: i32, y: i32, w: i32, h: i32) -> Result<(), String> {
    let (szer, wys, piksele) = na_bgr24(bmp)?;
    // nagłówek zwykłego obrazu 24-bitowego, od góry do dołu (ujemna wysokość)
    let mut info = BITMAPINFO::default();
    info.bmiHeader = BITMAPINFOHEADER {
      biSize: size_of::<BITMAPINFOHEADER>() as u32,
      biWidth: szer,
      biHeight: -wys,
      biPlanes: 1,
      biBitCount: 24,
      biCompression: BI_RGB.0,
      ..Default::default()
    };
    let g = ZADANIE.lock().unwrap();
    let z = g.as_ref().ok_or("Nie rozpoczęto drukowania.")?;
    let r = unsafe {
      StretchDIBits(
        hdc(z),
        x,
        y,
        w,
        h,
        0,
        0,
        szer,
        wys,
        Some(piksele.as_ptr() as *const core::ffi::c_void),
        &info,
        DIB_RGB_COLORS,
        SRCCOPY,
      )
    };
    if r == 0 {
      return Err("Drukarka nie przyjęła fragmentu strony (brak pamięci w sterowniku?).".into());
    }
    Ok(())
  }

  /// BMP z silnika PDF (32 bity, kolejność bajtów RGBA w polach bitowych) → wiersze BGR 24-bitowe
  /// wyrównane do 4 bajtów: format, który przyjmuje każdy sterownik drukarki.
  fn na_bgr24(bmp: &[u8]) -> Result<(i32, i32, Vec<u8>), String> {
    let u32le = |i: usize| u32::from_le_bytes([bmp[i], bmp[i + 1], bmp[i + 2], bmp[i + 3]]);
    if bmp.len() < 54 || &bmp[0..2] != b"BM" {
      return Err("Pas strony ma zły format (oczekuję BMP).".into());
    }
    let poczatek = u32le(10) as usize;
    let rozmiar_naglowka = u32le(14) as usize;
    let szer = u32le(18) as i32;
    let wys_pole = u32le(22) as i32;
    let bity = u16::from_le_bytes([bmp[28], bmp[29]]);
    let kompresja = u32le(30);
    if szer <= 0 || wys_pole == 0 || bity != 32 || !(kompresja == 0 || kompresja == 3) {
      return Err(format!("Nieobsługiwany obraz strony ({bity} bitów, kompresja {kompresja})."));
    }
    let wys = wys_pole.abs();
    // maski kolorów: po nagłówku 40-bajtowym (BI_BITFIELDS) albo w nagłówku V4/V5
    let (m_r, m_g, m_b) = if kompresja == 3 && bmp.len() >= 14 + 40 + 12 {
      let p = 14 + if rozmiar_naglowka >= 52 { 40 } else { rozmiar_naglowka };
      (u32le(p), u32le(p + 4), u32le(p + 8))
    } else {
      (0x00ff_0000, 0x0000_ff00, 0x0000_00ff)
    };
    let przes = |m: u32| -> Result<u32, String> {
      if m.count_ones() == 8 && m.trailing_zeros() % 8 == 0 { Ok(m.trailing_zeros() / 8) } else { Err("Nieobsługiwane maski kolorów.".into()) }
    };
    let (ir, ig, ib) = (przes(m_r)? as usize, przes(m_g)? as usize, przes(m_b)? as usize);
    let (s, w) = (szer as usize, wys as usize);
    if bmp.len() < poczatek + s * w * 4 {
      return Err("Pas strony jest uszkodzony.".into());
    }
    let wiersz = (s * 3 + 3) & !3;
    let mut out = vec![0u8; wiersz * w];
    for r in 0..w {
      // obraz od góry: wiersz r źródła to wiersz r wyniku; od dołu: odwrotnie
      let zrodlo_r = if wys_pole < 0 { r } else { w - 1 - r };
      let zr = &bmp[poczatek + zrodlo_r * s * 4..poczatek + (zrodlo_r + 1) * s * 4];
      let cel = &mut out[r * wiersz..r * wiersz + s * 3];
      for (px, c) in zr.chunks_exact(4).zip(cel.chunks_exact_mut(3)) {
        c[0] = px[ib];
        c[1] = px[ig];
        c[2] = px[ir];
      }
    }
    Ok((szer, wys, out))
  }

  pub fn strona_koniec() -> Result<(), String> {
    let mut g = ZADANIE.lock().unwrap();
    let z = g.as_mut().ok_or("Nie rozpoczęto drukowania.")?;
    z.strona_otwarta = false;
    if unsafe { EndPage(hdc(z)) } <= 0 {
      return Err("Drukarka nie przyjęła końca strony.".into());
    }
    Ok(())
  }

  pub fn zakoncz() -> Result<(), String> {
    let z = ZADANIE.lock().unwrap().take().ok_or("Nie rozpoczęto drukowania.")?;
    let ok = unsafe {
      if z.strona_otwarta {
        EndPage(hdc(&z));
      }
      let ok = EndDoc(hdc(&z)) > 0;
      let _ = DeleteDC(hdc(&z));
      ok
    };
    if ok { Ok(()) } else { Err("Drukarka nie przyjęła końca dokumentu.".into()) }
  }

  pub fn anuluj() {
    if let Some(z) = ZADANIE.lock().unwrap().take() {
      unsafe {
        AbortDoc(hdc(&z));
        let _ = DeleteDC(hdc(&z));
      }
    }
  }
}

// ───────────────────────────── polecenia ─────────────────────────────

#[cfg_attr(windows, allow(dead_code))]
const TYLKO_WINDOWS: &str = "Drukowanie tą drogą jest dostępne na Windows.";

/// Bez `async`: Tauri wykonuje je w wątku głównym, a tam musi działać modalne okno drukowania.
#[tauri::command]
pub fn druk_rozpocznij(window: tauri::WebviewWindow, nazwa: String, dpi: i16) -> Result<Option<InfoDruku>, String> {
  #[cfg(windows)]
  {
    let okno = window.hwnd().map_err(|e| e.to_string())?.0 as isize;
    let dpi = if dpi >= 1200 { 1200 } else { 600 };
    win::rozpocznij(okno, &nazwa, dpi)
  }
  #[cfg(not(windows))]
  {
    let _ = (window, nazwa, dpi);
    Err(TYLKO_WINDOWS.into())
  }
}

#[tauri::command]
pub async fn druk_strona() -> Result<(), String> {
  #[cfg(windows)]
  return win::strona();
  #[cfg(not(windows))]
  Err(TYLKO_WINDOWS.into())
}

#[tauri::command]
pub async fn druk_pas(request: tauri::ipc::Request<'_>) -> Result<(), String> {
  let bmp = bajty(&request)?;
  let (x, y, w, h) = (liczba(&request, "x-x")?, liczba(&request, "x-y")?, liczba(&request, "x-w")?, liczba(&request, "x-h")?);
  #[cfg(windows)]
  return win::pas(&bmp, x, y, w, h);
  #[cfg(not(windows))]
  {
    let _ = (bmp, x, y, w, h);
    Err(TYLKO_WINDOWS.into())
  }
}

#[tauri::command]
pub async fn druk_strona_koniec() -> Result<(), String> {
  #[cfg(windows)]
  return win::strona_koniec();
  #[cfg(not(windows))]
  Err(TYLKO_WINDOWS.into())
}

#[tauri::command]
pub async fn druk_zakoncz() -> Result<(), String> {
  #[cfg(windows)]
  return win::zakoncz();
  #[cfg(not(windows))]
  Err(TYLKO_WINDOWS.into())
}

#[tauri::command]
pub async fn druk_anuluj() -> Result<(), String> {
  #[cfg(windows)]
  win::anuluj();
  Ok(())
}

/// Android: PDF do systemowego drukowania (nagłówki `x-nazwa` zakodowana jak w adresie, `x-dpi`).
#[tauri::command]
pub async fn drukuj_pdf(app: tauri::AppHandle, request: tauri::ipc::Request<'_>) -> Result<(), String> {
  let pdf = bajty(&request)?;
  // na Androidzie nazwa i rozdzielczość jadą w JSON razem z plikiem (nagłówki mogą nie dojść)
  let json = match request.body() {
    tauri::ipc::InvokeBody::Json(v) => Some(v.clone()),
    _ => None,
  };
  let nazwa = json
    .as_ref()
    .and_then(|v| v.get("nazwa")?.as_str().map(str::to_string))
    .or_else(|| naglowek(&request, "x-nazwa").ok().map(|n| odkoduj(&n)))
    .unwrap_or_else(|| "dokument.pdf".into());
  let dpi = json
    .as_ref()
    .and_then(|v| v.get("dpi")?.as_i64())
    .map(|d| d as i32)
    .or_else(|| liczba(&request, "x-dpi").ok())
    .unwrap_or(600);
  #[cfg(target_os = "android")]
  {
    use tauri::Manager;
    let katalog = app.path().app_cache_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&katalog).map_err(|e| e.to_string())?;
    let sciezka = katalog.join("do-druku.pdf");
    std::fs::write(&sciezka, &pdf).map_err(|e| format!("Nie udało się przygotować pliku do druku: {e}"))?;
    let uchwyt = &app.try_state::<crate::AndroidDruk>().ok_or("brak wtyczki druku")?.inner().0;
    uchwyt
      .run_mobile_plugin::<serde_json::Value>(
        "drukuj",
        serde_json::json!({ "sciezka": sciezka.to_string_lossy(), "nazwa": nazwa, "dpi": dpi }),
      )
      .map_err(|e| e.to_string())?;
    Ok(())
  }
  #[cfg(not(target_os = "android"))]
  {
    let _ = (app, pdf, nazwa, dpi);
    Err("Ta droga drukowania jest dla Androida.".into())
  }
}
