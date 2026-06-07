#![cfg_attr(all(not(debug_assertions), target_os = "windows"), windows_subsystem = "windows")]

use tauri::Manager;

fn main() {
    // `--url <URL>` overrides the dev/prod default at launch (used by desktop/dev.sh).
    let override_url: Option<String> = {
        let mut args = std::env::args().skip(1);
        let mut found: Option<String> = None;
        while let Some(a) = args.next() {
            if a == "--url" {
                found = args.next();
                break;
            }
        }
        found
    };

    tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .setup(move |app| {
            if let Some(url) = override_url.clone() {
                if let Some(window) = app.get_webview_window("main") {
                    if let Ok(parsed) = url.parse::<tauri::Url>() {
                        // JSON-encode the URL so it is safely embedded as a JS
                        // string literal — prevents injection if the URL ever
                        // contains quotes or backslashes.
                        if let Ok(js_literal) = serde_json::to_string(parsed.as_str()) {
                            let _ = window.eval(&format!(
                                "window.location.replace({})",
                                js_literal
                            ));
                        }
                    }
                }
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
