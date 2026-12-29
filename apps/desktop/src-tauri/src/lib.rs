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
// keyring::use_native_store (called once in run()'s setup) picks macOS
// Keychain or the Android Shared Preferences store, so pairing actually
// persists a token on Android instead of silently failing after the device
// is already created server-side. Entries go through keyring_core directly
// rather than keyring's own v1-compatible Entry type, which has its own
// separate, Android-excluded auto-store-selection that ignores
// use_native_store entirely and always fails with NoDefaultStore there.
const KEYCHAIN_SERVICE: &str = "dev.moonshine.app";
const KEYCHAIN_ACCOUNT: &str = "device-token";

#[tauri::command]
fn get_device_token() -> Result<Option<String>, String> {
    let entry = keyring_core::Entry::new(KEYCHAIN_SERVICE, KEYCHAIN_ACCOUNT).map_err(|e| e.to_string())?;
    match entry.get_password() {
        Ok(token) => Ok(Some(token)),
        Err(keyring_core::Error::NoEntry) => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

#[tauri::command]
fn set_device_token(token: String) -> Result<(), String> {
    let entry = keyring_core::Entry::new(KEYCHAIN_SERVICE, KEYCHAIN_ACCOUNT).map_err(|e| e.to_string())?;
    entry.set_password(&token).map_err(|e| e.to_string())
}

// Lock / idle stop (DESKTOP.md "Lock / idle stop"): the same two `ioreg`
// commands legacy ran through its desktop shim, now via
// std::process::Command. No special macOS entitlement is needed for ioreg
// (DESKTOP.md "Permissions"). Read from features/timer/autostop.ts.
// Desktop-only (PLAN.md phase 6: "No desktop-only features" on Android).
#[cfg(desktop)]
#[derive(serde::Serialize)]
struct IdleState {
    #[serde(rename = "idleSeconds")]
    idle_seconds: u64,
    locked: bool,
}

#[cfg(desktop)]
fn parse_idle_output(stdout: &str) -> IdleState {
    let mut nums = stdout.split_whitespace().map(|s| s.parse::<u64>().unwrap_or(0));
    IdleState { idle_seconds: nums.next().unwrap_or(0), locked: nums.next().unwrap_or(0) > 0 }
}

#[cfg(desktop)]
#[tauri::command]
fn probe_idle() -> Result<IdleState, String> {
    const CMD: &str = "ioreg -c IOHIDSystem -r -k HIDIdleTime -d 1 | awk '/HIDIdleTime/ {print int($NF/1000000000); exit}'; ioreg -n Root -d1 | grep -c '\"CGSSessionScreenIsLocked\"=Yes'";
    let output = std::process::Command::new("sh").arg("-c").arg(CMD).output().map_err(|e| e.to_string())?;
    Ok(parse_idle_output(&String::from_utf8_lossy(&output.stdout)))
}

// Open email in one Chrome tab (DESKTOP.md "Open email in one Chrome tab"):
// the same AppleScript legacy ran, reusing the tab whose id the frontend
// hands back in (localStorage, "moonshine-mail-tab"). If Chrome isn't
// there or Automation access is refused, fall back to the OS's default
// handler for the URL — the same outcome as before this feature existed.
#[cfg(desktop)]
const OPEN_MAIL_SCRIPT: &str = r#"
set u to system attribute "DD_URL"
set tid to system attribute "DD_TID"
tell application "Google Chrome"
  if (count of windows) = 0 then make new window
  repeat with w in windows
    repeat with i from 1 to count of tabs of w
      if (id of tab i of w as text) = tid then
        set URL of tab i of w to u
        set active tab index of w to i
        set index of w to 1
        activate
        return tid
      end if
    end repeat
  end repeat
  set t to make new tab at end of tabs of front window with properties {URL:u}
  activate
  return (id of t as text)
end tell
"#;

#[cfg(desktop)]
#[tauri::command]
fn open_in_chrome_tab(url: String, tab_id: Option<String>) -> Result<String, String> {
    let output = std::process::Command::new("osascript")
        .arg("-e")
        .arg(OPEN_MAIL_SCRIPT)
        .env("DD_URL", &url)
        .env("DD_TID", tab_id.unwrap_or_default())
        .output();
    if let Ok(o) = &output {
        if o.status.success() {
            return Ok(String::from_utf8_lossy(&o.stdout).trim().to_string());
        }
    }
    let _ = std::process::Command::new("open").arg(&url).spawn();
    Err("couldn't reuse a Chrome tab; opened the default browser instead".into())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[allow(unused_imports)]
    use tauri::Manager;

    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_sql::Builder::default().add_migrations("sqlite:moonshine.db", sql_migrations()).build());

    #[cfg(desktop)]
    let builder = builder
        .plugin(tauri_plugin_autostart::Builder::new().build())
        .invoke_handler(tauri::generate_handler![get_device_token, set_device_token, probe_idle, open_in_chrome_tab]);
    #[cfg(not(desktop))]
    let builder = builder.invoke_handler(tauri::generate_handler![get_device_token, set_device_token]);

    builder
        .setup(|#[allow(unused_variables)] app| {
            keyring::use_native_store(false).expect("no OS-provided credential store on this platform");
            #[cfg(target_os = "macos")]
            set_window_background(&app.get_webview_window("main").unwrap());
            #[cfg(desktop)]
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
        let _ = keyring::use_native_store(false);
        let entry = keyring_core::Entry::new(super::KEYCHAIN_SERVICE, "test-account").unwrap();
        entry.set_password("a-test-token").unwrap();
        assert_eq!(entry.get_password().unwrap(), "a-test-token");
        entry.delete_credential().unwrap();
        assert!(matches!(entry.get_password(), Err(keyring_core::Error::NoEntry)));
    }

    #[cfg(desktop)]
    #[test]
    fn parses_idle_and_locked() {
        let s = super::parse_idle_output("42\n1\n");
        assert_eq!(s.idle_seconds, 42);
        assert!(s.locked);
    }

    #[cfg(desktop)]
    #[test]
    fn parses_unlocked() {
        let s = super::parse_idle_output("7\n0\n");
        assert_eq!(s.idle_seconds, 7);
        assert!(!s.locked);
    }
}

// Menu bar timer (DESKTOP.md "Menu bar timer"): the icon, and bringing the
// window forward on a left click, are the only parts that need Rust — the
// title and the start/stop-per-company menu are set from JS
// (features/timer/tray.ts), reactively, via @tauri-apps/api's tray/menu
// bindings, whose menu items can run their own JS `action` callback
// directly instead of round-tripping through a Rust command.
#[cfg(desktop)]
fn build_tray(app: &tauri::App) -> tauri::Result<()> {
    use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
    use tauri::Manager;

    TrayIconBuilder::with_id("main")
        .icon_templated(tauri::include_image!("./icons/tray-icon.png"))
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
