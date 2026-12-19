<div align="center">

![Profile Manager Banner](./docs/banner.png)

# Profile Manager

**Lightweight Windows desktop utility to manage multiple isolated AI & web accounts in one clean, tabbed interface.**

Built with **Rust + Tauri v2 + SQLite (WAL) + TypeScript**.

</div>

---

## ✨ Features

- **100% Isolated Sessions (`--user-data-dir`)**: Every profile has its own dedicated cookies, login session, cache, and local storage (`%APPDATA%\com.nino.profilemanager\profiles\<slug>`). Log in once per account without ever mixing sessions.
- **Two Launch Modes**:
  - **Embedded WebView2 (In-Tab)**: Opens websites directly inside tabs within the app, complete with `←`, `→`, `↻` navigation, native Google OAuth popup support, and HTML5 drag-and-drop file uploads.
  - **External Chromium (Recommended for strict Cloudflare/OAuth)**: Launches Chrome, Edge, Brave, or Ungoogled Chromium with isolated `--user-data-dir` and tracks the process PID.
- **Real-Time Cooldown & Limit Tracking**:
  - Mark accounts as `LIMITED` (muted slate-gray row) with an optional reset time (`HH:MM`, defaults to `+3h`).
  - Persisted as **UTC epoch milliseconds** in SQLite so countdowns remain accurate even after closing the app or restarting Windows.
  - Automatic 1-second background scheduler restores expired profiles to `READY` (green), sorts them to the top, and triggers a **Windows Toast Notification**.
- **Smart Profile Switching**: When viewing a limited profile tab, click **`Switch to Ready Profile →`** to jump to another `READY` account on the same domain first.
- **Unified Downloads & Drag-and-Drop**:
  - Downloads from any profile are saved to your shared Windows `Downloads` folder (auto-renamed if duplicate).
  - Built-in **Downloads** popover with status indicator, **Show in Explorer**, and **native Windows drag-and-drop** directly from the Downloads list into any open tab or external app.
- **Quick Notes, Search, Sort & Filter**:
  - Inline notes per profile (indexed by real-time search).
  - Unified `Sort` popover: `Group by Website`, `Status (Ready First)`, `Website (A–Z)`, `Name (A–Z)`, and dynamic domain filtering.
- **Bilingual UI (`EN` / `ID`)**: Instant switching between **English** and **Bahasa Indonesia**, saved locally in SQLite.

---

## 🚀 How to Use

1. **Create a Profile**:
   - Click **`+ New Profile`**.
   - Enter a **Profile Name**, pick or type a **Target URL** (quick chips: `claude.ai`, `chatgpt.com`, `gemini.google.com`, `chat.deepseek.com`, `perplexity.ai`), and optionally add an **Account / Email** and **Note**.
   - Click **Create Profile**.
2. **Launch & Manage Tabs**:
   - Click **`▶ Launch`** to open the profile in a new tab.
   - Switch between tabs at the top, drag tabs to reorder them, or click **`+`** to open another profile.
3. **Track Limits & Notes**:
   - Click **`Terminate`** inside a tab (or click the **Status** / **Notes** column in the main table) to add a note and mark the profile as **Limited**.
   - Once the reset time is reached, the profile automatically turns **`READY`** again.
4. **Downloads & Drag-and-Drop**:
   - Click the **Downloads** icon (top bar) to see downloaded files, reveal them in Explorer, or **drag & drop** a downloaded file directly into another tab or app.
5. **Settings (⚙)**:
   - Switch **Display Language** (`English` / `Indonesia`), **Browser Launch Mode** (`Embedded WebView2` / `External Chromium`), custom browser executable path, and **Minimize to system tray**.

---

## 🛠️ Build from Source

### Prerequisites
- **Node.js** (v18+)
- **Rust** (`rustup` stable `x86_64-pc-windows-msvc`)
- **Visual Studio 2022 Build Tools** with **Desktop development with C++** & **Windows 10/11 SDK**

### Development & Production Build
```powershell
# 1. Install frontend dependencies
npm install

# 2. Run in development mode
npm run tauri dev

# 3. Build Windows .exe and NSIS installer
npm run tauri build
```

The compiled executable and installer will be generated at:
- `src-tauri/target/release/profile-manager.exe`
- `src-tauri/target/release/bundle/nsis/Profile Manager_1.0.0_x64-setup.exe`

---

## 📁 Project Structure

```text
├── src/                  # Frontend (TypeScript, Vite, CSS, i18n)
│   ├── index.html
│   ├── styles.css
│   ├── i18n.ts
│   ├── logos.ts
│   ├── state.ts
│   └── main.ts
├── src-tauri/            # Backend (Rust + Tauri v2 + SQLite WAL)
│   ├── Cargo.toml
│   ├── tauri.conf.json
│   └── src/
│       ├── main.rs
│       ├── lib.rs
│       ├── db.rs
│       ├── models.rs
│       ├── launcher.rs
│       ├── scheduler.rs
│       ├── favicon.rs
│       └── commands.rs
└── docs/
    └── banner.png
```
