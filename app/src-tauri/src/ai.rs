//! AI na komputerze: lokalne modele z Ollamy (tylko 127.0.0.1) i Claude Code (CLI bez narzędzi).
//! Na telefonie te polecenia nie działają: tam model chodzi przez wtyczkę `ModelPlugin.kt`.

#[derive(serde::Serialize, Clone, Debug)]
pub struct OdpowiedzAi {
  pub tekst: String,
  pub sekundy: f64,
}

#[derive(serde::Serialize, Clone, Debug, Default)]
pub struct ClaudeStan {
  /// Claude Code znaleziony i odpowiada na `--version` (nie mówi nic o zalogowaniu).
  pub jest: bool,
  pub sciezka: Option<String>,
  pub wersja: Option<String>,
  pub blad: Option<String>,
}

#[cfg(mobile)]
const TYLKO_KOMPUTER: &str = "Na telefonie ta funkcja działa przez model w telefonie.";

/// Modele zainstalowane w Ollamie na tym komputerze (bez modeli chmurowych).
#[tauri::command]
pub async fn ai_lokalne_modele() -> Result<Vec<String>, String> {
  #[cfg(desktop)]
  {
    ollama::modele().await
  }
  #[cfg(mobile)]
  {
    Err(TYLKO_KOMPUTER.into())
  }
}

/// Jedno pytanie do lokalnego modelu: `silnik = "wbudowany"` — Gemma 4 E4B w aplikacji (`llama.rs`),
/// inaczej Ollama. `schemat` (JSON Schema jako tekst) wymusza odpowiedź w JSON.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn ai_lokalne(
  app: tauri::AppHandle,
  silnik: Option<String>,
  model: String,
  system: String,
  wiadomosc: String,
  schemat: Option<String>,
  temperatura: f32,
  kontekst: Option<u32>,
) -> Result<OdpowiedzAi, String> {
  #[cfg(desktop)]
  {
    if silnik.as_deref() == Some("wbudowany") {
      let schemat = wczytaj_schemat(schemat)?;
      return crate::llama::zapytaj(&app, system, wiadomosc, schemat, temperatura).await;
    }
    ollama::zapytaj(model, system, wiadomosc, schemat, temperatura, kontekst).await
  }
  #[cfg(mobile)]
  {
    let _ = (app, silnik, model, system, wiadomosc, schemat, temperatura, kontekst);
    Err(TYLKO_KOMPUTER.into())
  }
}

/// Czy na komputerze jest Claude Code i w jakiej wersji.
#[tauri::command]
pub async fn ai_claude_stan() -> ClaudeStan {
  #[cfg(desktop)]
  {
    claude::stan().await
  }
  #[cfg(mobile)]
  {
    ClaudeStan { blad: Some(TYLKO_KOMPUTER.into()), ..Default::default() }
  }
}

/// Jedno pytanie do Claude'a przez Claude Code: bez narzędzi, bez projektu, bez zapisu sesji.
/// Z `schematem` zwraca w `tekst` obiekt JSON zgodny ze schematem.
#[tauri::command]
pub async fn ai_claude(
  model: String,
  system: String,
  wiadomosc: String,
  schemat: Option<String>,
) -> Result<OdpowiedzAi, String> {
  #[cfg(desktop)]
  {
    claude::zapytaj(model, system, wiadomosc, schemat).await
  }
  #[cfg(mobile)]
  {
    let _ = (model, system, wiadomosc, schemat);
    Err(TYLKO_KOMPUTER.into())
  }
}

/// Tekst skrócony do `maks` znaków (bez cięcia w środku litery).
#[cfg(desktop)]
fn skroc(t: &str, maks: usize) -> String {
  let t = t.trim();
  match t.char_indices().nth(maks) {
    Some((i, _)) => format!("{}…", &t[..i]),
    None => t.to_string(),
  }
}

/// Schemat odpowiedzi podany przez interfejs: musi być poprawnym obiektem JSON.
#[cfg(desktop)]
fn wczytaj_schemat(schemat: Option<String>) -> Result<Option<serde_json::Value>, String> {
  let Some(s) = schemat.filter(|s| !s.trim().is_empty()) else {
    return Ok(None);
  };
  let v: serde_json::Value =
    serde_json::from_str(&s).map_err(|e| format!("Schemat odpowiedzi nie jest poprawnym JSON-em: {e}"))?;
  if !v.is_object() {
    return Err("Schemat odpowiedzi musi być obiektem JSON.".into());
  }
  Ok(Some(v))
}

// ───────────────────────────── Ollama ─────────────────────────────

#[cfg(desktop)]
mod ollama {
  use super::{OdpowiedzAi, skroc, wczytaj_schemat};
  use serde_json::{Value, json};
  use std::time::{Duration, Instant};

