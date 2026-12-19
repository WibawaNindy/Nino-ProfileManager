use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Mutex;

use tauri::{
    webview::DownloadEvent, AppHandle, Emitter, LogicalPosition, LogicalSize, Manager,
    WebviewBuilder, WebviewUrl,
};

use crate::models::{DetectedBrowser, Profile, RunningSession};

#[derive(Debug, Clone, Default)]
pub struct LastBounds {
    pub active_profile_id: Option<String>,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    pub visible: bool,
}

pub struct SessionManager {
    pub sessions: Mutex<HashMap<String, RunningSession>>,
    pub last_bounds: Mutex<LastBounds>,
}

impl SessionManager {
    pub fn new() -> Self {
        Self {
            sessions: Mutex::new(HashMap::new()),
            last_bounds: Mutex::new(LastBounds::default()),
        }
    }
}

pub fn detect_browsers() -> Vec<DetectedBrowser> {
    let mut found = Vec::new();
    let local_app_data = std::env::var("LOCALAPPDATA").unwrap_or_default();
    let program_files = std::env::var("ProgramFiles").unwrap_or_else(|_| r"C:\Program Files".to_string());
    let program_files_x86 =
        std::env::var("ProgramFiles(x86)").unwrap_or_else(|_| r"C:\Program Files (x86)".to_string());

    let candidates = [
        (
            "Google Chrome",
            format!(r"{program_files}\Google\Chrome\Application\chrome.exe"),
        ),
        (
            "Google Chrome (x86)",
            format!(r"{program_files_x86}\Google\Chrome\Application\chrome.exe"),
        ),
        (
            "Google Chrome (User)",
            format!(r"{local_app_data}\Google\Chrome\Application\chrome.exe"),
        ),
        (
            "Microsoft Edge",
            format!(r"{program_files_x86}\Microsoft\Edge\Application\msedge.exe"),
        ),
        (
            "Microsoft Edge (x64)",
            format!(r"{program_files}\Microsoft\Edge\Application\msedge.exe"),
        ),
        (
            "Brave Browser",
            format!(r"{program_files}\BraveSoftware\Brave-Browser\Application\brave.exe"),
        ),
        (
            "Brave Browser (User)",
            format!(r"{local_app_data}\BraveSoftware\Brave-Browser\Application\brave.exe"),
        ),
        (
            "Ungoogled Chromium",
            format!(r"{local_app_data}\Chromium\Application\chrome.exe"),
        ),
        (
            "Chromium",
            format!(r"{program_files}\Chromium\Application\chrome.exe"),
        ),
    ];

    for (name, path) in candidates {
        if !path.is_empty() && Path::new(&path).is_file() {
            found.push(DetectedBrowser {
                name: name.to_string(),
                path,
            });
        }
    }
    found
}

pub fn resolve_browser_exe(custom_path: &str) -> Result<String, String> {
    let trimmed = custom_path.trim();
    if !trimmed.is_empty() {
        if Path::new(trimmed).is_file() {
            return Ok(trimmed.to_string());
        }
        return Err(format!("Custom browser executable not found: {trimmed}"));
    }

    let detected = detect_browsers();
    detected
        .into_iter()
        .next()
        .map(|b| b.path)
        .ok_or_else(|| {
            "No Chromium browser (Chrome, Edge, Brave) detected. Please set a custom browser path in Settings."
                .to_string()
        })
}

pub fn profile_data_dir(app: &AppHandle, folder_slug: &str) -> Result<PathBuf, String> {
    let base = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Failed to resolve app_data_dir: {e}"))?;
    let dir = base.join("profiles").join(folder_slug);
    std::fs::create_dir_all(&dir).map_err(|e| format!("Failed to create profile dir: {e}"))?;
    Ok(dir)
}

fn unique_download_path(dir: &Path, file_name: &str) -> PathBuf {
    let candidate = dir.join(file_name);
    if !candidate.exists() {
        return candidate;
    }
    let stem = Path::new(file_name)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("download");
    let ext = Path::new(file_name)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("");
    for i in 1..1000 {
        let next_name = if ext.is_empty() {
            format!("{stem} ({i})")
        } else {
            format!("{stem} ({i}).{ext}")
        };
        let next_path = dir.join(next_name);
        if !next_path.exists() {
            return next_path;
        }
    }
    dir.join(file_name)
}

