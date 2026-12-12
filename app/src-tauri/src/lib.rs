mod ai;
mod druk;
mod llama;
#[cfg(windows)]
mod pobieranie;
mod mowa;

use std::sync::Mutex;

use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_fs::{FilePath, FsExt};

/// Pliki przekazane aplikacji przez system („Otwórz za pomocą”, dwuklik, „Udostępnij”),
/// których interfejs jeszcze nie wczytał. Interfejs może przeczytać TYLKO pliki z tej listy:
/// nie poszerzamy uprawnień okna do całego dysku.
#[derive(Default)]
struct OczekujacePliki(Mutex<Vec<FilePath>>);

#[derive(serde::Serialize, Clone)]
struct PlikZSystemu {
  nazwa: String,
  /// zwykła ścieżka (komputer) — do zapisu obok oryginału; na Androidzie brak
  sciezka: Option<String>,
}

/// Wtyczki Kotlin w projekcie Androida (`PlikiPlugin.kt`, `ModelPlugin.kt`, `MowaPlugin.kt`, `DrukPlugin.kt`).
#[cfg(target_os = "android")]
struct Android(tauri::plugin::PluginHandle<tauri::Wry>);
#[cfg(target_os = "android")]
struct AndroidModel(tauri::plugin::PluginHandle<tauri::Wry>);
#[cfg(target_os = "android")]
struct AndroidMowa(tauri::plugin::PluginHandle<tauri::Wry>);
#[cfg(target_os = "android")]
struct AndroidDruk(tauri::plugin::PluginHandle<tauri::Wry>);

/// Każda klasa Kotlin musi mieć własną wtyczkę Rust: uchwyt kieruje polecenia do klasy
/// zarejestrowanej pod nazwą wtyczki, więc druga rejestracja pod tą samą nazwą nadpisałaby pierwszą.
fn wtyczki_androida(b: tauri::Builder<tauri::Wry>) -> tauri::Builder<tauri::Wry> {
  b.plugin(
    tauri::plugin::Builder::<tauri::Wry>::new("pliki")
      .setup(|_app, _api| {
        #[cfg(target_os = "android")]
        _app.manage(Android(_api.register_android_plugin("pl.pdfogarniam.app", "PlikiPlugin")?));
        Ok(())
      })
      .build(),
  )
  .plugin(
    tauri::plugin::Builder::<tauri::Wry>::new("model")
      .setup(|_app, _api| {
        #[cfg(target_os = "android")]
        _app.manage(AndroidModel(_api.register_android_plugin("pl.pdfogarniam.app", "ModelPlugin")?));
        Ok(())
      })
      .build(),
  )
  .plugin(
    tauri::plugin::Builder::<tauri::Wry>::new("mowa")
      .setup(|_app, _api| {
        #[cfg(target_os = "android")]
        _app.manage(AndroidMowa(_api.register_android_plugin("pl.pdfogarniam.app", "MowaPlugin")?));
        Ok(())
      })
      .build(),
  )
  .plugin(
    tauri::plugin::Builder::<tauri::Wry>::new("druk")
      .setup(|_app, _api| {
        #[cfg(target_os = "android")]
        _app.manage(AndroidDruk(_api.register_android_plugin("pl.pdfogarniam.app", "DrukPlugin")?));
        Ok(())
      })
      .build(),
  )
}

/// Prawdziwa nazwa pliku z adresu `content://` (Android). Na innych systemach brak.
fn nazwa_od_systemu(_app: &AppHandle, _uri: &str) -> Option<String> {
  #[cfg(target_os = "android")]
  {
    #[derive(serde::Deserialize)]
    struct Odp {
      nazwa: Option<String>,
    }
    let a = _app.try_state::<Android>()?;
    return a
      .0
      .run_mobile_plugin::<Odp>("nazwaPliku", serde_json::json!({ "uri": _uri }))
      .ok()?
      .nazwa
      .filter(|n| !n.is_empty());
  }
  #[allow(unreachable_code)]
  None
}