  /// Tylko ten komputer. Przekierowania są wyłączone, więc zapytanie nie trafi na inny adres.
  const ADRES: &str = "http://127.0.0.1:11434";
  const BRAK_OLLAMY: &str = "Nie widzę Ollamy na tym komputerze. Uruchom Ollamę albo zainstaluj ją z ollama.com.";
  const LIMIT_ODPOWIEDZI: Duration = Duration::from_secs(300);
  const LIMIT_LISTY: Duration = Duration::from_secs(10);

  /// Model działający w chmurze Ollamy (np. `gpt-oss:120b-cloud`): tekst wyszedłby poza komputer.
  pub(super) fn w_chmurze_po_nazwie(nazwa: &str) -> bool {
    let n = nazwa.trim().to_ascii_lowercase();
    n.ends_with(":cloud") || n.ends_with("-cloud")
  }

  /// Wpis z `/api/tags` albo odpowiedź `/api/show` modelu zdalnego ma pola `remote_*`.
  fn w_chmurze_po_wpisie(v: &Value) -> bool {
    v.get("remote_host").is_some_and(|x| !x.is_null()) || v.get("remote_model").is_some_and(|x| !x.is_null())
  }

  fn klient(limit: Duration) -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
      .no_proxy()
      .redirect(reqwest::redirect::Policy::none())
      .connect_timeout(Duration::from_secs(3))
      .timeout(limit)
      .build()
      .map_err(|e| format!("Nie udało się przygotować połączenia z Ollamą: {e}"))
  }

  fn blad_polaczenia(e: reqwest::Error) -> String {
    if e.is_connect() {
      BRAK_OLLAMY.into()
    } else if e.is_timeout() {
      "Ollama nie odpowiedziała w ciągu 5 minut. Spróbuj mniejszego modelu albo krótszego tekstu.".into()
    } else {
      format!("Błąd połączenia z Ollamą: {e}")
    }
  }

  /// Komunikat błędu z odpowiedzi Ollamy (`{"error": "..."}`) albo kod HTTP.
  fn opis_bledu(status: reqwest::StatusCode, tresc: &Value) -> String {
    match tresc.get("error").and_then(Value::as_str) {
      Some(e) => skroc(e, 300),
      None => format!("HTTP {status}"),
    }
  }

  pub async fn modele() -> Result<Vec<String>, String> {
    let odp = klient(LIMIT_LISTY)?
      .get(format!("{ADRES}/api/tags"))
      .send()
      .await
      .map_err(blad_polaczenia)?;
    let status = odp.status();
    let tresc: Value = odp.json().await.map_err(|_| BRAK_OLLAMY.to_string())?;
    if !status.is_success() {
      return Err(format!("Ollama zgłosiła błąd: {}", opis_bledu(status, &tresc)));
    }
    let lista = tresc.get("models").and_then(Value::as_array).cloned().unwrap_or_default();
    Ok(
      lista
        .iter()
        .filter(|m| !w_chmurze_po_wpisie(m))
        .filter_map(|m| m.get("name").or_else(|| m.get("model")).and_then(Value::as_str))
        .filter(|n| !n.is_empty() && !w_chmurze_po_nazwie(n))
        .map(str::to_string)
        .collect(),
    )
  }

  pub async fn zapytaj(
    model: String,
    system: String,
    wiadomosc: String,
    schemat: Option<String>,
    temperatura: f32,
    kontekst: Option<u32>,
  ) -> Result<OdpowiedzAi, String> {
    let model = model.trim().to_string();
    if model.is_empty() {
      return Err("Nie wybrano modelu.".into());
    }
    let chmura = || format!("Model „{model}” działa w chmurze, a tu wolno używać tylko modeli na tym komputerze.");
    if w_chmurze_po_nazwie(&model) {
      return Err(chmura());
    }
    let format = wczytaj_schemat(schemat)?;
    let temperatura = if temperatura.is_finite() { temperatura.clamp(0.0, 2.0) } else { 0.7 };
    let start = Instant::now();
    let k = klient(LIMIT_ODPOWIEDZI)?;

    // Opis modelu: czy jest pobrany, czy nie jest zdalny i czy umie „myśleć” (wtedy wyłączamy myślenie).
    let odp = k
      .post(format!("{ADRES}/api/show"))
      .json(&json!({ "model": model }))
      .send()
      .await
      .map_err(blad_polaczenia)?;
    let status = odp.status();
    let opis: Value = odp.json().await.unwrap_or(Value::Null);
    if status == reqwest::StatusCode::NOT_FOUND {
      return Err(format!("W Ollamie nie ma modelu „{model}”. Pobierz go poleceniem: ollama pull {model}"));
    }
    if !status.is_success() {
      return Err(format!("Ollama zgłosiła błąd: {}", opis_bledu(status, &opis)));
    }
    if w_chmurze_po_wpisie(&opis) {
      return Err(chmura());
    }
    let mysli = opis
      .get("capabilities")
      .and_then(Value::as_array)
      .is_some_and(|c| c.iter().any(|x| x.as_str() == Some("thinking")));

    let mut cialo = json!({
      "model": model,
      "stream": false,
      "keep_alive": "10m",
      "messages": [
        { "role": "system", "content": system },
        { "role": "user", "content": wiadomosc },
      ],
      "options": { "temperature": temperatura, "num_ctx": kontekst.unwrap_or(8192) },
    });
    // `think: false` tylko dla modeli z myśleniem: inne mogłyby odrzucić to pole.
    if mysli {
      cialo["think"] = Value::Bool(false);
    }
    if let Some(f) = format {
      cialo["format"] = f;
    }

    let odp = k
      .post(format!("{ADRES}/api/chat"))
      .json(&cialo)
      .send()
      .await
      .map_err(blad_polaczenia)?;
    let status = odp.status();
    let tresc: Value = odp.json().await.map_err(|e| format!("Nieczytelna odpowiedź Ollamy: {e}"))?;
    if !status.is_success() || tresc.get("error").is_some() {
      return Err(format!("Ollama zgłosiła błąd: {}", opis_bledu(status, &tresc)));
    }
    let tekst = tresc
      .pointer("/message/content")
      .and_then(Value::as_str)
      .unwrap_or_default()
      .to_string();
    if tekst.trim().is_empty() {
      return Err(format!("Model „{model}” zwrócił pustą odpowiedź."));
    }
    Ok(OdpowiedzAi { tekst, sekundy: start.elapsed().as_secs_f64() })
  }
}