pub fn launch_or_focus(
    app: &AppHandle,
    sessions: &SessionManager,
    profile: &Profile,
    browser_mode: &str,
    browser_path: &str,
) -> Result<Option<u32>, String> {
    // 1. Check existing running session
    {
        let mut map = sessions.sessions.lock().map_err(|e| e.to_string())?;
        if let Some(existing) = map.get(&profile.id).cloned() {
            if existing.mode == "embedded" {
                if existing.launching {
                    return Ok(None);
                }
                if let Some(label) = &existing.window_label {
                    if let Some(wv) = app.get_webview(label) {
                        let _ = wv.show();
                        let _ = wv.set_focus();
                        return Ok(None);
                    }
                }
                map.remove(&profile.id);
            } else if let Some(pid) = existing.pid {
                if is_process_alive(pid) {
                    focus_process_window(pid);
                    return Ok(Some(pid));
                }
                map.remove(&profile.id);
            }
        }
    }

    // 2. Spawn new session
    let data_dir = profile_data_dir(app, &profile.folder_slug)?;

    if browser_mode == "embedded" {
        let label = format!("profile_{}", profile.id.replace('-', ""));
        let parsed_url: tauri::Url = profile
            .url
            .parse()
            .map_err(|e| format!("Invalid profile URL: {e}"))?;

        {
            let mut map = sessions.sessions.lock().map_err(|e| e.to_string())?;
            map.insert(
                profile.id.clone(),
                RunningSession {
                    pid: None,
                    window_label: Some(label.clone()),
                    mode: "embedded".to_string(),
                    launching: true,
                },
            );
        }

        let app_handle = app.clone();
        let profile_id = profile.id.clone();
        let _ = app.run_on_main_thread(move || {
            let mut created = false;
            if let Some(main_window) = app_handle.get_window("main") {
                let initial_bounds = app_handle
                    .try_state::<SessionManager>()
                    .and_then(|mgr| mgr.last_bounds.lock().ok().map(|b| b.clone()))
                    .unwrap_or_default();

                let use_active_bounds = initial_bounds.visible
                    && initial_bounds.active_profile_id.as_deref() == Some(profile_id.as_str())
                    && initial_bounds.width > 1.0
                    && initial_bounds.height > 1.0;

                let (pos, size) = if use_active_bounds {
                    (
                        LogicalPosition::new(initial_bounds.x, initial_bounds.y),
                        LogicalSize::new(initial_bounds.width, initial_bounds.height),
                    )
                } else {
                    (
                        LogicalPosition::new(0.0, 82.0),
                        LogicalSize::new(800.0, 500.0),
                    )
                };

                let dl_app = app_handle.clone();
                let wv_builder = WebviewBuilder::new(&label, WebviewUrl::External(parsed_url))
                    .data_directory(data_dir)
                    .disable_drag_drop_handler()
                    .on_new_window(|_url, _features| tauri::webview::NewWindowResponse::Allow)
                    .on_download(move |_webview, event| {
                        match event {
                            DownloadEvent::Requested { url: _, destination } => {
                                let base_dir = dl_app
                                    .path()
                                    .download_dir()
                                    .or_else(|_| {
                                        dl_app.path().app_data_dir().map(|d| d.join("downloads"))
                                    });
                                if let Ok(dir) = base_dir {
                                    let _ = std::fs::create_dir_all(&dir);
                                    let file_name = destination
                                        .file_name()
                                        .map(|n| n.to_string_lossy().to_string())
                                        .filter(|n| !n.is_empty())
                                        .unwrap_or_else(|| "download".to_string());
                                    let unique = unique_download_path(&dir, &file_name);
                                    let full_path = unique.to_string_lossy().to_string();
                                    let display_name = unique
                                        .file_name()
                                        .map(|n| n.to_string_lossy().to_string())
                                        .unwrap_or(file_name);
                                    *destination = unique;
                                    let _ = dl_app.emit(
                                        "download-started",
                                        serde_json::json!({ "name": display_name, "path": full_path }),
                                    );
                                }
                                true
                            }
                            DownloadEvent::Finished {
                                url: _,
                                path,
                                success,
                            } => {
                                let full_path = path
                                    .as_ref()
                                    .map(|p| p.to_string_lossy().to_string())
                                    .unwrap_or_default();
                                let name = path
                                    .as_ref()
                                    .and_then(|p| p.file_name())
                                    .map(|n| n.to_string_lossy().to_string())
                                    .unwrap_or_default();
                                let _ = dl_app.emit(
                                    "download-finished",
                                    serde_json::json!({ "name": name, "path": full_path, "success": success }),
                                );
                                true
                            }
                            _ => true,
                        }
                    });

                if let Ok(wv) = main_window.add_child(wv_builder, pos, size) {
                    created = true;
                    if use_active_bounds {
                        let _ = wv.show();
                        let _ = wv.set_focus();
                    } else {
                        let _ = wv.hide();
                    }
                }
            }

            if let Some(mgr) = app_handle.try_state::<SessionManager>() {
                if let Ok(mut map) = mgr.sessions.lock() {
                    if created {
                        if let Some(sess) = map.get_mut(&profile_id) {
                            sess.launching = false;
                        }
                    } else {
                        map.remove(&profile_id);
                    }
                }
            }
            let _ = app_handle.emit("webview-ready", &profile_id);
        });

        return Ok(None);
    }

    // Default: External Chromium process
    let exe = resolve_browser_exe(browser_path)?;
    let mut cmd = Command::new(&exe);
    cmd.arg(format!("--user-data-dir={}", data_dir.to_string_lossy()))
        .arg("--no-first-run")
        .arg("--no-default-browser-check");

    if profile.app_mode {
        cmd.arg(format!("--app={}", profile.url));
    } else {
        cmd.arg(&profile.url);
    }

    let child = cmd
        .spawn()
        .map_err(|e| format!("Failed to launch browser ({exe}): {e}"))?;
    let pid = child.id();

    let mut map = sessions.sessions.lock().map_err(|e| e.to_string())?;
    map.insert(
        profile.id.clone(),
        RunningSession {
            pid: Some(pid),
            window_label: None,
            mode: "external".to_string(),
            launching: false,
        },
    );

    Ok(Some(pid))
}

