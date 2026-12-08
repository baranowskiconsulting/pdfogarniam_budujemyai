//! Rozpoznawanie mowy na komputerze: whisper.cpp (`whisper-cli.exe`) z wielojęzycznym modelem
//! `small`, w całości na tym komputerze (nagranie nie wychodzi poza komputer).
//! Program i model pobieramy raz, na żądanie, z dwóch stałych adresów https i sprawdzamy
//! ich SHA-256. Na razie tylko Windows x64. Na telefonie mowa działa przez `MowaPlugin.kt`.

#[derive(serde::Serialize, Clone, Debug, Default)]
pub struct StanMowyKomputera {
  /// Program (z bibliotekami) i model leżą w `app_data_dir()/whisper/`.
  pub gotowe: bool,
  pub pobiera: bool,
  /// Bajty pobrane w bieżącym (albo ostatnim) pobieraniu.
  pub pobrano: u64,
  /// Ile bajtów trzeba pobrać w bieżącym (albo ostatnim) pobieraniu.
  pub calosc: u64,
  pub blad: Option<String>,
}

#[cfg(all(not(windows), mobile))]
const NIEDOSTEPNE: &str = "Na telefonie mowa działa przez rozpoznawanie mowy w telefonie.";
#[cfg(all(not(windows), not(mobile)))]
const NIEDOSTEPNE: &str = "Na tym systemie rozpoznawanie mowy dojdzie później.";

/// Czy rozpoznawanie mowy jest pobrane i czy trwa pobieranie (z postępem).
#[tauri::command]
pub async fn mowa_komputer_stan(app: tauri::AppHandle) -> StanMowyKomputera {
  #[cfg(windows)]
  {
    whisper::stan(&app)
  }
  #[cfg(not(windows))]
  {
    let _ = app;
    StanMowyKomputera { blad: Some(NIEDOSTEPNE.into()), ..Default::default() }
  }
}

/// Zaczyna pobieranie w tle (postęp w `mowa_komputer_stan`). Gdy pobieranie już trwa, nic nie robi.
#[tauri::command]
pub async fn mowa_komputer_pobierz(app: tauri::AppHandle) -> Result<(), String> {
  #[cfg(windows)]
  {
    whisper::zacznij_pobieranie(&app)
  }
  #[cfg(not(windows))]
  {
    let _ = app;
    Err(NIEDOSTEPNE.into())
  }
}

/// Tekst z nagrania WAV (16 kHz, mono, 16 bitów). Bajty najlepiej wysłać jako surowe ciało:
/// `invoke('mowa_komputer_rozpoznaj', bajty)` (Uint8Array). Działa też `{ wav: Array.from(bajty) }`.
#[tauri::command]
pub async fn mowa_komputer_rozpoznaj(app: tauri::AppHandle, request: tauri::ipc::Request<'_>) -> Result<String, String> {
  let wav = wav_z_zapytania(request.body())?;
  #[cfg(windows)]
  {
    let s = whisper::sciezki(&app)?;
    whisper::rozpoznaj(&s, wav).await
  }
  #[cfg(not(windows))]
  {
    let _ = (app, wav);
    Err(NIEDOSTEPNE.into())
  }
}

/// Bajty nagrania: surowe ciało zapytania albo pole `wav` (tablica liczb) w JSON.
fn wav_z_zapytania(cialo: &tauri::ipc::InvokeBody) -> Result<Vec<u8>, String> {
  match cialo {
    tauri::ipc::InvokeBody::Raw(b) => Ok(b.clone()),
    tauri::ipc::InvokeBody::Json(v) => match v.get("wav") {
      Some(w) => serde_json::from_value(w.clone()).map_err(|_| "Nagranie ma zły format (oczekuję bajtów WAV).".to_string()),
      None => Err("Brak nagrania do rozpoznania.".into()),
    },
  }
}

// ───────────────────────────── whisper.cpp (Windows) ─────────────────────────────