// ───────────────────────────── Claude Code ─────────────────────────────

#[cfg(desktop)]
mod claude {
  //! Uruchamia Claude Code w trybie `-p` BEZ NARZĘDZI (przepis z `przepisy/robotnik/silnik.ts`):
  //! model dostaje tylko tekst i oddaje tekst albo obiekt zgodny ze schematem. Treść dokumentu
  //! idzie przez stdin, nigdy w wierszu poleceń. Każde wywołanie sprawdza zdarzenie startowe:
  //! lista narzędzi musi być pusta (poza narzędziem odpowiedzi) i bez serwerów MCP.

  use super::{ClaudeStan, OdpowiedzAi, skroc, wczytaj_schemat};
  use serde_json::{Value, json};
  use std::path::{Path, PathBuf};
  use std::process::Stdio;
  use std::time::{Duration, Instant};
  use tokio::io::AsyncWriteExt;

  const LIMIT: Duration = Duration::from_secs(300);
  const LIMIT_WERSJI: Duration = Duration::from_secs(20);
  /// Jedyne narzędzie, które wolno zobaczyć: dodaje je sam Claude Code przy `--json-schema`.
  const NARZEDZIE_ODPOWIEDZI: &str = "StructuredOutput";
  const BRAK_CLAUDE: &str = "Nie znalazłem Claude Code na tym komputerze. Zainstaluj go (claude.com/code) albo zainstaluj aplikację Claude i zaloguj się.";

  /// Zmienne, które wolno przekazać Claude Code. Celowo bez `ANTHROPIC_API_KEY` i `ANTHROPIC_BASE_URL`
  /// (klucz w trybie `-p` miałby pierwszeństwo przed subskrypcją i naliczał opłaty).
  const DOZWOLONE_ZMIENNE: &[&str] = &[
    "PATH",
    "HOME",
    "LANG",
    "TMPDIR",
    "USER",
    "LOGNAME",
    "SHELL",
    "CLAUDE_CODE_OAUTH_TOKEN",
    "CLAUDE_CONFIG_DIR",
    "SystemRoot",
    "SystemDrive",
    "USERPROFILE",
    "HOMEDRIVE",
    "HOMEPATH",
    "APPDATA",
    "LOCALAPPDATA",
    "TEMP",
    "TMP",
    "PATHEXT",
    "ComSpec",
  ];