fn opis(app: &AppHandle, p: &FilePath) -> PlikZSystemu {
  match p {
    FilePath::Path(sc) => PlikZSystemu {
      nazwa: sc
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| "dokument.pdf".into()),
      sciezka: Some(sc.to_string_lossy().into_owned()),
    },
    FilePath::Url(u) if u.scheme() == "content" => PlikZSystemu {
      nazwa: nazwa_od_systemu(app, u.as_str()).unwrap_or_else(|| "dokument.pdf".into()),
      sciezka: None,
    },
    FilePath::Url(u) => {
      let nazwa = u
        .path_segments()
        .and_then(|mut s| s.next_back())
        .map(odkoduj_procenty)
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "dokument.pdf".into());
      let sciezka = if u.scheme() == "file" {
        u.to_file_path().ok().map(|p| p.to_string_lossy().into_owned())
      } else {
        None
      };
      PlikZSystemu { nazwa, sciezka }
    }
  }
}

fn odkoduj_procenty(s: &str) -> String {
  let b = s.as_bytes();
  let mut wy = Vec::with_capacity(b.len());
  let mut i = 0;
  while i < b.len() {
    if b[i] == b'%' && i + 2 < b.len() {
      if let Ok(v) = u8::from_str_radix(&s[i + 1..i + 3], 16) {
        wy.push(v);
        i += 3;
        continue;
      }
    }
    wy.push(b[i]);
    i += 1;
  }
  String::from_utf8_lossy(&wy).into_owned()
}

/// Lista plików czekających na wczytanie (bez treści).
/// `async`: na Androidzie pyta system o nazwę, a tego nie wolno robić w wątku głównym.
#[tauri::command]
async fn oczekujace_pliki(app: AppHandle) -> Vec<PlikZSystemu> {
  let pliki: Vec<FilePath> = app.state::<OczekujacePliki>().0.lock().unwrap().clone();
  pliki.iter().map(|p| opis(&app, p)).collect()
}

/// Nazwa pliku wybranego w oknie „Otwórz” (Android zwraca adres `content://` bez nazwy).
#[tauri::command]
async fn nazwa_pliku(app: AppHandle, uri: String) -> Option<String> {
  nazwa_od_systemu(&app, &uri)
}

/// Zwraca treść pierwszego czekającego pliku i zdejmuje go z listy.
#[tauri::command]
fn wczytaj_oczekujacy(app: AppHandle) -> Result<tauri::ipc::Response, String> {
  let plik = {
    let stan = app.state::<OczekujacePliki>();
    let mut lista = stan.0.lock().unwrap();
    if lista.is_empty() {
      return Err("brak plików".into());
    }
    lista.remove(0)
  };
  let bajty = app.fs().read(plik).map_err(|e| e.to_string())?;
  Ok(tauri::ipc::Response::new(bajty))
}

/// Wtyczki natywne Androida: lokalny model (`ModelPlugin.kt`, LiteRT-LM) i mowa offline
/// (`MowaPlugin.kt`). Tylko polecenia z listy. Na komputerze model działa przez Ollamę (etap 4).
#[tauri::command]
async fn natywne(
  _app: AppHandle,
  wtyczka: String,
  polecenie: String,
  argumenty: serde_json::Value,
) -> Result<serde_json::Value, String> {
  let dozwolone: &[&str] = match wtyczka.as_str() {
    "model" => &["stan", "pobierz", "anuluj", "usun", "zaladuj", "zapytaj"],
    "mowa" => &["stan", "pobierzJezyk", "sluchaj", "zatrzymaj"],
    _ => &[],
  };
  if !dozwolone.contains(&polecenie.as_str()) {
    return Err("nieznane polecenie".into());
  }
  #[cfg(target_os = "android")]
  {
    let uchwyt = if wtyczka == "model" {
      &_app.try_state::<AndroidModel>().ok_or("brak wtyczki")?.inner().0
    } else {
      &_app.try_state::<AndroidMowa>().ok_or("brak wtyczki")?.inner().0
    };
    return uchwyt
      .run_mobile_plugin::<serde_json::Value>(&polecenie, argumenty)
      .map_err(|e| e.to_string());
  }
  #[allow(unreachable_code)]
  {
    let _ = argumenty;
    Err("lokalne AI w aplikacji jest na razie tylko na Androidzie".into())
  }
}