#[cfg(windows)]
pub(crate) mod whisper {
  use super::StanMowyKomputera;
  use sha2::{Digest, Sha256};
  use std::path::{Path, PathBuf};
  use std::process::Stdio;
  use std::sync::Mutex;
  use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
  use std::time::Duration;
  use tauri::Manager;
  use tokio::io::AsyncWriteExt;

  pub(super) struct Plik {
    adres: &'static str,
    sha256: &'static str,
    rozmiar: u64,
  }

  /// whisper.cpp b5907, wersja na procesor (bez karty graficznej) dla Windows x64.
  pub(super) const PROGRAM: Plik = Plik {
    adres: "https://github.com/ggml-org/whisper.cpp/releases/download/b5907/whisper-bin-x64.zip",
    sha256: "ecca07b277d943e9b9f4712856a144b857271a6b333104e511e1988e80db582b",
    rozmiar: 9_168_428,
  };

  /// Wielojęzyczny model `small` (zna polski).
  pub(super) const MODEL: Plik = Plik {
    adres: "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.bin",
    sha256: "1be3a9b2063867b937e64e2ec7483364a79917e157fa98c5d94b5c1fffea987b",
    rozmiar: 487_601_967,
  };

  /// Jedyne pliki wyjmowane z archiwum (leżą obok siebie w `Release/`). Biblioteki `ggml-cpu-*`
  /// to warianty pod różne procesory: ggml wybiera najlepszy przy starcie.
  pub(super) const PLIKI_PROGRAMU: &[&str] = &[
    "whisper-cli.exe",
    "whisper.dll",
    "ggml.dll",
    "ggml-base.dll",
    "ggml-cpu-alderlake.dll",
    "ggml-cpu-cannonlake.dll",
    "ggml-cpu-cascadelake.dll",
    "ggml-cpu-haswell.dll",
    "ggml-cpu-icelake.dll",
    "ggml-cpu-sandybridge.dll",
    "ggml-cpu-skylakex.dll",
    "ggml-cpu-sse42.dll",
    "ggml-cpu-x64.dll",
  ];

  /// Biblioteki Microsoft Visual C++, których potrzebuje whisper.cpp (nie ma ich w archiwum).
  const BIBLIOTEKI_VC: &[&str] = &["msvcp140.dll", "vcruntime140.dll", "vcruntime140_1.dll", "vcomp140.dll"];

  const BRAK: &str = "Rozpoznawanie mowy nie jest pobrane. Pobierz je najpierw (ok. 500 MB, jednorazowo).";
  const BRAK_VC: &str = "Brakuje bibliotek Microsoft Visual C++ potrzebnych do rozpoznawania mowy. Zainstaluj „Microsoft Visual C++ Redistributable 2015–2022 (x64)” ze strony Microsoftu i spróbuj ponownie.";
  const LIMIT_ROZPOZNAWANIA: Duration = Duration::from_secs(120);
  /// Ok. 9 minut nagrania 16 kHz mono 16 bitów; dłuższe i tak nie zmieści się w limicie czasu.
  const MAKS_WAV: usize = 32 * 1024 * 1024;
  /// Kod wyjścia Windows, gdy brakuje biblioteki DLL (STATUS_DLL_NOT_FOUND).
  const BRAK_DLL: i32 = 0xC000_0135_u32 as i32;

  // ── stan pobierania (jeden na całą aplikację) ──

  struct Pobieranie {
    trwa: AtomicBool,
    pobrano: AtomicU64,
    calosc: AtomicU64,
    blad: Mutex<Option<String>>,
  }

  static POBIERANIE: Pobieranie = Pobieranie {
    trwa: AtomicBool::new(false),
    pobrano: AtomicU64::new(0),
    calosc: AtomicU64::new(0),
    blad: Mutex::new(None),
  };

  // ── ścieżki ──

