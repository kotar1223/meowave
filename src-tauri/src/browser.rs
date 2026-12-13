//! Hand off a provider OAuth or home page to the operating system.
//! Meowave does not enumerate profiles, create debugging sessions, or read
//! anything from the browser. Account/profile selection belongs to the browser
//! and provider. Use only a fixed provider HTTPS endpoint at call sites.

use tauri::AppHandle;
use tauri_plugin_opener::OpenerExt;

pub fn open_system(app: &AppHandle, url: &str) -> Result<(), String> {
    app.opener()
        .open_url(url, None::<&str>)
        .map_err(|e| format!("Could not open the system browser: {e}"))
}
