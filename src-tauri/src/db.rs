use std::path::Path;
use std::sync::Mutex;

use rusqlite::{params, Connection, OptionalExtension};
use url::Url;
use uuid::Uuid;

use crate::models::{
    AppSettings, CreateProfileInput, PartialAppSettings, Profile, UpdateProfileInput,
};

pub struct Database {
    pub conn: Mutex<Connection>,
}

impl Database {
    pub fn init(db_path: &Path) -> Result<Self, String> {
        if let Some(parent) = db_path.parent() {
            std::fs::create_dir_all(parent).map_err(|e| format!("Failed to create db dir: {e}"))?;
        }

        let conn =
            Connection::open(db_path).map_err(|e| format!("Failed to open SQLite db: {e}"))?;

        conn.execute_batch(
            "
            PRAGMA journal_mode = WAL;
            PRAGMA synchronous = NORMAL;
            PRAGMA foreign_keys = ON;
            PRAGMA busy_timeout = 5000;

            CREATE TABLE IF NOT EXISTS profiles (
                id           TEXT PRIMARY KEY,
                name         TEXT NOT NULL,
                url          TEXT NOT NULL,
                domain       TEXT NOT NULL,
                email        TEXT NOT NULL DEFAULT '',
                folder_slug  TEXT NOT NULL UNIQUE,
                note         TEXT NOT NULL DEFAULT '',
                limit_until  INTEGER NULL,
                app_mode     INTEGER NOT NULL DEFAULT 0,
                created_at   INTEGER NOT NULL,
                updated_at   INTEGER NOT NULL
            );

            CREATE INDEX IF NOT EXISTS idx_profiles_domain ON profiles(domain);
            CREATE INDEX IF NOT EXISTS idx_profiles_limit_until ON profiles(limit_until);

            CREATE TABLE IF NOT EXISTS app_settings (
                key   TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );
            ",
        )
        .map_err(|e| format!("Failed to run migrations: {e}"))?;

        let db = Self {
            conn: Mutex::new(conn),
        };
        db.seed_default_settings()?;
        Ok(db)
    }

