use std::path::PathBuf;
use std::time::Duration;

use base64::Engine;
use tauri::{AppHandle, Manager};

use crate::db::extract_domain;

pub async fn resolve_favicon_data_url(app: &AppHandle, raw_url: &str) -> Option<String> {
    let domain = extract_domain(raw_url);
    if domain == "unknown" || domain.is_empty() {
        return None;
    }

    let cache_dir = app.path().app_cache_dir().ok()?.join("favicons");
    let _ = std::fs::create_dir_all(&cache_dir);
    let cache_file: PathBuf = cache_dir.join(format!("{domain}.png"));

    if let Ok(bytes) = std::fs::read(&cache_file) {
        if !bytes.is_empty() {
            let b64 = base64::engine::general_purpose::STANDARD.encode(&bytes);
            return Some(format!("data:image/png;base64,{b64}"));
        }
    }

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(3))
        .build()
        .ok()?;

    let s2_url = format!("https://www.google.com/s2/favicons?domain={domain}&sz=64");
    let resp = client.get(&s2_url).send().await.ok()?;
    if !resp.status().is_success() {
        return None;
    }

    let bytes = resp.bytes().await.ok()?;
    if bytes.is_empty() {
        return None;
    }

    let _ = std::fs::write(&cache_file, &bytes);
    let b64 = base64::engine::general_purpose::STANDARD.encode(&bytes);
    Some(format!("data:image/png;base64,{b64}"))
}
