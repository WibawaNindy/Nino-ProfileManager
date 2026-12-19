use tauri::{AppHandle, Manager, State};

use crate::db::Database;
use crate::favicon::resolve_favicon_data_url;
use crate::launcher::{
    detect_browsers as detect_system_browsers, is_session_alive, launch_or_focus,
    navigate_embedded, profile_data_dir, stop_session, sync_embedded_bounds, SessionManager,
};
use crate::models::{
    AppSettings, CreateProfileInput, DetectedBrowser, PartialAppSettings, Profile,
    ProfileWithRuntime, UpdateProfileInput,
};

fn enrich_profile(
    app: &AppHandle,
    sessions: &SessionManager,
    profile: Profile,
) -> ProfileWithRuntime {
    let mut is_running = false;
    let mut pid = None;
    if let Ok(map) = sessions.sessions.lock() {
        if let Some(sess) = map.get(&profile.id) {
            if is_session_alive(app, sess) {
                is_running = true;
                pid = sess.pid;
            }
        }
    }
    ProfileWithRuntime {
        profile,
        is_running,
        pid,
    }
}

#[tauri::command]
pub fn list_profiles(
    app: AppHandle,
    db: State<Database>,
    sessions: State<SessionManager>,
) -> Result<Vec<ProfileWithRuntime>, String> {
    let profiles = db.list_profiles()?;
    Ok(profiles
        .into_iter()
        .map(|p| enrich_profile(&app, &sessions, p))
        .collect())
}

#[tauri::command]
pub fn create_profile(
    app: AppHandle,
    db: State<Database>,
    sessions: State<SessionManager>,
    payload: CreateProfileInput,
) -> Result<ProfileWithRuntime, String> {
    let profile = db.create_profile(payload)?;
    Ok(enrich_profile(&app, &sessions, profile))
}

#[tauri::command]
pub fn update_profile(
    app: AppHandle,
    db: State<Database>,
    sessions: State<SessionManager>,
    id: String,
    payload: UpdateProfileInput,
) -> Result<ProfileWithRuntime, String> {
    let profile = db.update_profile(&id, payload)?;
    Ok(enrich_profile(&app, &sessions, profile))
}

