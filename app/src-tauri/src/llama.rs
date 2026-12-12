//! Model AI wbudowany w aplikację na komputerze: Gemma 4 E4B przez llama.cpp (`llama-server.exe`),
//! bez Ollamy. Program i model pobieramy raz, na żądanie użytkownika, ze stałych adresów https
//! (GitHub ggml-org, Hugging Face ggml-org) i sprawdzamy ich SHA-256 — jak rozpoznawanie mowy.
//!
//! Silnik startuje przy pierwszym pytaniu i słucha tylko na `127.0.0.1`, na losowym porcie, z losowym
//! kluczem: inne programy na komputerze nie mogą z niego korzystać. Proces siedzi w obiekcie zadania
//! Windows z „zabij przy zamknięciu”, więc znika razem z aplikacją (także po awarii), a po 10 minutach
//! bezczynności sam się zatrzymuje i zwalnia pamięć karty graficznej. Na razie tylko Windows x64.

use crate::ai::OdpowiedzAi;

#[derive(serde::Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct StanWbudowanego {
  /// Program i model leżą w `app_data_dir()/llama/`.
  pub gotowy: bool,
  pub pobiera: bool,
  pub pobrano: u64,
  pub calosc: u64,
  pub blad: Option<String>,
  /// Ile bajtów trzeba pobrać (do okna potwierdzenia przed pobraniem).
  pub do_pobrania: u64,
  /// Wolne miejsce na dysku z danymi aplikacji.
  pub wolne_miejsce: Option<u64>,
  /// Silnik działa w tle (po pierwszym pytaniu).
  pub dziala: bool,
  /// Silnik liczy na karcie graficznej (`Some(false)`: na procesorze; `None`: jeszcze nie wiadomo).
  pub karta: Option<bool>,
}

#[cfg(not(windows))]
const NIEDOSTEPNE: &str = "Model w aplikacji jest na razie tylko na Windows. Użyj Ollamy.";

#[tauri::command]
pub async fn ai_wbudowany_stan(app: tauri::AppHandle) -> StanWbudowanego {
  #[cfg(windows)]
  {
    win::stan(&app).await
  }
  #[cfg(not(windows))]
  {
    let _ = app;
    StanWbudowanego { blad: Some(NIEDOSTEPNE.into()), ..Default::default() }
  }
}

/// Zaczyna pobieranie w tle (postęp w `ai_wbudowany_stan`). Woła je tylko przycisk po potwierdzeniu.
#[tauri::command]
pub async fn ai_wbudowany_pobierz(app: tauri::AppHandle) -> Result<(), String> {
  #[cfg(windows)]
  {
    win::zacznij_pobieranie(&app)
  }
  #[cfg(not(windows))]
  {
    let _ = app;
    Err(NIEDOSTEPNE.into())
  }
}

/// Zatrzymuje silnik i usuwa program z modelem (zwalnia ok. 4,6 GB).
#[tauri::command]
pub async fn ai_wbudowany_usun(app: tauri::AppHandle) -> Result<(), String> {
  #[cfg(windows)]
  {
    win::usun(&app).await
  }
  #[cfg(not(windows))]
  {
    let _ = app;
    Err(NIEDOSTEPNE.into())
  }
}

/// Jedno pytanie do modelu wbudowanego (woła `ai_lokalne` z `silnik = "wbudowany"`).
pub async fn zapytaj(
  app: &tauri::AppHandle,
  system: String,
  wiadomosc: String,
  schemat: Option<serde_json::Value>,
  temperatura: f32,
) -> Result<OdpowiedzAi, String> {
  #[cfg(windows)]
  {
    win::zapytaj(app, system, wiadomosc, schemat, temperatura).await
  }
  #[cfg(not(windows))]
  {
    let _ = (app, system, wiadomosc, schemat, temperatura);
    Err(NIEDOSTEPNE.into())
  }
}

// ───────────────────────────── Windows ─────────────────────────────

#[cfg(windows)]
mod win {
  use super::StanWbudowanego;
  use crate::ai::OdpowiedzAi;
  use crate::pobieranie::{Plik, Postep, brak_bibliotek_vc, klient, pobierz, rozpakuj, wolne_miejsce};
  use serde_json::{Value, json};
  use std::path::PathBuf;
  use std::process::Stdio;
  use std::sync::atomic::Ordering;
  use std::time::{Duration, Instant};
  use tauri::Manager;