  /// Dozwolone modele: pełne identyfikatory `claude-…` albo aliasy. Blokuje wstrzyknięcie flag.
  pub(super) fn poprawny_model(m: &str) -> bool {
    if matches!(m, "opus" | "sonnet" | "haiku" | "fable") {
      return true;
    }
    m.starts_with("claude-")
      && m.len() <= 80
      && m.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '.' | '_' | '[' | ']'))
  }

  // ── szukanie programu ──

  #[cfg(windows)]
  const NAZWY_W_PATH: &[&str] = &["claude.exe", "claude.cmd"];
  #[cfg(not(windows))]
  const NAZWY_W_PATH: &[&str] = &["claude"];
  #[cfg(windows)]
  const NAZWA_PLIKU: &str = "claude.exe";
  #[cfg(not(windows))]
  const NAZWA_PLIKU: &str = "claude";

  /// „2.1.335” → [2, 1, 335]; do wyboru najnowszej wersji.
  pub(super) fn klucz_wersji(nazwa: &str) -> Vec<u64> {
    nazwa.split(['.', '-', '+']).map(|c| c.parse().unwrap_or(0)).collect()
  }

  /// Podkatalogi `dir` zaczynające się od `prefiks` (wielkość liter bez znaczenia).
  fn podkatalogi(dir: &Path, prefiks: &str) -> Vec<PathBuf> {
    let p = prefiks.to_ascii_lowercase();
    std::fs::read_dir(dir)
      .into_iter()
      .flatten()
      .flatten()
      .filter(|e| e.file_type().is_ok_and(|t| t.is_dir()))
      .filter(|e| e.file_name().to_string_lossy().to_ascii_lowercase().starts_with(&p))
      .map(|e| e.path())
      .collect()
  }

  /// Plik `nazwa` w `dir` albo w jego podkatalogach (do `glebokosc` poziomów).
  fn szukaj_pliku(dir: &Path, nazwa: &str, glebokosc: u32) -> Option<PathBuf> {
    let p = dir.join(nazwa);
    if p.is_file() {
      return Some(p);
    }
    if glebokosc == 0 {
      return None;
    }
    podkatalogi(dir, "").iter().find_map(|d| szukaj_pliku(d, nazwa, glebokosc - 1))
  }

  /// Wersje dołączone do aplikacji Claude: `<katalog>\<wersja>\…\claude(.exe)`. Zwraca (wersja, plik).
  fn z_katalogu_wersji(katalog: &Path) -> Vec<(Vec<u64>, PathBuf)> {
    podkatalogi(katalog, "")
      .into_iter()
      .filter_map(|d| {
        let klucz = klucz_wersji(&d.file_name()?.to_string_lossy());
        szukaj_pliku(&d, NAZWA_PLIKU, 4).map(|p| (klucz, p))
      })
      .collect()
  }

  /// `claude.cmd` z npm to tylko nakładka: wolimy uruchamiać `claude.exe` bezpośrednio
  /// (bez cmd.exe argumenty przechodzą bez kłopotów z cudzysłowami i znakami nowej linii).
  fn bez_nakladki(p: PathBuf) -> PathBuf {
    let jest_cmd = p.extension().is_some_and(|e| e.eq_ignore_ascii_case("cmd"));
    if jest_cmd && let Some(dir) = p.parent() {
      let exe = dir.join("node_modules").join("@anthropic-ai").join("claude-code").join("bin").join("claude.exe");
      if exe.is_file() {
        return exe;
      }
    }
    p
  }

  fn zmienna(n: &str) -> Option<PathBuf> {
    std::env::var_os(n).filter(|v| !v.is_empty()).map(PathBuf::from)
  }

  /// Gdzie szukamy, po kolei: PATH, instalator Claude Code, npm, wersja dołączona do aplikacji Claude.
  pub fn znajdz() -> Option<PathBuf> {
    let mut kandydaci: Vec<PathBuf> = Vec::new();
    if let Some(path) = std::env::var_os("PATH") {
      for d in std::env::split_paths(&path) {
        for n in NAZWY_W_PATH {
          kandydaci.push(d.join(n));
        }
      }
    }
    let dom = zmienna("USERPROFILE").or_else(|| zmienna("HOME"));
    if let Some(dom) = &dom {
      kandydaci.push(dom.join(".local").join("bin").join(NAZWA_PLIKU));
      kandydaci.push(dom.join(".claude").join("local").join(NAZWA_PLIKU));
    }
    #[cfg(windows)]
    {
      if let Some(appdata) = zmienna("APPDATA") {
        kandydaci.push(appdata.join("npm").join("claude.cmd"));
      }
    }
    #[cfg(target_os = "macos")]
    {
      kandydaci.push(PathBuf::from("/opt/homebrew/bin/claude"));
      kandydaci.push(PathBuf::from("/usr/local/bin/claude"));
    }
    if let Some(p) = kandydaci.into_iter().find(|p| p.is_file()) {
      return Some(bez_nakladki(p));
    }

    // Wersja dołączona do aplikacji Claude: bierzemy najnowszą.
    let mut dolaczone: Vec<(Vec<u64>, PathBuf)> = Vec::new();
    #[cfg(windows)]
    {
      if let Some(lad) = zmienna("LOCALAPPDATA") {
        // Aplikacja Claude ze Sklepu (MSIX): %LOCALAPPDATA%\Claude-Data\claude_*\claude-code\<wersja>\<skrót>\claude.exe
        for d in podkatalogi(&lad.join("Claude-Data"), "claude_") {
          dolaczone.extend(z_katalogu_wersji(&d.join("claude-code")));
        }
        // Zapisy z kontenera aplikacji Claude: …\Packages\Claude_*\LocalCache\Roaming\…
        for pakiet in podkatalogi(&lad.join("Packages"), "Claude_") {
          let roaming = pakiet.join("LocalCache").join("Roaming");
          dolaczone.extend(z_katalogu_wersji(&roaming.join("Claude").join("claude-code")));
          let npm = roaming.join("npm").join("node_modules").join("@anthropic-ai").join("claude-code").join("bin").join("claude.exe");
          if npm.is_file() {
            dolaczone.push((Vec::new(), npm));
          }
        }
      }
      if let Some(appdata) = zmienna("APPDATA") {
        dolaczone.extend(z_katalogu_wersji(&appdata.join("Claude").join("claude-code")));
      }
    }
    #[cfg(target_os = "macos")]
    {
      if let Some(dom) = &dom {
        let wsparcie = dom.join("Library").join("Application Support").join("Claude");
        dolaczone.extend(z_katalogu_wersji(&wsparcie.join("claude-code")));
      }
    }
    dolaczone.into_iter().max_by(|a, b| a.0.cmp(&b.0)).map(|(_, p)| p)
  }

  /// Polecenie z okrojonym środowiskiem; na Windows bez migającego okna konsoli.
  fn polecenie(program: &Path) -> tokio::process::Command {
    let mut c = tokio::process::Command::new(program);
    c.env_clear();
    for n in DOZWOLONE_ZMIENNE {
      if let Some(v) = std::env::var_os(n).filter(|v| !v.is_empty()) {
        c.env(n, v);
      }
    }
    c.env("DISABLE_AUTOUPDATER", "1");
    c.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped()).kill_on_drop(true);
    #[cfg(windows)]
    {
      const CREATE_NO_WINDOW: u32 = 0x0800_0000;
      c.creation_flags(CREATE_NO_WINDOW);
    }
    c
  }

  pub async fn stan() -> ClaudeStan {
    let Some(sciezka) = znajdz() else {
      return ClaudeStan { blad: Some(BRAK_CLAUDE.into()), ..Default::default() };
    };
    let mut s = ClaudeStan { sciezka: Some(sciezka.to_string_lossy().into_owned()), ..Default::default() };
    let mut c = polecenie(&sciezka);
    c.arg("--version");
    match tokio::time::timeout(LIMIT_WERSJI, c.output()).await {
      Err(_) => s.blad = Some("Claude Code nie odpowiedział na pytanie o wersję.".into()),
      Ok(Err(e)) => s.blad = Some(format!("Nie udało się uruchomić Claude Code: {e}")),
      Ok(Ok(w)) if !w.status.success() => {
        let opis = String::from_utf8_lossy(if w.stderr.is_empty() { &w.stdout } else { &w.stderr }).into_owned();
        s.blad = Some(format!("Claude Code zgłosił błąd: {}", skroc(&opis, 300)));
      }
      Ok(Ok(w)) => {
        // „2.1.336 (Claude Code)” → „2.1.336”
        let tekst = String::from_utf8_lossy(&w.stdout).trim().to_string();
        let wersja = tekst.split_whitespace().next().unwrap_or_default().to_string();
        s.jest = true;
        s.wersja = Some(if wersja.is_empty() { tekst } else { wersja });
      }
    }
    s
  }

  // ── rozpoznawanie błędów (jak `rozpoznajBlad` w silnik.ts) ──

  #[derive(Debug, PartialEq)]
  pub(super) enum Rodzaj {
    Limit,
    Logowanie,
    Przeciazenie,
    Proces,
  }

  /// Kod HTTP jako osobna liczba („API Error: 401”), nie fragment innej („214015 tokens”).
  fn zawiera_liczbe(t: &str, kod: &str) -> bool {
    let b = t.as_bytes();
    t.match_indices(kod).any(|(i, _)| {
      let przed = i == 0 || !b[i - 1].is_ascii_digit();
      let po = i + kod.len() >= b.len() || !b[i + kod.len()].is_ascii_digit();
      przed && po
    })
  }

  pub(super) fn rozpoznaj(tekst: &str) -> Rodzaj {
    let t = tekst.to_lowercase();
    let ma = |wzorce: &[&str]| wzorce.iter().any(|w| t.contains(w));
    let kod = |kody: &[&str]| kody.iter().any(|k| zawiera_liczbe(&t, k));
    if ma(&["hit your session limit", "hit your weekly limit", "hit your usage limit", "usage limit reached", "limit · resets"]) {
      return Rodzaj::Limit;
    }
    if ma(&[
      "not logged in",
      "please run /login",
      "invalid api key",
      "authentication_failed",
      "authentication failed",
      "authentication_error",
      "authentication error",
      "oauth token",
      "unauthorized",
    ]) || kod(&["401", "403"])
    {
      return Rodzaj::Logowanie;
    }
    if ma(&["overloaded", "temporarily limiting", "capacity issue", "timed out", "econnreset", "rate_limit", "rate limit"])
      || kod(&["429", "500", "502", "503", "529"])
    {
      return Rodzaj::Przeciazenie;
    }
    Rodzaj::Proces
  }

  fn komunikat(opis: &str) -> String {
    let szczegoly = skroc(opis, 300);
    match rozpoznaj(opis) {
      Rodzaj::Limit => format!("Wyczerpany limit Claude'a w Twoim planie. Spróbuj później. ({szczegoly})"),
      Rodzaj::Logowanie => format!(
        "Claude Code nie jest zalogowany. Otwórz terminal, wpisz claude i zaloguj się, potem spróbuj ponownie. ({szczegoly})"
      ),
      Rodzaj::Przeciazenie => format!("Claude jest chwilowo przeciążony. Spróbuj za chwilę. ({szczegoly})"),
      Rodzaj::Proces => format!("Claude Code zgłosił błąd: {szczegoly}"),
    }
  }

  /// Zdarzenie startowe: wolno tylko narzędzie odpowiedzi i zero serwerów MCP. Brak listy też jest naruszeniem.
  pub(super) fn naruszenie_startu(z: &Value) -> Option<String> {
    let Some(narzedzia) = z.get("tools").and_then(Value::as_array) else {
      return Some("zdarzenie startowe nie podaje listy narzędzi".into());
    };
    let obce: Vec<String> = narzedzia
      .iter()
      .map(|n| n.as_str().map(str::to_string).unwrap_or_else(|| n.to_string()))
      .filter(|n| n != NARZEDZIE_ODPOWIEDZI)
      .collect();
    if !obce.is_empty() {
      return Some(format!("model ma narzędzia: {}", obce.join(", ")));
    }
    match z.get("mcp_servers").and_then(Value::as_array) {
      None => Some("zdarzenie startowe nie podaje listy serwerów MCP".into()),
      Some(s) if !s.is_empty() => Some(format!("podłączone serwery MCP: {}", s.len())),
      Some(_) => None,
    }
  }

  /// Ocena wyjścia `stream-json`: tekst (bez schematu) albo obiekt JSON jako tekst (ze schematem).
  pub(super) fn ocen_wyjscie(stdout: &str, stderr: &str, ze_schematem: bool) -> Result<String, String> {
    let mut start_sprawdzony = false;
    let mut ostatni_blad_api = String::new();
    for linia in stdout.lines() {
      let Ok(z) = serde_json::from_str::<Value>(linia.trim()) else {
        continue; // linia spoza protokołu (np. ostrzeżenie)
      };
      let typ = z.get("type").and_then(Value::as_str).unwrap_or_default();
      let podtyp = z.get("subtype").and_then(Value::as_str).unwrap_or_default();
      if typ == "system" && podtyp == "init" {
        // Każde zdarzenie startowe jest sprawdzane; jedno z naruszeniem przekreśla wcześniejsze.
        if let Some(n) = naruszenie_startu(&z) {
          return Err(format!("Odpowiedź odrzucona ze względów bezpieczeństwa: {n}."));
        }
        start_sprawdzony = true;
      } else if typ == "system" && podtyp == "api_retry" {
        ostatni_blad_api = z.get("error").map(|e| e.as_str().map(str::to_string).unwrap_or_else(|| e.to_string())).unwrap_or_default();
      } else if typ == "result" {
        let bledy = z
          .get("errors")
          .and_then(Value::as_array)
          .map(|a| a.iter().map(|e| e.as_str().map(str::to_string).unwrap_or_else(|| e.to_string())).collect::<Vec<_>>().join("; "))
          .unwrap_or_default();
        let wynik = z.get("result").and_then(Value::as_str).unwrap_or_default();
        let opis = [wynik, bledy.as_str(), ostatni_blad_api.as_str(), stderr.trim()]
          .iter()
          .filter(|s| !s.is_empty())
          .copied()
          .collect::<Vec<_>>()
          .join(" | ");
        let blad = z.get("is_error").and_then(Value::as_bool) == Some(true);
        if !start_sprawdzony {
          return Err(if blad {
            komunikat(if opis.is_empty() { "błąd przed zdarzeniem startowym" } else { &opis })
          } else {
            "Odpowiedź odrzucona: Claude Code nie potwierdził, że działa bez narzędzi.".into()
          });
        }
        if podtyp.starts_with("error_max_structured_output") {
          return Err(format!("Claude nie oddał odpowiedzi w wymaganym formacie ({podtyp}). {}", skroc(&bledy, 300)).trim().to_string());
        }
        if blad {
          return Err(komunikat(if opis.is_empty() { podtyp } else { &opis }));
        }
        if ze_schematem {
          return match z.get("structured_output") {
            Some(d) if d.is_object() => Ok(d.to_string()),
            _ => Err(format!("Claude nie oddał odpowiedzi zgodnej ze schematem ({podtyp}).")),
          };
        }
        if wynik.trim().is_empty() {
          return Err("Claude zwrócił pustą odpowiedź.".into());
        }
        return Ok(wynik.to_string());
      }
    }
    let opis = [ostatni_blad_api.as_str(), stderr.trim()].iter().filter(|s| !s.is_empty()).copied().collect::<Vec<_>>().join(" | ");
    Err(if opis.is_empty() { "Claude Code zakończył pracę bez odpowiedzi.".into() } else { komunikat(&opis) })
  }

  /// Pusty katalog roboczy tylko dla tego wywołania: żaden CLAUDE.md z folderów użytkownika nie wejdzie.
  fn nowy_katalog() -> Result<PathBuf, String> {
    let znacznik = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
    let k = std::env::temp_dir().join("pdfogarniam-claude").join(format!("{}-{znacznik}", std::process::id()));
    std::fs::create_dir_all(&k).map_err(|e| format!("Nie udało się utworzyć katalogu tymczasowego: {e}"))?;
    Ok(k)
  }

  pub async fn zapytaj(model: String, system: String, wiadomosc: String, schemat: Option<String>) -> Result<OdpowiedzAi, String> {
    let model = model.trim().to_string();
    if !poprawny_model(&model) {
      return Err(format!("Nieznany model Claude'a: „{}”.", skroc(&model, 60)));
    }
    let schemat = wczytaj_schemat(schemat)?;
    let program = znajdz().ok_or_else(|| BRAK_CLAUDE.to_string())?;
    let start = Instant::now();
    let katalog = nowy_katalog()?;

    let mut c = polecenie(&program);
    c.current_dir(&katalog).stdin(Stdio::piped()).args([
      "-p",
      "--tools",
      "",
      "--safe-mode",
      "--strict-mcp-config",
      "--disable-slash-commands",
      "--no-session-persistence",
      "--permission-mode",
      "dontAsk",
      "--model",
      &model,
      "--system-prompt",
      &system,
      "--input-format",
      "stream-json",
      "--output-format",
      "stream-json",
      "--verbose",
    ]);
    if let Some(s) = &schemat {
      c.arg("--json-schema").arg(s.to_string());
    }
    // Jedna linia wejścia stream-json: wiadomość użytkownika (dokument może być długi — tylko przez stdin).
    let wejscie = json!({ "type": "user", "message": { "role": "user", "content": [{ "type": "text", "text": wiadomosc }] } }).to_string() + "\n";

    let wynik = async {
      let mut proces = c.spawn().map_err(|e| format!("Nie udało się uruchomić Claude Code: {e}"))?;
      if let Some(mut we) = proces.stdin.take() {
        // Zapis w osobnym zadaniu: proces może pisać na wyjście, zanim przeczyta całe wejście.
        tokio::spawn(async move {
          let _ = we.write_all(wejscie.as_bytes()).await;
          let _ = we.shutdown().await;
        });
      }
      // Po przekroczeniu czasu `proces` jest porzucany, a `kill_on_drop` go zabija.
      let w = tokio::time::timeout(LIMIT, proces.wait_with_output())
        .await
        .map_err(|_| "Claude nie odpowiedział w ciągu 5 minut.".to_string())?
        .map_err(|e| format!("Błąd w trakcie pracy Claude Code: {e}"))?;
      let stderr = String::from_utf8_lossy(&w.stderr);
      let stderr = skroc(&stderr, 2000);
      ocen_wyjscie(&String::from_utf8_lossy(&w.stdout), &stderr, schemat.is_some())
    }
    .await;
    let _ = std::fs::remove_dir_all(&katalog);
    Ok(OdpowiedzAi { tekst: wynik?, sekundy: start.elapsed().as_secs_f64() })
  }
}