  pub(crate) struct Sciezki {
    katalog: PathBuf,
    bin: PathBuf,
    program: PathBuf,
    model: PathBuf,
  }

  impl Sciezki {
    pub(crate) fn w(katalog: PathBuf) -> Self {
      let bin = katalog.join("bin");
      Sciezki { program: bin.join("whisper-cli.exe"), model: katalog.join("ggml-small.bin"), bin, katalog }
    }

    fn program_gotowy(&self) -> bool {
      PLIKI_PROGRAMU.iter().all(|n| self.bin.join(n).is_file())
    }

    /// Model trafia pod ostateczną nazwę dopiero po sprawdzeniu sumy, więc wystarczy rozmiar.
    fn model_gotowy(&self) -> bool {
      std::fs::metadata(&self.model).is_ok_and(|m| m.is_file() && m.len() == MODEL.rozmiar)
    }

    pub(crate) fn gotowe(&self) -> bool {
      self.program_gotowy() && self.model_gotowy()
    }
  }

  pub(super) fn sciezki(app: &tauri::AppHandle) -> Result<Sciezki, String> {
    let d = app.path().app_data_dir().map_err(|e| format!("Nie znalazłem katalogu danych aplikacji: {e}"))?;
    Ok(Sciezki::w(d.join("whisper")))
  }

  fn brak_bibliotek_vc() -> bool {
    let Some(system) = std::env::var_os("SystemRoot").map(PathBuf::from) else {
      return false; // nie wiemy, więc nie straszymy
    };
    let s32 = system.join("System32");
    BIBLIOTEKI_VC.iter().any(|n| !s32.join(n).is_file())
  }

  pub(super) fn stan(app: &tauri::AppHandle) -> StanMowyKomputera {
    let mut st = StanMowyKomputera {
      pobiera: POBIERANIE.trwa.load(Ordering::SeqCst),
      pobrano: POBIERANIE.pobrano.load(Ordering::SeqCst),
      calosc: POBIERANIE.calosc.load(Ordering::SeqCst),
      blad: POBIERANIE.blad.lock().unwrap().clone(),
      ..Default::default()
    };
    match sciezki(app) {
      Ok(s) => st.gotowe = !st.pobiera && s.gotowe(),
      Err(e) => st.blad = Some(e),
    }
    if st.blad.is_none() && !st.pobiera && brak_bibliotek_vc() {
      st.blad = Some(BRAK_VC.into());
    }
    st
  }

  pub(super) fn zacznij_pobieranie(app: &tauri::AppHandle) -> Result<(), String> {
    let s = sciezki(app)?;
    if POBIERANIE.trwa.swap(true, Ordering::SeqCst) {
      return Ok(()); // już trwa
    }
    *POBIERANIE.blad.lock().unwrap() = None;
    tauri::async_runtime::spawn(async move {
      let wynik = pobierz_wszystko(&s).await;
      *POBIERANIE.blad.lock().unwrap() = wynik.err();
      POBIERANIE.trwa.store(false, Ordering::SeqCst);
    });
    Ok(())
  }

  // ── pobieranie ──

  fn klient() -> Result<reqwest::Client, String> {
    // Tylko https, także po przekierowaniach (GitHub i Hugging Face odsyłają do swoich serwerów plików).
    let przekierowania = reqwest::redirect::Policy::custom(|a| {
      if a.previous().len() >= 10 {
        a.error("za dużo przekierowań")
      } else if a.url().scheme() != "https" {
        a.error("przekierowanie poza https")
      } else {
        a.follow()
      }
    });
    reqwest::Client::builder()
      .https_only(true)
      .redirect(przekierowania)
      .connect_timeout(Duration::from_secs(20))
      .read_timeout(Duration::from_secs(60))
      .user_agent(concat!("pdfogarniam/", env!("CARGO_PKG_VERSION")))
      .build()
      .map_err(|e| format!("Nie udało się przygotować pobierania: {e}"))
  }