pub fn stop_session(
    app: &AppHandle,
    sessions: &SessionManager,
    profile_id: &str,
) -> Result<(), String> {
    let removed = {
        let mut map = sessions.sessions.lock().map_err(|e| e.to_string())?;
        map.remove(profile_id)
    };

    if let Some(session) = removed {
        if session.mode == "embedded" {
            if let Some(label) = session.window_label {
                let app_handle = app.clone();
                let _ = app.run_on_main_thread(move || {
                    if let Some(wv) = app_handle.get_webview(&label) {
                        let _ = wv.close();
                    }
                });
            }
        } else if let Some(pid) = session.pid {
            kill_process(pid);
        }
    }
    Ok(())
}

pub fn sync_embedded_bounds(
    app: &AppHandle,
    sessions: &SessionManager,
    active_profile_id: Option<&str>,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    visible: bool,
) -> Result<(), String> {
    if let Ok(mut bounds) = sessions.last_bounds.lock() {
        bounds.active_profile_id = active_profile_id.map(|s| s.to_string());
        bounds.x = x;
        bounds.y = y;
        bounds.width = width;
        bounds.height = height;
        bounds.visible = visible;
    }

    let app_handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        let Some(mgr) = app_handle.try_state::<SessionManager>() else {
            return;
        };
        let bounds = mgr
            .last_bounds
            .lock()
            .map(|b| b.clone())
            .unwrap_or_default();

        let targets: Vec<(String, String)> = mgr
            .sessions
            .lock()
            .map(|map| {
                map.iter()
                    .filter(|(_, s)| s.mode == "embedded")
                    .filter_map(|(id, s)| s.window_label.as_ref().map(|l| (id.clone(), l.clone())))
                    .collect()
            })
            .unwrap_or_default();

        for (id, label) in targets {
            let Some(wv) = app_handle.get_webview(&label) else {
                continue;
            };
            if bounds.visible
                && bounds.active_profile_id.as_deref() == Some(id.as_str())
                && bounds.width > 1.0
                && bounds.height > 1.0
            {
                let _ = wv.set_position(LogicalPosition::new(bounds.x, bounds.y));
                let _ = wv.set_size(LogicalSize::new(bounds.width, bounds.height));
                let _ = wv.show();
            } else {
                let _ = wv.hide();
            }
        }
    });
    Ok(())
}