#[cfg(all(test, desktop))]
mod testy {
  use super::*;

  #[test]
  fn modele_chmurowe() {
    assert!(ollama::w_chmurze_po_nazwie("gpt-oss:120b-cloud"));
    assert!(ollama::w_chmurze_po_nazwie("qwen3-coder:cloud"));
    assert!(!ollama::w_chmurze_po_nazwie("gemma4:e2b-it-q4_K_M"));
    assert!(!ollama::w_chmurze_po_nazwie("SpeakLeash/bielik-11b-v3.1-instruct:Q4_K_M"));
  }

  #[test]
  fn modele_claude() {
    for m in ["claude-haiku-5-5", "claude-opus-5-5[1m]", "opus", "sonnet", "haiku", "fable"] {
      assert!(claude::poprawny_model(m), "{m}");
    }
    for m in ["", "--tools", "claude --tools default", "gpt-5", "claude-\"x", "Opus"] {
      assert!(!claude::poprawny_model(m), "{m}");
    }
  }

  #[test]
  fn wersje() {
    assert!(claude::klucz_wersji("2.1.336") > claude::klucz_wersji("2.1.335"));
    assert!(claude::klucz_wersji("2.10.0") > claude::klucz_wersji("2.9.99"));
  }

  #[test]
  fn rozpoznawanie_bledow() {
    use claude::Rodzaj::*;
    assert_eq!(claude::rozpoznaj("Not logged in · Please run /login"), Logowanie);
    assert_eq!(claude::rozpoznaj("API Error: 401 {}"), Logowanie);
    assert_eq!(claude::rozpoznaj("You've hit your session limit · resets 3pm"), Limit);
    assert_eq!(claude::rozpoznaj("API Error: 529 overloaded"), Przeciazenie);
    assert_eq!(claude::rozpoznaj("prompt is too long: 214015 tokens"), Proces);
  }