  fn blad_sieci(e: reqwest::Error) -> String {
    if e.is_timeout() {
      "Pobieranie stanęło (brak danych przez minutę). Sprawdź internet i spróbuj ponownie.".into()
    } else if e.is_connect() {
      "Nie udało się połączyć z serwerem. Sprawdź internet i spróbuj ponownie.".into()
    } else {
      format!("Błąd pobierania: {e}")
    }
  }

  fn hex(bajty: &[u8]) -> String {
    bajty.iter().map(|b| format!("{b:02x}")).collect()
  }

  /// Pobiera plik strumieniowo do `cel` (bez trzymania go w pamięci) i sprawdza SHA-256.
  /// Przy każdym błędzie `cel` jest usuwany.
  async fn pobierz(k: &reqwest::Client, plik: &Plik, cel: &Path) -> Result<(), String> {
    let wynik = async {
      let mut odp = k.get(plik.adres).send().await.map_err(blad_sieci)?;
      if !odp.status().is_success() {
        return Err(format!("Serwer z plikami odpowiedział kodem {}. Spróbuj później.", odp.status()));
      }
      let mut f = tokio::fs::File::create(cel).await.map_err(|e| format!("Nie udało się zapisać pliku: {e}"))?;
      let mut skrot = Sha256::new();
      let mut ile: u64 = 0;
      while let Some(kawalek) = odp.chunk().await.map_err(blad_sieci)? {
        ile += kawalek.len() as u64;
        if ile > plik.rozmiar {
          return Err("Pobierany plik jest większy, niż powinien. Przerwałem pobieranie.".into());
        }
        skrot.update(&kawalek);
        f.write_all(&kawalek).await.map_err(|e| format!("Nie udało się zapisać pliku (brak miejsca na dysku?): {e}"))?;
        POBIERANIE.pobrano.fetch_add(kawalek.len() as u64, Ordering::SeqCst);
      }
      f.flush().await.map_err(|e| format!("Nie udało się zapisać pliku: {e}"))?;
      f.sync_all().await.map_err(|e| format!("Nie udało się zapisać pliku: {e}"))?;
      if hex(&skrot.finalize()) != plik.sha256 {
        return Err("Pobrany plik jest uszkodzony albo podmieniony (suma SHA-256 się nie zgadza). Usunąłem go, spróbuj ponownie.".into());
      }
      Ok(())
    }
    .await;
    if wynik.is_err() {
      let _ = tokio::fs::remove_file(cel).await;
    }
    wynik
  }

  /// Pobiera to, czego brakuje: najpierw program (mały), potem model.
  pub(crate) async fn pobierz_wszystko(s: &Sciezki) -> Result<(), String> {
    let program = !s.program_gotowy();
    let model = !s.model_gotowy();
    POBIERANIE.pobrano.store(0, Ordering::SeqCst);
    POBIERANIE.calosc.store(
      if program { PROGRAM.rozmiar } else { 0 } + if model { MODEL.rozmiar } else { 0 },
      Ordering::SeqCst,
    );
    if !program && !model {
      return Ok(());
    }
    tokio::fs::create_dir_all(&s.katalog).await.map_err(|e| format!("Nie udało się utworzyć katalogu: {e}"))?;
    let k = klient()?;

    if program {
      let zip = s.katalog.join("whisper-bin-x64.zip.part");
      pobierz(&k, &PROGRAM, &zip).await?;
      let (z, bin) = (zip.clone(), s.bin.clone());
      let wynik = tokio::task::spawn_blocking(move || rozpakuj(&z, &bin, PLIKI_PROGRAMU))
        .await
        .map_err(|e| format!("Rozpakowywanie przerwane: {e}"))
        .and_then(|w| w);
      let _ = tokio::fs::remove_file(&zip).await;
      wynik?;
    }

    if model {
      let czesc = s.katalog.join("ggml-small.bin.part");
      pobierz(&k, &MODEL, &czesc).await?;
      let _ = tokio::fs::remove_file(&s.model).await; // np. stary, niepełny plik
      tokio::fs::rename(&czesc, &s.model).await.map_err(|e| format!("Nie udało się zapisać modelu: {e}"))?;
    }
    Ok(())
  }