  /// llama.cpp b13171 (11.12.2026), wersja Vulkan: karty NVIDIA, AMD i Intel, a bez karty procesor.
  const PROGRAM: Plik = Plik {
    adres: "https://github.com/ggml-org/llama.cpp/releases/download/b13171/llama-b13171-bin-win-vulkan-x64.zip",
    sha256: "71436f810fce3195ce5f90603184cc14da31f5401c60d1624ef8c723ff74a0cd",
    rozmiar: 39_010_051,
  };

  /// Gemma 4 E4B, kwantyzacja Q4_0 od ggml-org (Apache 2.0), przypięta do jednej wersji repozytorium.
  /// Pomiar 12.12 (100 polskich poleceń, schemat v1): bez „myślenia” 95% (89–98%), 1,4 s; z nim 98%, 2,0 s.
  const MODEL: Plik = Plik {
    adres: "https://huggingface.co/ggml-org/gemma-4-E4B-it-GGUF/resolve/8903cb408c7df39cde2ed15fac397e6d7be92951/gemma-4-E4B-it-Q4_0.gguf",
    sha256: "a555b900214b477d8880e7832e0b8925e139b0159640036b09fe472b6f2097f2",
    rozmiar: 4_590_807_392,
  };

  /// Pliki wyjmowane z archiwum (sprawdzone: bez `mtmd.dll` i `libomp.dll` serwer nie startuje).
  const PLIKI_PROGRAMU: &[&str] = &[
    "llama-server.exe",
    "llama-server-impl.dll",
    "llama.dll",
    "llama-common.dll",
    "mtmd.dll",
    "libomp.dll",
    "ggml.dll",
    "ggml-base.dll",
    "ggml-vulkan.dll",
    "ggml-cpu-alderlake.dll",
    "ggml-cpu-cannonlake.dll",
    "ggml-cpu-cascadelake.dll",
    "ggml-cpu-cooperlake.dll",
    "ggml-cpu-haswell.dll",
    "ggml-cpu-icelake.dll",
    "ggml-cpu-ivybridge.dll",
    "ggml-cpu-piledriver.dll",
    "ggml-cpu-sandybridge.dll",
    "ggml-cpu-sapphirerapids.dll",
    "ggml-cpu-skylakex.dll",
    "ggml-cpu-sse42.dll",
    "ggml-cpu-x64.dll",
    "ggml-cpu-zen4.dll",
  ];

  /// Zapas miejsca ponad rozmiar pobrania (rozpakowanie, pliki tymczasowe).
  const ZAPAS: u64 = 500 * 1024 * 1024;
  /// Kontekst jak dla Ollamy w `silnik-ai.ts` (16384 tokeny).
  const KONTEKST: &str = "16384";
  const LIMIT_STARTU: Duration = Duration::from_secs(180);
  const LIMIT_ODPOWIEDZI: Duration = Duration::from_secs(300);
  const BEZCZYNNOSC: Duration = Duration::from_secs(10 * 60);
  const BRAK: &str = "Model w aplikacji nie jest pobrany. Pobierz go w ⚙ AI (jeden przycisk).";
  const BRAK_VC: &str = "Brakuje bibliotek Microsoft Visual C++ potrzebnych modelowi. Zainstaluj „Microsoft Visual C++ Redistributable 2015–2022 (x64)” ze strony Microsoftu i spróbuj ponownie.";

  static POBIERANIE: Postep = Postep::nowy();

  struct Sciezki {
    katalog: PathBuf,
    bin: PathBuf,
    program: PathBuf,
    model: PathBuf,
  }

  impl Sciezki {
    fn program_gotowy(&self) -> bool {
      PLIKI_PROGRAMU.iter().all(|n| self.bin.join(n).is_file())
    }
    /// Model trafia pod ostateczną nazwę dopiero po sprawdzeniu sumy, więc wystarczy rozmiar.
    fn model_gotowy(&self) -> bool {
      std::fs::metadata(&self.model).is_ok_and(|m| m.is_file() && m.len() == MODEL.rozmiar)
    }
    fn gotowe(&self) -> bool {
      self.program_gotowy() && self.model_gotowy()
    }
    fn do_pobrania(&self) -> u64 {
      (if self.program_gotowy() { 0 } else { PROGRAM.rozmiar }) + if self.model_gotowy() { 0 } else { MODEL.rozmiar }
    }
  }

  fn sciezki(app: &tauri::AppHandle) -> Result<Sciezki, String> {
    let d = app.path().app_data_dir().map_err(|e| format!("Nie znalazłem katalogu danych aplikacji: {e}"))?;
    let katalog = d.join("llama");
    let bin = katalog.join("bin");
    Ok(Sciezki { program: bin.join("llama-server.exe"), model: katalog.join("gemma-4-E4B-it-Q4_0.gguf"), bin, katalog })
  }

  // ── silnik w tle ──