  #[test]
  fn zdarzenie_startowe() {
    let czyste = serde_json::json!({ "tools": ["StructuredOutput"], "mcp_servers": [] });
    assert!(claude::naruszenie_startu(&czyste).is_none());
    let z_narzedziami = serde_json::json!({ "tools": ["Bash"], "mcp_servers": [] });
    assert!(claude::naruszenie_startu(&z_narzedziami).is_some());
    assert!(claude::naruszenie_startu(&serde_json::json!({ "tools": [] })).is_some());
  }

  #[test]
  fn ocena_wyjscia() {
    let init = r#"{"type":"system","subtype":"init","tools":[],"mcp_servers":[]}"#;
    let ok = format!("{init}\n{}", r#"{"type":"result","subtype":"success","is_error":false,"result":"4"}"#);
    assert_eq!(claude::ocen_wyjscie(&ok, "", false).unwrap(), "4");
    let bez_startu = r#"{"type":"result","subtype":"success","is_error":false,"result":"4"}"#;
    assert!(claude::ocen_wyjscie(bez_startu, "", false).is_err());
    let schemat = format!(
      "{init}\n{}",
      r#"{"type":"result","subtype":"success","is_error":false,"result":"","structured_output":{"nowy_tekst":"x"}}"#
    );
    assert_eq!(claude::ocen_wyjscie(&schemat, "", true).unwrap(), r#"{"nowy_tekst":"x"}"#);
  }

  // Próby na prawdziwych usługach: `cargo test -- --ignored --nocapture` (Ollama z gemma4:e2b, zalogowany Claude Code).

  #[test]
  #[ignore]
  fn proba_ollama() {
    tauri::async_runtime::block_on(async {
      println!("modele: {:?}", ai_lokalne_modele().await);
      let o = ai_lokalne("gemma4:e2b-it-q4_K_M".into(), "Odpowiadaj krótko po polsku.".into(), "Ile to 2+2?".into(), None, 0.2, None).await;
      println!("tekst: {o:?}");
      let schemat = r#"{"type":"object","properties":{"nowy_tekst":{"type":"string"}},"required":["nowy_tekst"],"additionalProperties":false}"#;
      let o2 = ai_lokalne(
        "gemma4:e2b-it-q4_K_M".into(),
        "Popraw literówki. Odpowiedz w JSON.".into(),
        "Ala ma kta.".into(),
        Some(schemat.into()),
        0.2,
        Some(4096),
      )
      .await;
      println!("schemat: {o2:?}");
      assert!(o.is_ok() && o2.is_ok());
      assert!(ai_lokalne("x:cloud".into(), "".into(), "".into(), None, 0.2, None).await.is_err());
    });
  }

  #[test]
  #[ignore]
  fn proba_claude() {
    tauri::async_runtime::block_on(async {
      println!("stan: {:?}", ai_claude_stan().await);
      let o = ai_claude("claude-haiku-5-5".into(), "Odpowiadaj krótko po polsku.".into(), "Ile to 2+2?".into(), None).await;
      println!("tekst: {o:?}");
      let schemat = r#"{"type":"object","properties":{"nowy_tekst":{"type":"string"}},"required":["nowy_tekst"],"additionalProperties":false}"#;
      let o2 = ai_claude(
        "claude-haiku-5-5".into(),
        "Popraw literówki w tekście użytkownika.".into(),
        "Ala ma kta.".into(),
        Some(schemat.into()),
      )
      .await;
      println!("schemat: {o2:?}");
      assert!(o.is_ok() && o2.is_ok());
    });
  }
}