pub fn navigate_embedded(
    app: &AppHandle,
    sessions: &SessionManager,
    profile_id: &str,
    action: &str,
) -> Result<(), String> {
    let map = sessions.sessions.lock().map_err(|e| e.to_string())?;
    if let Some(session) = map.get(profile_id) {
        if session.mode == "embedded" {
            if let Some(label) = &session.window_label {
                if let Some(wv) = app.get_webview(label) {
                    let script = match action {
                        "back" => "window.history.back()",
                        "forward" => "window.history.forward()",
                        "reload" => "window.location.reload()",
                        _ => return Ok(()),
                    };
                    let _ = wv.eval(script);
                }
            }
        }
    }
    Ok(())
}

pub fn is_session_alive(app: &AppHandle, session: &RunningSession) -> bool {
    if session.mode == "embedded" {
        if session.launching {
            return true;
        }
        if let Some(label) = &session.window_label {
            return app.get_webview(label).is_some();
        }
        return false;
    }
    if let Some(pid) = session.pid {
        return is_process_alive(pid);
    }
    false
}

#[cfg(windows)]
pub fn is_process_alive(pid: u32) -> bool {
    use windows_sys::Win32::Foundation::{CloseHandle, STILL_ACTIVE};
    use windows_sys::Win32::System::Threading::{
        GetExitCodeProcess, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION,
    };

    unsafe {
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if handle.is_null() {
            return false;
        }
        let mut exit_code: u32 = 0;
        let ok = GetExitCodeProcess(handle, &mut exit_code);
        CloseHandle(handle);
        ok != 0 && exit_code == STILL_ACTIVE as u32
    }
}

#[cfg(not(windows))]
pub fn is_process_alive(_pid: u32) -> bool {
    false
}

#[cfg(windows)]
pub fn focus_process_window(pid: u32) {
    use windows_sys::Win32::Foundation::{BOOL, HWND, LPARAM};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetWindowThreadProcessId, IsIconic, IsWindowVisible, SetForegroundWindow,
        ShowWindow, SW_RESTORE,
    };

    struct SearchState {
        target_pid: u32,
        found_hwnd: HWND,
    }

    unsafe extern "system" fn enum_cb(hwnd: HWND, lparam: LPARAM) -> BOOL {
        let state = &mut *(lparam as *mut SearchState);
        if IsWindowVisible(hwnd) == 0 {
            return 1;
        }
        let mut win_pid: u32 = 0;
        GetWindowThreadProcessId(hwnd, &mut win_pid);
        if win_pid == state.target_pid {
            state.found_hwnd = hwnd;
            return 0;
        }
        1
    }

    unsafe {
        let mut state = SearchState {
            target_pid: pid,
            found_hwnd: std::ptr::null_mut(),
        };
        EnumWindows(Some(enum_cb), &mut state as *mut SearchState as LPARAM);
        if !state.found_hwnd.is_null() {
            if IsIconic(state.found_hwnd) != 0 {
                ShowWindow(state.found_hwnd, SW_RESTORE);
            }
            SetForegroundWindow(state.found_hwnd);
        }
    }
}

#[cfg(not(windows))]
pub fn focus_process_window(_pid: u32) {}

#[cfg(windows)]
fn kill_process(pid: u32) {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    let _ = Command::new("taskkill")
        .args(["/PID", &pid.to_string(), "/T"])
        .creation_flags(CREATE_NO_WINDOW)
        .status();

    std::thread::sleep(std::time::Duration::from_millis(250));

    if is_process_alive(pid) {
        let _ = Command::new("taskkill")
            .args(["/PID", &pid.to_string(), "/T", "/F"])
            .creation_flags(CREATE_NO_WINDOW)
            .status();
    }
}

#[cfg(not(windows))]
fn kill_process(_pid: u32) {}
