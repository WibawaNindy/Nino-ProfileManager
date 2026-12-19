use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Profile {
    pub id: String,
    pub name: String,
    pub url: String,
    pub domain: String,
    pub email: String,
    pub folder_slug: String,
    pub note: String,
    pub limit_until: Option<i64>,
    pub app_mode: bool,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileWithRuntime {
    #[serde(flatten)]
    pub profile: Profile,
    pub is_running: bool,
    pub pid: Option<u32>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateProfileInput {
    pub name: String,
    pub url: String,
    pub email: Option<String>,
    pub folder_slug: String,
    pub note: Option<String>,
    pub limit_until: Option<i64>,
    pub app_mode: Option<bool>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateProfileInput {
    pub name: String,
    pub url: String,
    pub email: Option<String>,
    pub folder_slug: String,
    pub note: Option<String>,
    pub limit_until: Option<i64>,
    pub app_mode: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    pub language: String,
    pub sort_mode: String,
    pub selected_domain: String,
    pub browser_mode: String,
    pub browser_path: String,
    pub close_to_tray: bool,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            language: "en".to_string(),
            sort_mode: "group-web".to_string(),
            selected_domain: "all".to_string(),
            browser_mode: "external".to_string(),
            browser_path: String::new(),
            close_to_tray: false,
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PartialAppSettings {
    pub language: Option<String>,
    pub sort_mode: Option<String>,
    pub selected_domain: Option<String>,
    pub browser_mode: Option<String>,
    pub browser_path: Option<String>,
    pub close_to_tray: Option<bool>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DetectedBrowser {
    pub name: String,
    pub path: String,
}

#[derive(Debug, Clone)]
pub struct RunningSession {
    pub pid: Option<u32>,
    pub window_label: Option<String>,
    pub mode: String,
    pub launching: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileReadyPayload {
    pub id: String,
    pub name: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileStoppedPayload {
    pub id: String,
}