  struct Silnik {
    proces: tokio::process::Child,
    port: u16,
    klucz: String,
    karta: bool,
    ostatnio: Instant,
  }

  static SILNIK: tokio::sync::Mutex<Option<Silnik>> = tokio::sync::Mutex::const_new(None);
  /// Ostatnio znany sposób liczenia (do stanu w ⚙ AI także po zatrzymaniu silnika).
  static KARTA: std::sync::Mutex<Option<bool>> = std::sync::Mutex::new(None);

  /// Obiekt zadania Windows: procesy w nim giną, gdy aplikacja się zamyka (uchwyt zamyka system).
  fn zadanie() -> Option<windows::Win32::Foundation::HANDLE> {
    use std::sync::OnceLock;
    use windows::Win32::System::JobObjects::{
      CreateJobObjectW, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
      JobObjectExtendedLimitInformation, SetInformationJobObject,
    };
    static ZADANIE: OnceLock<Option<isize>> = OnceLock::new();
    let h = ZADANIE.get_or_init(|| unsafe {
      let h = CreateJobObjectW(None, windows::core::PCWSTR::null()).ok()?;
      let mut info = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
      info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
      SetInformationJobObject(
        h,
        JobObjectExtendedLimitInformation,
        &info as *const _ as *const core::ffi::c_void,
        size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
      )
      .ok()?;
      Some(h.0 as isize)
    });
    h.map(|h| windows::Win32::Foundation::HANDLE(h as *mut core::ffi::c_void))
  }

  fn losowy_klucz() -> String {
    use windows::Win32::Security::Cryptography::{BCRYPT_USE_SYSTEM_PREFERRED_RNG, BCryptGenRandom};
    let mut b = [0u8; 24];
    let _ = unsafe { BCryptGenRandom(None, &mut b, BCRYPT_USE_SYSTEM_PREFERRED_RNG) };
    b.iter().map(|x| format!("{x:02x}")).collect()
  }

  fn wolny_port() -> Result<u16, String> {
    let l = std::net::TcpListener::bind("127.0.0.1:0").map_err(|e| format!("Brak wolnego portu: {e}"))?;
    l.local_addr().map(|a| a.port()).map_err(|e| e.to_string())
  }

  fn polecenie(s: &Sciezki) -> tokio::process::Command {
    let mut c = tokio::process::Command::new(&s.program);
    c.current_dir(&s.bin).stdin(Stdio::null()).kill_on_drop(true);
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    c.creation_flags(CREATE_NO_WINDOW);
    c
  }

  /// Czy llama.cpp widzi kartę graficzną (Vulkan). Bez karty od razu liczymy na procesorze.
  async fn jest_karta(s: &Sciezki) -> bool {
    if std::env::var_os("PDFOGARNIAM_LLAMA_CPU").is_some() && cfg!(debug_assertions) {
      return false; // próba procesora w wersji deweloperskiej
    }
    let mut c = polecenie(s);
    c.arg("--list-devices").stdout(Stdio::piped()).stderr(Stdio::piped());
    match tokio::time::timeout(Duration::from_secs(30), c.output()).await {
      Ok(Ok(w)) => {
        let t = format!("{}{}", String::from_utf8_lossy(&w.stdout), String::from_utf8_lossy(&w.stderr));
        t.lines().any(|l| l.trim_start().starts_with("Vulkan"))
      }
      _ => false,
    }
  }

  async fn uruchom(s: &Sciezki, karta: bool) -> Result<Silnik, String> {
    let port = wolny_port()?;
    let klucz = losowy_klucz();
    let dziennik = std::fs::File::create(s.katalog.join("silnik.log")).ok();
    let mut c = polecenie(s);
    c.arg("-m")
      .arg(&s.model)
      .args(["--host", "127.0.0.1", "--port", &port.to_string(), "--api-key", &klucz])
      .args(["-c", KONTEKST, "--parallel", "1", "--jinja", "--no-webui"])
      // bez „myślenia” Gemmy 4: czat i AI GO odpowiadają kilka razy szybciej (pomiar: 95% zamiast 98%)
      .args(["--reasoning", "off"])
      .args(["-ngl", if karta { "99" } else { "0" }]);
    match dziennik.and_then(|f| f.try_clone().ok().map(|g| (f, g))) {
      Some((a, b)) => c.stdout(a).stderr(b),
      None => c.stdout(Stdio::null()).stderr(Stdio::null()),
    };
    let mut proces = c.spawn().map_err(|e| format!("Nie udało się uruchomić modelu: {e}"))?;
    if let (Some(z), Some(h)) = (zadanie(), proces.raw_handle()) {
      let _ = unsafe {
        windows::Win32::System::JobObjects::AssignProcessToJobObject(z, windows::Win32::Foundation::HANDLE(h))
      };
    }
    // czekamy, aż model się wczyta (/health odpowiada 200)
    let k = reqwest::Client::builder()
      .no_proxy()
      .redirect(reqwest::redirect::Policy::none())
      .timeout(Duration::from_secs(5))
      .build()
      .map_err(|e| e.to_string())?;
    let start = Instant::now();
    loop {
      if let Ok(Some(st)) = proces.try_wait() {
        return Err(format!("Model zakończył się przy starcie ({st})."));
      }
      if let Ok(o) = k.get(format!("http://127.0.0.1:{port}/health")).send().await
        && o.status().is_success()
      {
        break;
      }
      if start.elapsed() > LIMIT_STARTU {
        let _ = proces.kill().await;
        return Err("Model nie wczytał się w ciągu 3 minut.".into());
      }
      tokio::time::sleep(Duration::from_millis(500)).await;
    }
    Ok(Silnik { proces, port, klucz, karta, ostatnio: Instant::now() })
  }