  /// Wyjmuje z archiwum tylko pliki z listy `potrzebne`, i tylko te, które leżą obok `whisper-cli.exe`,
  /// płasko do `bin` (bez podkatalogów z archiwum: ścieżki w rodzaju `../` nie mają jak wyjść poza `bin`).
  /// Najpierw do `bin.part`, potem podmiana całego katalogu.
  pub(crate) fn rozpakuj(zip: &Path, bin: &Path, potrzebne: &[&str]) -> Result<(), String> {
    let blad = |e: &dyn std::fmt::Display| format!("Nie udało się rozpakować programu: {e}");
    let plik = std::fs::File::open(zip).map_err(|e| blad(&e))?;
    let mut archiwum = zip::ZipArchive::new(plik).map_err(|e| blad(&e))?;

    // Katalog w archiwum, w którym leży whisper-cli.exe (w b5907: `Release/`).
    let katalog_programu = (0..archiwum.len())
      .filter_map(|i| archiwum.by_index(i).ok()?.enclosed_name())
      .find(|p| p.file_name().is_some_and(|n| n.eq_ignore_ascii_case(potrzebne[0])))
      .map(|p| p.parent().map(Path::to_path_buf).unwrap_or_default())
      .ok_or_else(|| blad(&"w archiwum nie ma whisper-cli.exe"))?;

    let tymczasowy = bin.with_extension("part");
    let _ = std::fs::remove_dir_all(&tymczasowy);
    std::fs::create_dir_all(&tymczasowy).map_err(|e| blad(&e))?;
    let wynik = (|| {
      for i in 0..archiwum.len() {
        let mut wpis = archiwum.by_index(i).map_err(|e| blad(&e))?;
        if !wpis.is_file() {
          continue;
        }
        // `enclosed_name` odrzuca ścieżki bezwzględne i wychodzące poza archiwum (zip-slip).
        let Some(sciezka) = wpis.enclosed_name() else { continue };
        if sciezka.parent().map(Path::to_path_buf).unwrap_or_default() != katalog_programu {
          continue;
        }
        let Some(nazwa) = sciezka.file_name().and_then(|n| n.to_str()).map(str::to_string) else { continue };
        if !potrzebne.iter().any(|p| p.eq_ignore_ascii_case(&nazwa)) {
          continue;
        }
        let mut wy = std::fs::File::create(tymczasowy.join(&nazwa)).map_err(|e| blad(&e))?;
        std::io::copy(&mut wpis, &mut wy).map_err(|e| blad(&e))?;
      }
      if let Some(brak) = potrzebne.iter().find(|n| !tymczasowy.join(n).is_file()) {
        return Err(blad(&format!("w archiwum brakuje pliku {brak}")));
      }
      let _ = std::fs::remove_dir_all(bin);
      std::fs::rename(&tymczasowy, bin).map_err(|e| blad(&e))
    })();
    if wynik.is_err() {
      let _ = std::fs::remove_dir_all(&tymczasowy);
    }
    wynik
  }

  // ── rozpoznawanie ──

  /// Tekst z wyjścia `whisper-cli -nt -np`: linie bez pustych i bez znaczników w rodzaju `[BLANK_AUDIO]`.
  pub(crate) fn tekst_z_wyjscia(wyjscie: &str) -> String {
    wyjscie
      .lines()
      .map(str::trim)
      .filter(|l| !l.is_empty() && !(l.starts_with('[') && l.ends_with(']')))
      .collect::<Vec<_>>()
      .join(" ")
  }

