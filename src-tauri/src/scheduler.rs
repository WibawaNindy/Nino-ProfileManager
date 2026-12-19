use std::time::Duration;

use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_notification::NotificationExt;

use crate::db::{now_utc_ms, Database};
use crate::launcher::{is_session_alive, SessionManager};
use crate::models::{ProfileReadyPayload, ProfileStoppedPayload};

pub fn start_scheduler(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        let mut ticker = tokio::time::interval(Duration::from_secs(1));
        loop {
            ticker.tick().await;

            // 1. Check expired cooldown limits
            if let Some(db) = app.try_state::<Database>() {
                let now = now_utc_ms();
                if let Ok(expired) = db.clear_expired_limits(now) {
                    let lang = db
                        .get_settings()
                        .map(|s| s.language)
                        .unwrap_or_else(|_| "en".to_string());

                    for (id, name) in expired {
                        let _ = app.emit(
                            "profile-ready",
                            ProfileReadyPayload {
                                id: id.clone(),
                                name: name.clone(),
                            },
                        );

                        let (title, body) = if lang == "id" {
                            (
                                "Profil Siap Digunakan".to_string(),
                                format!("{name} telah melewati batas waktu dan kembali SIAP."),
                            )
                        } else {
                            (
                                "Profile Ready".to_string(),
                                format!("{name} cooldown has ended and is now READY."),
                            )
                        };

                        let _ = app.notification().builder().title(title).body(body).show();
                    }
                }
            }

            // 2. Check externally closed browser processes / embedded windows
            if let Some(sessions) = app.try_state::<SessionManager>() {
                let mut dead_ids = Vec::new();
                if let Ok(map) = sessions.sessions.lock() {
                    for (id, session) in map.iter() {
                        if !is_session_alive(&app, session) {
                            dead_ids.push(id.clone());
                        }
                    }
                }

                if !dead_ids.is_empty() {
                    if let Ok(mut map) = sessions.sessions.lock() {
                        for id in &dead_ids {
                            map.remove(id);
                        }
                    }
                    for id in dead_ids {
                        let _ = app.emit("profile-stopped", ProfileStoppedPayload { id });
                    }
                }
            }
        }
    });
}