  /// Port i klucz działającego silnika; uruchamia go, gdy trzeba (najpierw z kartą, potem procesor).
  async fn silnik(s: &Sciezki) -> Result<(u16, String), String> {
    let mut g = SILNIK.lock().await;
    if let Some(sil) = g.as_mut() {
      if matches!(sil.proces.try_wait(), Ok(None)) {
        sil.ostatnio = Instant::now();
        return Ok((sil.port, sil.klucz.clone()));
      }
      *g = None; // proces się zakończył
    }
    let karta = jest_karta(s).await;
    let sil = match uruchom(s, karta).await {
      Ok(x) => x,
      Err(e) if karta => {
        log::warn!("model z kartą nie wystartował ({e}), próbuję na procesorze");
        uruchom(s, false).await?
      }
      Err(e) => return Err(e),
    };
    *KARTA.lock().unwrap() = Some(sil.karta);
    let wynik = (sil.port, sil.klucz.clone());
    *g = Some(sil);
    pilnuj_bezczynnosci();
    Ok(wynik)
  }

  /// Raz na aplikację: co minutę zatrzymuje silnik po 10 minutach bez pytań.
  fn pilnuj_bezczynnosci() {
    use std::sync::atomic::AtomicBool;
    static URUCHOMIONE: AtomicBool = AtomicBool::new(false);
    if URUCHOMIONE.swap(true, Ordering::SeqCst) {
      return;
    }
    tauri::async_runtime::spawn(async {
      loop {
        tokio::time::sleep(Duration::from_secs(60)).await;
        let mut g = SILNIK.lock().await;
        if g.as_ref().is_some_and(|s| s.ostatnio.elapsed() > BEZCZYNNOSC)
          && let Some(mut s) = g.take()
        {
          let _ = s.proces.kill().await;
        }
      }
    });
  }

  async fn zatrzymaj() {
    if let Some(mut s) = SILNIK.lock().await.take() {
      let _ = s.proces.kill().await;
      let _ = s.proces.wait().await;
    }
  }

  // ── polecenia ──

  pub(super) async fn stan(app: &tauri::AppHandle) -> StanWbudowanego {
    let mut st = StanWbudowanego {
      pobiera: POBIERANIE.trwa(),
      pobrano: POBIERANIE.pobrano.load(Ordering::SeqCst),
      calosc: POBIERANIE.calosc.load(Ordering::SeqCst),
      blad: POBIERANIE.blad.lock().unwrap().clone(),
      karta: *KARTA.lock().unwrap(),
      ..Default::default()
    };
    match sciezki(app) {
      Ok(s) => {
        st.gotowy = !st.pobiera && s.gotowe();
        st.do_pobrania = s.do_pobrania();
        st.wolne_miejsce = wolne_miejsce(&s.katalog);
      }
      Err(e) => st.blad = Some(e),
    }
    st.dziala = SILNIK.lock().await.as_mut().is_some_and(|s| matches!(s.proces.try_wait(), Ok(None)));
    if st.blad.is_none() && !st.pobiera && brak_bibliotek_vc() {
      st.blad = Some(BRAK_VC.into());
    }
    st
  }

