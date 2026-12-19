mod commands;
mod db;
mod favicon;
mod launcher;
mod models;
mod scheduler;

use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    Manager, WindowEvent,
};

use db::Database;
use launcher::SessionManager;

fn show_main_window(app: &tauri::AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_notification::init())
        .setup(|app| {
            let app_data_dir = app
                .path()
                .app_data_dir()
                .expect("failed to resolve app_data_dir");
            let db_path = app_data_dir.join("profile_manager.db");

            let database = Database::init(&db_path).expect("failed to initialize SQLite database");
            app.manage(database);
            app.manage(SessionManager::new());

            // System tray
            let open_item = MenuItem::with_id(app, "open", "Open Profile Manager", true, None::<&str>)?;
            let quit_item = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&open_item, &quit_item])?;

            let mut tray_builder = TrayIconBuilder::new()
                .menu(&menu)
                .tooltip("Profile Manager")
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "open" => show_main_window(app),
                    "quit" => {
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show_main_window(tray.app_handle());
                    }
                });

            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }
            tray_builder.build(app)?;

            scheduler::start_scheduler(app.handle().clone());
            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() == "main" {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    let app = window.app_handle();
                    if let Some(db) = app.try_state::<Database>() {
                        if let Ok(settings) = db.get_settings() {
                            if settings.close_to_tray {
                                api.prevent_close();
                                let _ = window.hide();
                            }
                        }
                    }
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::list_profiles,
            commands::create_profile,
            commands::update_profile,
            commands::delete_profile,
            commands::launch_or_focus_profile,
            commands::stop_profile,
            commands::update_note_and_limit,
            commands::terminate_with_note,
            commands::get_settings,
            commands::save_settings,
            commands::resolve_favicon,
            commands::detect_browsers,
            commands::sync_webview_bounds,
            commands::navigate_webview,
            commands::open_downloads_folder,
            commands::reveal_downloaded_file,
            commands::start_file_drag,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