#[tauri::command]
pub fn delete_profile(
    app: AppHandle,
    db: State<Database>,
    sessions: State<SessionManager>,
    id: String,
    delete_disk_data: bool,
) -> Result<(), String> {
    stop_session(&app, &sessions, &id)?;
    let profile = db.delete_profile(&id)?;
    if delete_disk_data {
        if let Ok(dir) = profile_data_dir(&app, &profile.folder_slug) {
            let _ = std::fs::remove_dir_all(dir);
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn launch_or_focus_profile(
    app: AppHandle,
    db: State<'_, Database>,
    sessions: State<'_, SessionManager>,
    id: String,
) -> Result<ProfileWithRuntime, String> {
    let profile = db.get_profile(&id)?;
    let settings = db.get_settings()?;
    launch_or_focus(
        &app,
        &sessions,
        &profile,
        &settings.browser_mode,
        &settings.browser_path,
    )?;
    Ok(enrich_profile(&app, &sessions, profile))
}

#[tauri::command]
pub fn stop_profile(
    app: AppHandle,
    sessions: State<SessionManager>,
    id: String,
) -> Result<(), String> {
    stop_session(&app, &sessions, &id)
}

#[tauri::command]
pub fn update_note_and_limit(
    app: AppHandle,
    db: State<Database>,
    sessions: State<SessionManager>,
    id: String,
    note: String,
    is_limited: bool,
    limit_until: Option<i64>,
) -> Result<ProfileWithRuntime, String> {
    let profile = db.update_note_and_limit(&id, note, is_limited, limit_until)?;
    Ok(enrich_profile(&app, &sessions, profile))
}

#[tauri::command]
pub fn terminate_with_note(
    app: AppHandle,
    db: State<Database>,
    sessions: State<SessionManager>,
    id: String,
    note: String,
    is_limited: bool,
    limit_until: Option<i64>,
) -> Result<(), String> {
    db.update_note_and_limit(&id, note, is_limited, limit_until)?;
    stop_session(&app, &sessions, &id)?;
    Ok(())
}

#[tauri::command]
pub fn get_settings(db: State<Database>) -> Result<AppSettings, String> {
    db.get_settings()
}

#[tauri::command]
pub fn save_settings(
    db: State<Database>,
    settings: PartialAppSettings,
) -> Result<AppSettings, String> {
    db.save_settings(settings)
}

#[tauri::command]
pub async fn resolve_favicon(app: AppHandle, url: String) -> Option<String> {
    resolve_favicon_data_url(&app, &url).await
}

#[tauri::command]
pub fn detect_browsers() -> Vec<DetectedBrowser> {
    detect_system_browsers()
}

#[tauri::command]
pub fn sync_webview_bounds(
    app: AppHandle,
    sessions: State<SessionManager>,
    active_profile_id: Option<String>,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    visible: bool,
) -> Result<(), String> {
    sync_embedded_bounds(
        &app,
        &sessions,
        active_profile_id.as_deref(),
        x,
        y,
        width,
        height,
        visible,
    )
}

#[tauri::command]
pub fn navigate_webview(
    app: AppHandle,
    sessions: State<SessionManager>,
    profile_id: String,
    action: String,
) -> Result<(), String> {
    navigate_embedded(&app, &sessions, &profile_id, &action)
}

#[tauri::command]
pub fn open_downloads_folder(app: AppHandle) -> Result<(), String> {
    let dir = app
        .path()
        .download_dir()
        .or_else(|_| app.path().app_data_dir().map(|d| d.join("downloads")))
        .map_err(|e| format!("Failed to resolve downloads folder: {e}"))?;
    let _ = std::fs::create_dir_all(&dir);
    #[cfg(windows)]
    {
        std::process::Command::new("explorer")
            .arg(&dir)
            .spawn()
            .map_err(|e| format!("Failed to open Explorer: {e}"))?;
    }
    Ok(())
}

#[tauri::command]
pub fn reveal_downloaded_file(path: String) -> Result<(), String> {
    #[cfg(windows)]
    {
        let p = std::path::Path::new(&path);
        if p.exists() {
            std::process::Command::new("explorer")
                .args(["/select,", &path])
                .spawn()
                .map_err(|e| format!("Failed to reveal file: {e}"))?;
        } else if let Some(parent) = p.parent() {
            std::process::Command::new("explorer")
                .arg(parent)
                .spawn()
                .map_err(|e| format!("Failed to open folder: {e}"))?;
        }
    }
    Ok(())
}

#[tauri::command]
pub fn start_file_drag(app: AppHandle, path: String) -> Result<(), String> {
    #[cfg(windows)]
    {
        if !std::path::Path::new(&path).exists() {
            return Err("File no longer exists on disk".to_string());
        }
        let app_handle = app.clone();
        let _ = app.run_on_main_thread(move || {
            use std::ffi::c_void;
            use std::os::windows::ffi::OsStrExt;
            use windows_sys::core::GUID;
            use windows_sys::Win32::System::Ole::{OleInitialize, DROPEFFECT_COPY, DROPEFFECT_MOVE};
            use windows_sys::Win32::UI::Shell::Common::ITEMIDLIST;
            use windows_sys::Win32::UI::Shell::{
                ILCreateFromPathW, ILFree, SHCreateDataObject, SHDoDragDrop,
            };

            let wide: Vec<u16> = std::ffi::OsStr::new(&path)
                .encode_wide()
                .chain(std::iter::once(0))
                .collect();

            unsafe {
                let _ = OleInitialize(std::ptr::null());
                let pidl = ILCreateFromPathW(wide.as_ptr());
                if pidl.is_null() {
                    return;
                }

                let iid_idataobject = GUID {
                    data1: 0x0000010e,
                    data2: 0x0000,
                    data3: 0x0000,
                    data4: [0xC0, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x46],
                };
                let apidl: [*const ITEMIDLIST; 1] = [pidl];
                let mut data_obj: *mut c_void = std::ptr::null_mut();

                let hr = SHCreateDataObject(
                    std::ptr::null(),
                    1,
                    apidl.as_ptr(),
                    std::ptr::null_mut(),
                    &iid_idataobject,
                    &mut data_obj,
                );

                if hr >= 0 && !data_obj.is_null() {
                    let hwnd = app_handle
                        .get_window("main")
                        .and_then(|w| w.hwnd().ok())
                        .map(|h| h.0 as _)
                        .unwrap_or(std::ptr::null_mut());

                    let mut effect: u32 = 0;
                    let _ = SHDoDragDrop(
                        hwnd,
                        data_obj,
                        std::ptr::null_mut(),
                        DROPEFFECT_COPY | DROPEFFECT_MOVE,
                        &mut effect,
                    );

                    // Release IDataObject (vtable slot 2 = IUnknown::Release)
                    let vtbl = *(data_obj as *mut *const usize);
                    let release: unsafe extern "system" fn(*mut c_void) -> u32 =
                        std::mem::transmute(*vtbl.add(2));
                    release(data_obj);
                }

                ILFree(pidl);
            }
        });
    }
    Ok(())
}