    fn seed_default_settings(&self) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let defaults = [
            ("language", "en"),
            ("sort_mode", "group-web"),
            ("selected_domain", "all"),
            ("browser_mode", "external"),
            ("browser_path", ""),
            ("close_to_tray", "false"),
        ];
        for (k, v) in defaults {
            conn.execute(
                "INSERT OR IGNORE INTO app_settings (key, value) VALUES (?1, ?2)",
                params![k, v],
            )
            .map_err(|e| e.to_string())?;
        }
        Ok(())
    }

    pub fn list_profiles(&self) -> Result<Vec<Profile>, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let mut stmt = conn
            .prepare(
                "SELECT id, name, url, domain, email, folder_slug, note, limit_until, app_mode, created_at, updated_at
                 FROM profiles
                 ORDER BY created_at ASC",
            )
            .map_err(|e| e.to_string())?;

        let rows = stmt
            .query_map([], |row| {
                Ok(Profile {
                    id: row.get(0)?,
                    name: row.get(1)?,
                    url: row.get(2)?,
                    domain: row.get(3)?,
                    email: row.get(4)?,
                    folder_slug: row.get(5)?,
                    note: row.get(6)?,
                    limit_until: row.get(7)?,
                    app_mode: row.get::<_, i64>(8)? != 0,
                    created_at: row.get(9)?,
                    updated_at: row.get(10)?,
                })
            })
            .map_err(|e| e.to_string())?;

        let mut list = Vec::new();
        for item in rows {
            list.push(item.map_err(|e| e.to_string())?);
        }
        Ok(list)
    }

    pub fn get_profile(&self, id: &str) -> Result<Profile, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.query_row(
            "SELECT id, name, url, domain, email, folder_slug, note, limit_until, app_mode, created_at, updated_at
             FROM profiles WHERE id = ?1",
            params![id],
            |row| {
                Ok(Profile {
                    id: row.get(0)?,
                    name: row.get(1)?,
                    url: row.get(2)?,
                    domain: row.get(3)?,
                    email: row.get(4)?,
                    folder_slug: row.get(5)?,
                    note: row.get(6)?,
                    limit_until: row.get(7)?,
                    app_mode: row.get::<_, i64>(8)? != 0,
                    created_at: row.get(9)?,
                    updated_at: row.get(10)?,
                })
            },
        )
        .optional()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| format!("Profile not found: {id}"))
    }

    pub fn create_profile(&self, input: CreateProfileInput) -> Result<Profile, String> {
        let name = input.name.trim().to_string();
        if name.is_empty() {
            return Err("Profile name is required".to_string());
        }
        let url = normalize_url(&input.url)?;
        let domain = extract_domain(&url);
        let slug = validate_slug(&input.folder_slug)?;
        let email = input.email.unwrap_or_default().trim().to_string();
        let note = input.note.unwrap_or_default().trim().to_string();
        let app_mode = input.app_mode.unwrap_or(false);
        let now = now_utc_ms();
        let id = Uuid::new_v4().to_string();

        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let exists: Option<String> = conn
            .query_row(
                "SELECT id FROM profiles WHERE folder_slug = ?1",
                params![&slug],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| e.to_string())?;

        if exists.is_some() {
            return Err(format!("Data directory '{slug}' is already in use"));
        }

        conn.execute(
            "INSERT INTO profiles (id, name, url, domain, email, folder_slug, note, limit_until, app_mode, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
            params![
                &id,
                &name,
                &url,
                &domain,
                &email,
                &slug,
                &note,
                input.limit_until,
                if app_mode { 1 } else { 0 },
                now,
                now
            ],
        )
        .map_err(|e| e.to_string())?;

        Ok(Profile {
            id,
            name,
            url,
            domain,
            email,
            folder_slug: slug,
            note,
            limit_until: input.limit_until,
            app_mode,
            created_at: now,
            updated_at: now,
        })
    }

    pub fn update_profile(&self, id: &str, input: UpdateProfileInput) -> Result<Profile, String> {
        let name = input.name.trim().to_string();
        if name.is_empty() {
            return Err("Profile name is required".to_string());
        }
        let url = normalize_url(&input.url)?;
        let domain = extract_domain(&url);
        let slug = validate_slug(&input.folder_slug)?;
        let email = input.email.unwrap_or_default().trim().to_string();
        let note = input.note.unwrap_or_default().trim().to_string();
        let app_mode = input.app_mode.unwrap_or(false);
        let now = now_utc_ms();

        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let exists: Option<String> = conn
            .query_row(
                "SELECT id FROM profiles WHERE folder_slug = ?1 AND id != ?2",
                params![&slug, id],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| e.to_string())?;

        if exists.is_some() {
            return Err(format!("Data directory '{slug}' is already in use"));
        }

        let affected = conn
            .execute(
                "UPDATE profiles
                 SET name = ?1, url = ?2, domain = ?3, email = ?4, folder_slug = ?5,
                     note = ?6, limit_until = ?7, app_mode = ?8, updated_at = ?9
                 WHERE id = ?10",
                params![
                    &name,
                    &url,
                    &domain,
                    &email,
                    &slug,
                    &note,
                    input.limit_until,
                    if app_mode { 1 } else { 0 },
                    now,
                    id
                ],
            )
            .map_err(|e| e.to_string())?;

        if affected == 0 {
            return Err(format!("Profile not found: {id}"));
        }
        drop(conn);
        self.get_profile(id)
    }

    pub fn delete_profile(&self, id: &str) -> Result<Profile, String> {
        let profile = self.get_profile(id)?;
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute("DELETE FROM profiles WHERE id = ?1", params![id])
            .map_err(|e| e.to_string())?;
        Ok(profile)
    }

    pub fn update_note_and_limit(
        &self,
        id: &str,
        note: String,
        is_limited: bool,
        limit_until: Option<i64>,
    ) -> Result<Profile, String> {
        let now = now_utc_ms();
        let resolved_limit = if is_limited {
            Some(limit_until.unwrap_or(now + 3 * 3600 * 1000))
        } else {
            None
        };

        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let affected = conn
            .execute(
                "UPDATE profiles SET note = ?1, limit_until = ?2, updated_at = ?3 WHERE id = ?4",
                params![note.trim(), resolved_limit, now, id],
            )
            .map_err(|e| e.to_string())?;

        if affected == 0 {
            return Err(format!("Profile not found: {id}"));
        }
        drop(conn);
        self.get_profile(id)
    }

    pub fn clear_expired_limits(&self, now_ms: i64) -> Result<Vec<(String, String)>, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let mut stmt = conn
            .prepare("SELECT id, name FROM profiles WHERE limit_until IS NOT NULL AND limit_until <= ?1")
            .map_err(|e| e.to_string())?;

        let expired: Vec<(String, String)> = stmt
            .query_map(params![now_ms], |row| Ok((row.get(0)?, row.get(1)?)))
            .map_err(|e| e.to_string())?
            .filter_map(Result::ok)
            .collect();

        if !expired.is_empty() {
            conn.execute(
                "UPDATE profiles SET limit_until = NULL, updated_at = ?1 WHERE limit_until IS NOT NULL AND limit_until <= ?1",
                params![now_ms],
            )
            .map_err(|e| e.to_string())?;
        }
        Ok(expired)
    }

    pub fn get_settings(&self) -> Result<AppSettings, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let mut stmt = conn
            .prepare("SELECT key, value FROM app_settings")
            .map_err(|e| e.to_string())?;

        let mut settings = AppSettings::default();
        let rows = stmt
            .query_map([], |row| {
                Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
            })
            .map_err(|e| e.to_string())?;

        for row in rows.flatten() {
            match row.0.as_str() {
                "language" => settings.language = row.1,
                "sort_mode" => settings.sort_mode = row.1,
                "selected_domain" => settings.selected_domain = row.1,
                "browser_mode" => settings.browser_mode = row.1,
                "browser_path" => settings.browser_path = row.1,
                "close_to_tray" => settings.close_to_tray = row.1 == "true",
                _ => {}
            }
        }
        Ok(settings)
    }

    pub fn save_settings(&self, partial: PartialAppSettings) -> Result<AppSettings, String> {
        {
            let conn = self.conn.lock().map_err(|e| e.to_string())?;
            let upsert = |k: &str, v: &str| -> Result<(), String> {
                conn.execute(
                    "INSERT INTO app_settings (key, value) VALUES (?1, ?2)
                     ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                    params![k, v],
                )
                .map_err(|e| e.to_string())?;
                Ok(())
            };

            if let Some(lang) = partial.language {
                if lang == "en" || lang == "id" {
                    upsert("language", &lang)?;
                }
            }
            if let Some(sort) = partial.sort_mode {
                upsert("sort_mode", &sort)?;
            }
            if let Some(domain) = partial.selected_domain {
                upsert("selected_domain", &domain)?;
            }
            if let Some(mode) = partial.browser_mode {
                if mode == "external" || mode == "embedded" {
                    upsert("browser_mode", &mode)?;
                }
            }
            if let Some(path) = partial.browser_path {
                upsert("browser_path", path.trim())?;
            }
            if let Some(tray) = partial.close_to_tray {
                upsert("close_to_tray", if tray { "true" } else { "false" })?;
            }
        }
        self.get_settings()
    }
}