  fn plik_tymczasowy() -> Result<PathBuf, String> {
    let k = std::env::temp_dir().join("pdfogarniam-mowa");
    std::fs::create_dir_all(&k).map_err(|e| format!("Nie udało się utworzyć katalogu tymczasowego: {e}"))?;
    let znacznik = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
    Ok(k.join(format!("{}-{znacznik}.wav", std::process::id())))
  }

  fn koncowka(t: &str, maks: usize) -> String {
    let t = t.trim();
    let n = t.chars().count();
    if n <= maks { t.to_string() } else { format!("…{}", t.chars().skip(n - maks).collect::<String>()) }
  }

  pub(crate) async fn rozpoznaj(s: &Sciezki, wav: Vec<u8>) -> Result<String, String> {
    if POBIERANIE.trwa.load(Ordering::SeqCst) || !s.gotowe() {
      return Err(BRAK.into());
    }
    if wav.len() < 44 || &wav[0..4] != b"RIFF" || &wav[8..12] != b"WAVE" {
      return Err("Nagranie nie jest plikiem WAV.".into());
    }
    if wav.len() > MAKS_WAV {
      return Err("Nagranie jest za długie. Nagraj krótszy fragment (do kilku minut).".into());
    }
    let plik = plik_tymczasowy()?;
    tokio::fs::write(&plik, &wav).await.map_err(|e| format!("Nie udało się zapisać nagrania: {e}"))?;
    let wynik = uruchom(s, &plik).await;
    let _ = tokio::fs::remove_file(&plik).await;
    wynik
  }

  async fn uruchom(s: &Sciezki, wav: &Path) -> Result<String, String> {
    let watki = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(4).min(8);
    let mut c = tokio::process::Command::new(&s.program);
    c.current_dir(&s.bin)
      .arg("-m")
      .arg(&s.model)
      .arg("-f")
      .arg(wav)
      .args(["-l", "pl", "-nt", "-np", "-t", &watki.to_string()])
      .stdin(Stdio::null())
      .stdout(Stdio::piped())
      .stderr(Stdio::piped())
      .kill_on_drop(true);
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    c.creation_flags(CREATE_NO_WINDOW);
    // Po przekroczeniu czasu przyszłość jest porzucana, a `kill_on_drop` zabija proces.
    let w = tokio::time::timeout(LIMIT_ROZPOZNAWANIA, c.output())
      .await
      .map_err(|_| "Rozpoznawanie mowy nie skończyło się w ciągu 2 minut. Nagraj krótszy fragment.".to_string())?
      .map_err(|e| format!("Nie udało się uruchomić rozpoznawania mowy: {e}"))?;
    if !w.status.success() {
      if w.status.code() == Some(BRAK_DLL) {
        return Err(BRAK_VC.into());
      }
      let opis = String::from_utf8_lossy(if w.stderr.is_empty() { &w.stdout } else { &w.stderr }).into_owned();
      return Err(format!("Rozpoznawanie mowy zgłosiło błąd ({}): {}", w.status, koncowka(&opis, 300)));
    }
    let tekst = tekst_z_wyjscia(&String::from_utf8_lossy(&w.stdout));
    if tekst.is_empty() {
      return Err("Nie rozpoznałem żadnych słów. Spróbuj mówić wyraźniej albo bliżej mikrofonu.".into());
    }
    Ok(tekst)
  }
}

#[cfg(all(test, windows))]
mod testy {
  use super::whisper::*;
  use std::io::Write;

  #[test]
  fn tekst_z_wyjscia_whispera() {
    assert_eq!(tekst_z_wyjscia(" Dzień dobry.\n\n  Jak się masz?\r\n"), "Dzień dobry. Jak się masz?");
    assert_eq!(tekst_z_wyjscia("[BLANK_AUDIO]\n"), "");
  }