fn dodaj_i_powiadom(app: &AppHandle, pliki: Vec<FilePath>) {
  if pliki.is_empty() {
    return;
  }
  app.state::<OczekujacePliki>().0.lock().unwrap().extend(pliki);
  let _ = app.emit("pliki-z-systemu", ());
}

/// Okno 1280×860 nie mieści się na ekranach z powiększeniem (np. 1920×1080 przy 150% to ok. 1280×720):
/// dół okna — pasek „Komentarz / AI GO” i pole czatu — wypadał poza ekran. Gdy okno jest większe niż
/// obszar roboczy monitora (bez paska zadań), otwieramy je zmaksymalizowane; inaczej na środku.
#[cfg(desktop)]
fn dopasuj_okno(app: &AppHandle) {
  let Some(okno) = app.get_webview_window("main") else { return };
  let (Ok(Some(monitor)), Ok(rozmiar)) = (okno.current_monitor(), okno.outer_size()) else { return };
  let obszar = monitor.work_area().size;
  if rozmiar.width > obszar.width || rozmiar.height > obszar.height {
    let _ = okno.maximize();
  } else {
    let _ = okno.center();
  }
}

/// Argumenty wiersza poleceń (Windows: dwuklik na pliku PDF przekazuje jego ścieżkę).
fn pliki_z_argumentow() -> Vec<FilePath> {
  std::env::args()
    .skip(1)
    .map(std::path::PathBuf::from)
    .filter(|p| p.extension().is_some_and(|e| e.eq_ignore_ascii_case("pdf")) && p.is_file())
    .map(FilePath::Path)
    .collect()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  wtyczki_androida(tauri::Builder::default())
    .plugin(tauri_plugin_dialog::init())
    .plugin(tauri_plugin_fs::init())
    .manage(OczekujacePliki::default())
    .invoke_handler(tauri::generate_handler![
      oczekujace_pliki,
      wczytaj_oczekujacy,
      nazwa_pliku,
      natywne,
      ai::ai_lokalne_modele,
      ai::ai_lokalne,
      ai::ai_claude_stan,
      ai::ai_claude,
      mowa::mowa_komputer_stan,
      mowa::mowa_komputer_pobierz,
      mowa::mowa_komputer_rozpoznaj,
      druk::druk_rozpocznij,
      druk::druk_strona,
      druk::druk_pas,
      druk::druk_strona_koniec,
      druk::druk_zakoncz,
      druk::druk_anuluj,
      druk::drukuj_pdf,
      llama::ai_wbudowany_stan,
      llama::ai_wbudowany_pobierz,
      llama::ai_wbudowany_usun
    ])
    .setup(|app| {
      if cfg!(debug_assertions) {
        app.handle().plugin(
          tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build(),
        )?;
      }
      dodaj_i_powiadom(app.handle(), pliki_z_argumentow());
      #[cfg(desktop)]
      dopasuj_okno(app.handle());
      Ok(())
    })
    .build(tauri::generate_context!())
    .expect("error while building tauri application")
    .run(|_app, _event| {
      #[cfg(any(target_os = "macos", target_os = "ios", target_os = "android"))]
      if let tauri::RunEvent::Opened { urls } = _event {
        dodaj_i_powiadom(_app, urls.into_iter().map(FilePath::Url).collect());
      }
    });
}
