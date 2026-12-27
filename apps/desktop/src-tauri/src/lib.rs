// macOS shell (DESKTOP.md "Window"/"App icon" rows). Legacy drew the dock
// icon on a canvas at load and set titleBarStyle/dragHeight/backgroundColor
// through the claude.ai desktop API; here the icon is a real bundled file
// (src-tauri/icons) and the window is configured in tauri.conf.json, with
// just the background colour set here, since Tauri has no config field for
// it and legacy's cream (--paper, #fffcf1) would otherwise show as white
// before the page's own CSS background paints in.
// The local store (store/localdb.ts) keeps one `docs` row per document,
// keyed by path, plus an `outbox` of pending syncs — same shape as the
// browser's IndexedDB backend (store/localdb.ts's DocRecord/OutboxOp).
fn sql_migrations() -> Vec<tauri_plugin_sql::Migration> {
    vec![tauri_plugin_sql::Migration {
        version: 1,
        description: "create_docs_and_outbox",
        sql: "CREATE TABLE docs (path TEXT PRIMARY KEY, collection TEXT NOT NULL, id TEXT NOT NULL, data TEXT, updatedAt INTEGER NOT NULL, deleted INTEGER NOT NULL DEFAULT 0);
              CREATE INDEX idx_docs_collection ON docs(collection);
              CREATE TABLE outbox (opId INTEGER PRIMARY KEY AUTOINCREMENT, collection TEXT NOT NULL, id TEXT NOT NULL, data TEXT, updatedAt INTEGER NOT NULL, deleted INTEGER NOT NULL DEFAULT 0);",
        kind: tauri_plugin_sql::MigrationKind::Up,
    }]
}

// Per-device bearer token (CLAUDE.md "stored in the OS keychain/keystore"),
// read and written from store/keychain.ts. keyring's "no entry yet" error
// just means not paired yet, so get_device_token turns it into `None`
// rather than an error the JS side would have to special-case.
const KEYCHAIN_SERVICE: &str = "dev.moonshine.app";
const KEYCHAIN_ACCOUNT: &str = "device-token";

#[tauri::command]
fn get_device_token() -> Result<Option<String>, String> {
    let entry = keyring::Entry::new(KEYCHAIN_SERVICE, KEYCHAIN_ACCOUNT).map_err(|e| e.to_string())?;
    match entry.get_password() {
        Ok(token) => Ok(Some(token)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

#[tauri::command]
fn set_device_token(token: String) -> Result<(), String> {
    let entry = keyring::Entry::new(KEYCHAIN_SERVICE, KEYCHAIN_ACCOUNT).map_err(|e| e.to_string())?;
    entry.set_password(&token).map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[allow(unused_imports)]
    use tauri::Manager;

    tauri::Builder::default()
        .plugin(tauri_plugin_sql::Builder::default().add_migrations("sqlite:moonshine.db", sql_migrations()).build())
        .invoke_handler(tauri::generate_handler![get_device_token, set_device_token])
        .setup(|app| {
            #[cfg(target_os = "macos")]
            set_window_background(&app.get_webview_window("main").unwrap());
            build_tray(app)?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    // Exercises the real Keychain (not a mock), under a throwaway account so
    // it never collides with the app's actual device-token entry.
    #[test]
    fn keychain_round_trip() {
        let entry = keyring::Entry::new(super::KEYCHAIN_SERVICE, "test-account").unwrap();
        entry.set_password("a-test-token").unwrap();
        assert_eq!(entry.get_password().unwrap(), "a-test-token");
        entry.delete_credential().unwrap();
        assert!(matches!(entry.get_password(), Err(keyring::Error::NoEntry)));
    }
}

// Menu bar timer (DESKTOP.md "Menu bar timer"): the icon, and bringing the
// window forward on a left click, are the only parts that need Rust — the
// title and the start/stop-per-company menu are set from JS
// (features/timer/tray.ts), reactively, via @tauri-apps/api's tray/menu
// bindings, whose menu items can run their own JS `action` callback
// directly instead of round-tripping through a Rust command.
fn build_tray(app: &tauri::App) -> tauri::Result<()> {
    use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
    use tauri::Manager;

    TrayIconBuilder::with_id("main")
        .icon(app.default_window_icon().cloned().unwrap())
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                let app = tray.app_handle();
                if let Some(w) = app.get_webview_window("main") {
                    let _ = w.unminimize();
                    let _ = w.show();
                    let _ = w.set_focus();
                }
            }
        })
        .build(app)?;
    Ok(())
}

#[cfg(target_os = "macos")]
fn set_window_background(window: &tauri::WebviewWindow) {
    use objc2_app_kit::{NSColor, NSWindow};

    let ns_window_ptr = window.ns_window().unwrap() as *mut NSWindow;
    let ns_window = unsafe { &*ns_window_ptr };
    let bg = NSColor::colorWithRed_green_blue_alpha(0xff as f64 / 255.0, 0xfc as f64 / 255.0, 0xf1 as f64 / 255.0, 1.0);
    ns_window.setBackgroundColor(Some(&bg));
}