  #[test]
  fn wav_z_ciala() {
    use tauri::ipc::InvokeBody;
    assert_eq!(super::wav_z_zapytania(&InvokeBody::Raw(vec![1, 2, 3])).unwrap(), vec![1, 2, 3]);
    let json = InvokeBody::Json(serde_json::json!({ "wav": [82, 73, 70, 70] }));
    assert_eq!(super::wav_z_zapytania(&json).unwrap(), b"RIFF".to_vec());
    assert!(super::wav_z_zapytania(&InvokeBody::Json(serde_json::json!({ "wav": [300] }))).is_err());
    assert!(super::wav_z_zapytania(&InvokeBody::Json(serde_json::json!({}))).is_err());
  }

  /// Rozpakowanie bierze tylko pliki z listy, tylko z katalogu programu, i nie wychodzi poza `bin`.
  #[test]
  fn rozpakowanie_bez_zip_slip() {
    let dir = std::env::temp_dir().join(format!("pdfogarniam-test-zip-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    let zip_sciezka = dir.join("a.zip");
    {
      let mut z = zip::ZipWriter::new(std::fs::File::create(&zip_sciezka).unwrap());
      let o = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored);
      for (n, t) in [
        ("Release/whisper-cli.exe", "exe"),
        ("Release/whisper.dll", "dll"),
        ("Release/SDL2.dll", "niepotrzebny"),
        ("Release/inny.exe", "niepotrzebny"),
        ("Release/sub/whisper.dll", "z podkatalogu"),
        ("../whisper.dll", "zip-slip"),
        ("../../zly.dll", "zip-slip"),
      ] {
        z.start_file(n, o).unwrap();
        z.write_all(t.as_bytes()).unwrap();
      }
      z.finish().unwrap();
    }
    let bin = dir.join("w").join("bin");
    rozpakuj(&zip_sciezka, &bin, &["whisper-cli.exe", "whisper.dll"]).unwrap();
    let mut pliki: Vec<String> =
      std::fs::read_dir(&bin).unwrap().map(|e| e.unwrap().file_name().to_string_lossy().into_owned()).collect();
    pliki.sort();
    assert_eq!(pliki, ["whisper-cli.exe", "whisper.dll"]);
    assert_eq!(std::fs::read_to_string(bin.join("whisper.dll")).unwrap(), "dll");
    assert!(!dir.join("w").join("whisper.dll").exists() && !dir.join("zly.dll").exists());
    // brak wymaganego pliku = błąd, a stary `bin` zostaje
    assert!(rozpakuj(&zip_sciezka, &bin, &["whisper-cli.exe", "ggml.dll"]).is_err());
    assert!(bin.join("whisper-cli.exe").is_file() && !bin.with_extension("part").exists());
    let _ = std::fs::remove_dir_all(&dir);
  }

  /// Prawdziwe pobranie i rozpoznanie:
  /// `PDFOGARNIAM_WHISPER=<katalog whisper> PDFOGARNIAM_WAV=<plik.wav> cargo test proba_mowy -- --ignored --nocapture`
  #[test]
  #[ignore]
  fn proba_mowy() {
    let katalog = std::env::var("PDFOGARNIAM_WHISPER").expect("ustaw PDFOGARNIAM_WHISPER");
    let wav = std::fs::read(std::env::var("PDFOGARNIAM_WAV").expect("ustaw PDFOGARNIAM_WAV")).unwrap();
    tauri::async_runtime::block_on(async {
      let s = Sciezki::w(katalog.into());
      let t = std::time::Instant::now();
      pobierz_wszystko(&s).await.unwrap();
      println!("pobieranie: {:.1} s, gotowe: {}", t.elapsed().as_secs_f64(), s.gotowe());
      for proba in 1..=2 {
        let t = std::time::Instant::now();
        let tekst = rozpoznaj(&s, wav.clone()).await;
        println!("rozpoznanie {proba}: {:.2} s → {tekst:?}", t.elapsed().as_secs_f64());
        assert!(tekst.is_ok());
      }
    });
  }
}
