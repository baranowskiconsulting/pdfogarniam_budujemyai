//! Wspólne pobieranie dużych plików (rozpoznawanie mowy, model AI na komputerze): tylko https,
//! strumieniowo na dysk, z limitem rozmiaru i kontrolą SHA-256, oraz bezpieczne rozpakowanie
//! wybranych plików z archiwum programu. Tylko Windows.

use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::time::Duration;
use tokio::io::AsyncWriteExt;

/// Plik pod stałym adresem, ze znaną sumą i rozmiarem.
pub(crate) struct Plik {
  pub adres: &'static str,
  pub sha256: &'static str,
  pub rozmiar: u64,
}

/// Stan jednego pobierania (jeden na rodzaj pliku w całej aplikacji).
pub(crate) struct Postep {
  pub trwa: AtomicBool,
  pub pobrano: AtomicU64,
  pub calosc: AtomicU64,
  pub blad: Mutex<Option<String>>,
}

impl Postep {
  pub const fn nowy() -> Self {
    Postep { trwa: AtomicBool::new(false), pobrano: AtomicU64::new(0), calosc: AtomicU64::new(0), blad: Mutex::new(None) }
  }

  pub fn trwa(&self) -> bool {
    self.trwa.load(Ordering::SeqCst)
  }
}

/// Biblioteki Microsoft Visual C++, których potrzebują programy z ggml-org (nie ma ich w archiwach).
const BIBLIOTEKI_VC: &[&str] = &["msvcp140.dll", "vcruntime140.dll", "vcruntime140_1.dll", "vcomp140.dll"];

pub(crate) fn brak_bibliotek_vc() -> bool {
  let Some(system) = std::env::var_os("SystemRoot").map(PathBuf::from) else {
    return false; // nie wiemy, więc nie straszymy
  };
  let s32 = system.join("System32");
  BIBLIOTEKI_VC.iter().any(|n| !s32.join(n).is_file())
}

pub(crate) fn klient() -> Result<reqwest::Client, String> {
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
pub(crate) async fn pobierz(k: &reqwest::Client, plik: &Plik, cel: &Path, postep: &Postep) -> Result<(), String> {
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
      postep.pobrano.fetch_add(kawalek.len() as u64, Ordering::SeqCst);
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

/// Wyjmuje z archiwum tylko pliki z listy `potrzebne`, i tylko te, które leżą obok pierwszego z nich
/// (programu), płasko do `bin` (bez podkatalogów z archiwum: ścieżki w rodzaju `../` nie mają jak
/// wyjść poza `bin`). Najpierw do `bin.part`, potem podmiana całego katalogu.
pub(crate) fn rozpakuj(zip: &Path, bin: &Path, potrzebne: &[&str]) -> Result<(), String> {
  let blad = |e: &dyn std::fmt::Display| format!("Nie udało się rozpakować programu: {e}");
  let plik = std::fs::File::open(zip).map_err(|e| blad(&e))?;
  let mut archiwum = zip::ZipArchive::new(plik).map_err(|e| blad(&e))?;

  // Katalog w archiwum, w którym leży program (pierwszy plik z listy).
  let katalog_programu = (0..archiwum.len())
    .filter_map(|i| archiwum.by_index(i).ok()?.enclosed_name())
    .find(|p| p.file_name().is_some_and(|n| n.eq_ignore_ascii_case(potrzebne[0])))
    .map(|p| p.parent().map(Path::to_path_buf).unwrap_or_default())
    .ok_or_else(|| blad(&format!("w archiwum nie ma {}", potrzebne[0])))?;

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

/// Wolne miejsce na dysku, na którym leży `katalog` (albo jego najbliższy istniejący przodek).
pub(crate) fn wolne_miejsce(katalog: &Path) -> Option<u64> {
  use windows::Win32::Storage::FileSystem::GetDiskFreeSpaceExW;
  use windows::core::PCWSTR;
  let mut k = katalog.to_path_buf();
  while !k.exists() {
    k = k.parent()?.to_path_buf();
  }
  let w: Vec<u16> = k.as_os_str().to_string_lossy().encode_utf16().chain(std::iter::once(0)).collect();
  let mut wolne = 0u64;
  unsafe { GetDiskFreeSpaceExW(PCWSTR(w.as_ptr()), Some(&mut wolne), None, None) }.ok()?;
  Some(wolne)
}