pub fn now_utc_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

pub fn normalize_url(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("Target URL is required".to_string());
    }
    let with_scheme = if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
        trimmed.to_string()
    } else {
        format!("https://{trimmed}")
    };
    let parsed = Url::parse(&with_scheme).map_err(|_| "Invalid URL format".to_string())?;
    Ok(parsed.to_string())
}

pub fn extract_domain(raw_url: &str) -> String {
    if let Ok(parsed) = Url::parse(raw_url) {
        if let Some(host) = parsed.host_str() {
            return host.strip_prefix("www.").unwrap_or(host).to_lowercase();
        }
    }
    "unknown".to_string()
}

pub fn validate_slug(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim().trim_start_matches("profiles/").trim_start_matches("profiles\\");
    if trimmed.is_empty() {
        return Err("Data directory slug is required".to_string());
    }
    if trimmed.contains("..") || trimmed.contains('/') || trimmed.contains('\\') {
        return Err("Invalid data directory name (path traversal not allowed)".to_string());
    }
    let sanitized: String = trimmed
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '_' || c == '-' {
                c.to_ascii_lowercase()
            } else {
                '_'
            }
        })
        .collect();
    if sanitized.is_empty() {
        return Err("Invalid data directory slug".to_string());
    }
    Ok(sanitized)
}