  pub(super) fn zacznij_pobieranie(app: &tauri::AppHandle) -> Result<(), String> {
    let s = sciezki(app)?;
    let potrzeba = s.do_pobrania();
    if potrzeba == 0 {
      return Ok(());
    }
    if let Some(wolne) = wolne_miejsce(&s.katalog)
      && wolne < potrzeba + ZAPAS
    {
      return Err(format!(
        "Za mało miejsca na dysku: potrzeba ok. {:.1} GB, wolne {:.1} GB.",
        (potrzeba + ZAPAS) as f64 / 1e9,
        wolne as f64 / 1e9
      ));
    }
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

  async fn pobierz_wszystko(s: &Sciezki) -> Result<(), String> {
    let program = !s.program_gotowy();
    let model = !s.model_gotowy();
    POBIERANIE.pobrano.store(0, Ordering::SeqCst);
    POBIERANIE.calosc.store(s.do_pobrania(), Ordering::SeqCst);
    tokio::fs::create_dir_all(&s.katalog).await.map_err(|e| format!("Nie udało się utworzyć katalogu: {e}"))?;
    let k = klient()?;
    if program {
      let zip = s.katalog.join("llama.zip.part");
      pobierz(&k, &PROGRAM, &zip, &POBIERANIE).await?;
      let (z, bin) = (zip.clone(), s.bin.clone());
      let wynik = tokio::task::spawn_blocking(move || rozpakuj(&z, &bin, PLIKI_PROGRAMU))
        .await
        .map_err(|e| format!("Rozpakowywanie przerwane: {e}"))
        .and_then(|w| w);
      let _ = tokio::fs::remove_file(&zip).await;
      wynik?;
    }
    if model {
      let czesc = s.model.with_extension("gguf.part");
      pobierz(&k, &MODEL, &czesc, &POBIERANIE).await?;
      let _ = tokio::fs::remove_file(&s.model).await;
      tokio::fs::rename(&czesc, &s.model).await.map_err(|e| format!("Nie udało się zapisać modelu: {e}"))?;
    }
    Ok(())
  }

  pub(super) async fn usun(app: &tauri::AppHandle) -> Result<(), String> {
    if POBIERANIE.trwa() {
      return Err("Poczekaj, aż skończy się pobieranie.".into());
    }
    zatrzymaj().await;
    let s = sciezki(app)?;
    // chwila na zwolnienie plików przez zakończony proces
    for proba in 0..5 {
      match tokio::fs::remove_dir_all(&s.katalog).await {
        Ok(()) => break,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => break,
        Err(e) if proba == 4 => return Err(format!("Nie udało się usunąć modelu: {e}")),
        Err(_) => tokio::time::sleep(Duration::from_millis(400)).await,
      }
    }
    *KARTA.lock().unwrap() = None;
    Ok(())
  }

  pub(super) async fn zapytaj(
    app: &tauri::AppHandle,
    system: String,
    wiadomosc: String,
    schemat: Option<Value>,
    temperatura: f32,
  ) -> Result<OdpowiedzAi, String> {
    let s = sciezki(app)?;
    if POBIERANIE.trwa() || !s.gotowe() {
      return Err(BRAK.into());
    }
    let t0 = Instant::now();
    let (port, klucz) = silnik(&s).await?;
    let mut cialo = json!({
      "messages": [ { "role": "system", "content": system }, { "role": "user", "content": wiadomosc } ],
      "temperature": temperatura,
    });
    if let Some(sch) = schemat {
      cialo["response_format"] = json!({ "type": "json_schema", "json_schema": { "name": "odpowiedz", "schema": sch } });
    }
    let k = reqwest::Client::builder()
      .no_proxy()
      .redirect(reqwest::redirect::Policy::none())
      .timeout(LIMIT_ODPOWIEDZI)
      .build()
      .map_err(|e| e.to_string())?;
    let odp = k
      .post(format!("http://127.0.0.1:{port}/v1/chat/completions"))
      .bearer_auth(&klucz)
      .json(&cialo)
      .send()
      .await
      .map_err(|e| {
        if e.is_timeout() {
          "Model nie odpowiedział w ciągu 5 minut. Spróbuj krótszego tekstu.".to_string()
        } else {
          format!("Błąd połączenia z modelem: {e}")
        }
      })?;
    let status = odp.status();
    let tresc: Value = odp.json().await.map_err(|e| format!("Model zwrócił nieczytelną odpowiedź: {e}"))?;
    if !status.is_success() {
      let opis = tresc.pointer("/error/message").and_then(Value::as_str).unwrap_or("bez opisu");
      return Err(format!("Model zgłosił błąd ({status}): {opis}"));
    }
    if let Some(sil) = SILNIK.lock().await.as_mut() {
      sil.ostatnio = Instant::now();
    }
    let tekst = tresc.pointer("/choices/0/message/content").and_then(Value::as_str).unwrap_or("").trim().to_string();
    Ok(OdpowiedzAi { tekst, sekundy: t0.elapsed().as_secs_f64() })
  }
}
