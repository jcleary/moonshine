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

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[allow(unused_imports)]
    use tauri::Manager;

    tauri::Builder::default()
        .plugin(tauri_plugin_sql::Builder::default().add_migrations("sqlite:moonshine.db", sql_migrations()).build())
        .setup(|_app| {
            #[cfg(target_os = "macos")]
            set_window_background(&_app.get_webview_window("main").unwrap());
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(target_os = "macos")]
fn set_window_background(window: &tauri::WebviewWindow) {
    use objc2_app_kit::{NSColor, NSWindow};

    let ns_window_ptr = window.ns_window().unwrap() as *mut NSWindow;
    let ns_window = unsafe { &*ns_window_ptr };
    let bg = NSColor::colorWithRed_green_blue_alpha(0xff as f64 / 255.0, 0xfc as f64 / 255.0, 0xf1 as f64 / 255.0, 1.0);
    ns_window.setBackgroundColor(Some(&bg));
}
