# Profile Manager — Spesifikasi Proyek & Master Prompt Lengkap

Dokumen ini merangkum alur proyek dari konsep awal hingga desain final, beserta **Master Prompt** siap pakai untuk membangun aplikasi desktop Windows (`.exe`) **Profile Manager** menggunakan **Rust + Tauri v2** yang sesuai dengan mockup final (`claudevault-mockup.html`).

---

## Bagian 1: Ringkasan Konsep, Alur Kerja & Keputusan Desain

### 1.1 Konsep Inti
**Profile Manager** adalah utilitas desktop Windows ringan untuk mengelola banyak akun AI/web (Claude, ChatGPT, Gemini, DeepSeek, Perplexity, atau URL kustom lainnya) dalam satu aplikasi bertab yang bersih dan padat informasi—terinspirasi dari kerapian tabel *multi-profile browser manager* (seperti Nstbrowser), tetapi dibuat jauh lebih ringkas dan fokus pada **isolasi sesi login**, **pelacakan limit/cooldown**, dan **catatan cepat per profil**.

### 1.2 Alur Aplikasi dari Awal sampai Akhir (User Flow)

1. **Membuka Aplikasi (`Profiles` / Main Menu):**
   - Aplikasi terbuka di tab utama **`Profiles`** (pinned di paling kiri) dengan daftar seluruh profil dalam format tabel datar.
   - Secara default, profil dikelompokkan berdasarkan domain website (`Group by Website`) dan profil yang berstatus **`READY` (Hijau)** selalu berada di atas profil **`LIMITED` (Abu-abu)**.
   - Bahasa tampilan default adalah **English** (`en`), dan dapat diganti kapan saja ke **Bahasa Indonesia** (`id`) melalui ikon **Settings** atau tombol **`EN / ID`** di status bar bawah.

2. **Menambahkan Profil Baru:**
   - Pengguna menekan **`+ New Profile`**.
   - Saat mengetik/memilih **Target URL** (atau klik chip cepat: `claude.ai`, `chatgpt.com`, `gemini.google.com`, `chat.deepseek.com`, `perplexity.ai`), **kotak logo di kiri input langsung berubah secara real-time**.
   - Nama profil otomatis menghasilkan slug folder data terisolasi (`--user-data-dir=profiles/<slug>`), tetapi tetap bisa diedit manual.
   - Pengguna bisa langsung menambahkan email akun, catatan (`Note`), serta menandai status awal jika sedang limit.

3. **Menjalankan Profil (1 Tab = 1 Profil Terisolasi):**
   - Pengguna menekan **`Launch`** (atau ikon **`+`** di tab strip atas).
   - Profil terbuka sebagai **tab baru** (atau jendela Chromium terisolasi—lihat opsi arsitektur pada Master Prompt) dengan **penanda nama profil, titik status, dan logo website** langsung di tab.
   - Status di Main Menu otomatis berubah menjadi **`RUNNING`**, tombol **`Launch`** berubah menjadi **`Open Tab`** dan **`Stop`** untuk mencegah *double-open* folder profil yang sama.
   - Setiap profil memiliki *cookie*, *session login*, dan *local storage* terpisah total sehingga akun cukup login sekali.

4. **Mengelola Limit & Catatan (`Terminate` / `Note`):**
   - Saat akun mencapai batas pemakaian (limit), pengguna menekan tombol **`Terminate`** di dalam tab (atau mengklik kolom **`Notes`** / badge **`Status`** langsung di Main Menu).
   - Di popover ringkas tersebut, pengguna dapat:
     - Menulis **Note** (langsung tampil di tabel Main Menu dan ikut terindeks pencarian).
     - Mencentang **`Mark as limited (muted gray)`** dan opsional mengisi jam reset lokal (`HH:MM`; jika dikosongkan otomatis default `+3 jam`).
     - Memilih **`Save Note`** (tab tetap terbuka) atau **`Terminate`** (simpan perubahan, tutup sesi profil, kembali ke tab Main Menu/tab lain).

5. **Status Visual & Pemulihan Otomatis (Real-Time):**
   - Profil **LIMIT** berubah menjadi **abu-abu (Slate Gray)** beserta logo & teks yang diredupkan agar profil **READY (Hijau)** langsung menonjol.
   - Saat sedang membuka tab profil yang **LIMIT**, muncul banner abu-abu dengan countdown, catatan, tombol **`Edit Note`**, dan tombol hijau **`Switch to Ready Profile ->`** yang secara pintar memprioritaskan akun **READY** lain dari **website/domain yang sama** terlebih dahulu.
   - Timer dicek tiap `1 detik` berdasarkan **UTC epoch timestamp** (bukan sekadar countdown di RAM), sehingga akurat walau aplikasi sempat ditutup.
   - Begitu `waktu_sekarang >= limit_until`, profil otomatis berubah kembali menjadi **HIJAU (`READY`)**, naik ke urutan atas, dan memicu **notifikasi toast** (in-app + Windows Toast) lengkap dengan tombol **`Open Tab`**.

6. **Pencarian, Pengurutan & Penyimpanan Preferensi:**
   - Toolbar atas dibuat minimalis **1 baris**: kolom pencarian + **1 tombol dropdown `Sort`** terpadu.
   - Di dalam **`Sort`**, pengguna memilih mode urutan (`Group by Website`, `Status`, `Website A-Z`, `Name A-Z`) sekaligus filter website dinamis, lalu klik **`Save`** agar preferensi tersimpan permanen.

### 1.3 Log Keputusan Desain (Penting agar AI Tidak Salah Arah)
- **Tidak memakai gaya kartu besar / "AI slop":** Gunakan tabel baris datar bergaya utilitas Windows 11 mode terang, tanpa gradien, tanpa panel log CLI tempelan, dan tanpa elemen dekoratif berlebihan.
- **Status LIMIT memakai Abu-abu (`Slate Gray`), BUKAN Merah:** Warna merah (`#DC2626`) dikhususkan hanya untuk aksi destruktif (`Delete` dan `Terminate`).
- **Kontrol di dalam tab disederhanakan menjadi `Terminate & Note`:** Tidak ada deretan tombol preset timer rumit (`+10s`, `+2h`, `+3h`, `+5h`) atau tombol simulasi pesan limit di area browser.
- **Filter & sortir digabung ke 1 menu dropdown `Sort`:** Tidak menggunakan bar filter kedua di bawah toolbar.
- **Penamaan tombol natural & siap publikasi:** Gunakan **`Open Tab` / `Buka Tab`** (bukan `Focus` / `Fokus`), **`Stop` / `Tutup`**, **`Launch` / `Jalankan`**, dan **`Terminate`**.
- **Bahasa default `English` (`en`)** dengan dukungan penuh **`Bahasa Indonesia` (`id`)** yang tersimpan lokal.
- **Tanpa dialog bawaan browser:** Jangan gunakan `alert()` atau `confirm()`; semua konfirmasi hapus/reset memakai modal kustom.

---

## Bagian 2: Master Prompt (Salin Langsung ke AI Coding Tool)

Salin seluruh teks di dalam blok berikut saat meminta AI membangun kode proyek aslinya:

````text
Bertindaklah sebagai Senior Rust Desktop Engineer dan UI/UX Engineer. Bangun aplikasi desktop Windows (.exe) bernama **"Profile Manager"** menggunakan **Rust + Tauri v2** (frontend ringan HTML/CSS/TypeScript atau Vanilla JS/TS tanpa framework berat) dengan spesifikasi arsitektur, alur kerja, database, dan desain UI eksak di bawah ini.

======================================================================
1. TUJUAN PROYEK & PRINSIP ARSITEKTUR
======================================================================
Bangun pengelola banyak profil browser Chromium/WebView yang ringan, cepat, stabil, hemat RAM, dan siap distribusi untuk penggunaan harian (multi-akun Claude, ChatGPT, Gemini, DeepSeek, Perplexity, dan URL kustom).

Gunakan **Tauri v2 (Rust backend + web frontend)**:
- Database lokal: **SQLite** menggunakan crate `rusqlite` (dengan `bundled` feature dan mode **WAL** diaktifkan agar pembacaan timer dan penulisan catatan berjalan mulus secara konkuren).
- Penyimpanan waktu limit: WAJIB simpan sebagai **UTC epoch milliseconds (INTEGER)** di `limit_until` agar countdown tetap akurat meskipun aplikasi ditutup atau komputer restart.
- Zona waktu tampilan: otomatis membaca zona waktu lokal sistem pengguna.
- Hindari dialog native browser (`alert()`, `confirm()`, `prompt()`); gunakan modal konfirmasi kustom.

STRATEGI ISOLASI BROWSER (WAJIB DIIMPLEMENTASIKAN DENGAN BENAR):
Setiap profil harus memiliki direktori data terisolasi sendiri (`<app_data_dir>/profiles/<slug>`) agar cookie, sesi login, cache, dan local storage tidak pernah tercampur.

Catatan teknis penting terkait Cloudflare Turnstile & Google OAuth (terutama di claude.ai):
- Sediakan konfigurasi/mode peluncuran dengan **2 opsi yang jelas** (atau buat arsitektur trait/adapter `BrowserBackend`):
  1. **External Chromium Process (Default / Direkomendasikan untuk stabilitas login):**
     Menjalankan binary Chrome / Edge yang terinstal di Windows (deteksi otomatis path instalasi + opsi custom path Ungoogled Chromium / Chrome for Testing di Settings) menggunakan `std::process::Command`:
       `chrome.exe --user-data-dir="<abs_profile_dir>" --no-first-run --no-default-browser-check "<target_url>"`
     (Tambahkan opsi `--app=<target_url>` per profil jika ingin tampilan jendela bersih tanpa address bar.)
     Rust menyimpan **PID** di HashMap in-memory (`Mutex<HashMap<String, u32>>`), memantau apakah proses masih hidup, mencegah double-launch folder profil yang sama, membawa jendela ke depan (`Open Tab` / Win32 `SetForegroundWindow`), serta menutup proses secara aman saat pengguna menekan `Stop` atau `Terminate`.
     Dalam mode ini, tab di bagian atas aplikasi berfungsi sebagai **Session Tab Control** (memantau status, URL, catatan, PID, countdown, tombol `Terminate`, dan `Switch to Ready Profile`) yang mengendalikan jendela Chromium profil tersebut.
  2. **Embedded Isolated Multi-Webview (Opsional — Tauri v2 WebviewBuilder):**
     Menampilkan situs langsung di dalam panel workspace menggunakan child WebView2 terpisah per profil dengan `data_directory` masing-masing agar UX 100% menyatu dalam 1 jendela seperti mockup. Beri peringatan kecil di Settings bahwa beberapa situs dengan proteksi ketat (Cloudflare/Google Login) lebih stabil dijalankan di mode External Chromium.

======================================================================
2. STRUKTUR FOLDER PROYEK
======================================================================
profile-manager/
├── src-tauri/
│   ├── Cargo.toml
│   ├── tauri.conf.json
│   ├── capabilities/default.json
│   └── src/
│       ├── main.rs
│       ├── lib.rs
│       ├── db.rs           # Koneksi SQLite, WAL, migrasi skema, CRUD profiles & settings
│       ├── models.rs       # Struct Rust (Profile, AppSettings, RunningSession, dll.)
│       ├── launcher.rs     # Deteksi Chrome/Edge, spawn --user-data-dir, tracking PID, focus/kill Win32
│       ├── scheduler.rs    # Background thread cek expired limit tiap 1 detik + emit event & OS toast
│       ├── favicon.rs      # Resolusi & cache favicon lokal per domain (fallback jika offline)
│       └── commands.rs     # Semua Tauri #[tauri::command]
└── src/
    ├── index.html
    ├── styles.css          # Design tokens Windows 11 Light Utility
    ├── i18n.ts             # Kamus lengkap 'en' (default) dan 'id'
    ├── logos.ts            # Inline SVG tajam untuk layanan AI populer + favicon fallback
    ├── state.ts            # State frontend, sinkronisasi IPC, sort & filter logic
    └── main.ts             # Event delegation, render tab/tabel/browser bar/popover/modal

======================================================================
3. SKEMA DATABASE SQLITE (WAL MODE)
======================================================================
CREATE TABLE IF NOT EXISTS profiles (
    id           TEXT PRIMARY KEY,
    name         TEXT NOT NULL,
    url          TEXT NOT NULL,
    domain       TEXT NOT NULL,
    email        TEXT NOT NULL DEFAULT '',
    folder_slug  TEXT NOT NULL UNIQUE,
    note         TEXT NOT NULL DEFAULT '',
    limit_until  INTEGER NULL,           -- UTC epoch ms; NULL = READY
    app_mode     INTEGER NOT NULL DEFAULT 0, -- 1 = launch with --app flag
    created_at   INTEGER NOT NULL,
    updated_at   INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_profiles_domain ON profiles(domain);
CREATE INDEX IF NOT EXISTS idx_profiles_limit_until ON profiles(limit_until);

CREATE TABLE IF NOT EXISTS app_settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
-- Key yang disimpan di app_settings:
-- 'language'         -> 'en' (default) | 'id'
-- 'sort_mode'        -> 'group-web' (default) | 'status' | 'web-az' | 'name-az'
-- 'selected_domain'  -> 'all' (default) | nama domain spesifik
-- 'browser_mode'     -> 'external' (default) | 'embedded'
-- 'browser_path'     -> '' (auto-detect) atau path exe kustom
-- 'close_to_tray'    -> 'true' | 'false'

======================================================================
4. DAFTAR TAURI COMMANDS & BACKGROUND EVENTS
======================================================================
Commands:
- `list_profiles() -> Vec<ProfileWithRuntime>` (menyertakan `is_running` dan `pid`)
- `create_profile(payload: CreateProfileInput) -> ProfileWithRuntime`
- `update_profile(id: String, payload: UpdateProfileInput) -> ProfileWithRuntime`
- `delete_profile(id: String, delete_disk_data: bool) -> ()` (hentikan proses dulu jika sedang running; default jangan hapus folder login kecuali pengguna mencentang konfirmasi hapus data)
- `launch_or_focus_profile(id: String) -> ProfileWithRuntime`
  - Jika PID masih aktif: fokuskan jendela (Win32) / aktifkan tab.
  - Jika belum aktif: spawn proses terisolasi dengan `--user-data-dir`.
- `stop_profile(id: String) -> ()` (terminate proses / tutup tab secara graceful lalu force kill jika timeout)
- `update_note_and_limit(id: String, note: String, is_limited: bool, limit_until: Option<i64>) -> ProfileWithRuntime`
- `terminate_with_note(id: String, note: String, is_limited: bool, limit_until: Option<i64>) -> ()`
- `get_settings() -> AppSettings`
- `save_settings(settings: Partial<AppSettings>) -> AppSettings`
- `resolve_favicon(url: String) -> Option<String>` (download & cache icon lokal per domain, non-blocking, timeout pendek)
- `detect_browsers() -> Vec<DetectedBrowser>` (cek Chrome, Edge, Brave, Ungoogled Chromium di Windows)

Background Scheduler (`scheduler.rs`):
- Loop setiap 1 detik (`tokio::time::interval`).
- Cek apakah ada profil dengan `limit_until IS NOT NULL AND limit_until <= now_utc_ms`.
- Jika ada: set `limit_until = NULL` di SQLite, emit event Tauri `profile-ready` dengan `{ id, name }`, dan kirim **Windows Toast Notification** (`tauri-plugin-notification`) dengan pesan bahwa profil kembali siap digunakan.
- Cek juga status PID proses Chromium yang mungkin ditutup manual oleh pengguna di luar aplikasi -> emit event `profile-stopped` agar status `RUNNING` dan tab strip langsung sinkron.

======================================================================
5. LOGIKA BISNIS & EDGE CASES
======================================================================
1. **Parsing Jam Reset (`HH:MM` -> Epoch Timestamp):**
   - Pasang jam & menit ke tanggal lokal hari ini (detik 0, ms 0).
   - Jika timestamp hasil <= waktu sekarang, tambahkan +1 hari (besok).
   - Konversi ke UTC epoch ms sebelum disimpan.
   - Jika pengguna mencentang "Mark as limited" tanpa mengisi jam reset, gunakan default `now + 3 jam` (atau pertahankan `limit_until` lama jika masih di masa depan).
2. **Auto-Sort Grup Domain:**
   - Pada mode default `group-web`: grupkan berdasarkan `domain` (diurutkan A-Z), dan di dalam setiap grup profil `READY` selalu di atas; profil `LIMITED` di bawah diurutkan berdasarkan `limit_until` paling dekat.
   - Pada mode `status`: seluruh profil `READY` di atas, `LIMITED` di bawah (reset terdekat lebih dulu).
   - Pada mode `web-az`: urutkan `domain`, lalu status, lalu nama.
   - Pada mode `name-az`: urutkan alfabetis berdasarkan `name`.
3. **Auto-Slugify Folder:**
   - Saat membuat profil baru, `folder_slug` otomatis terisi dari `name` (lowercase, karakter non-alfanumerik -> `_`), dan berhenti auto-sync begitu pengguna mengedit kolom folder secara manual. Pastikan validasi path traversal (tolak `..`, `/`, `\`) dan keunikan slug.
4. **Pindah Profil Pintar (`Switch to Ready Profile ->`):**
   - Saat diklik dari dalam tab profil yang sedang `LIMITED`, cari profil lain yang `READY`.
   - Prioritaskan profil `READY` dengan **domain yang sama** terlebih dahulu; jika tidak ada, pilih profil `READY` pertama dari domain lain. Jika semua limit, tampilkan toast peringatan.
5. **Pencarian Real-Time:**
   - Filter berdasarkan kecocokan substring (case-insensitive) pada: `name`, `email`, `url`, `domain`, `folder_slug`, dan `note`.
6. **Validasi Domain Aktif:**
   - Jika domain yang sedang dipilih di filter `Sort` tidak lagi memiliki profil (misalnya karena dihapus atau URL diubah), kembalikan `selected_domain` otomatis ke `'all'`.
7. **System Tray & Close Behavior:**
   - Jika `close_to_tray = true`, tombol close jendela menyembunyikan aplikasi ke system tray agar background timer dan notifikasi tetap aktif. Sediakan menu tray: Open Profile Manager, Quit.

======================================================================
6. SPESIFIKASI DESAIN UI/UX (WINDOWS 11 LIGHT UTILITY)
======================================================================
GAYA VISUAL WAJIB:
- Datar (flat), tajam, padat informasi, mode terang (Light Utility), mirip utilitas native Windows 11.
- **DILARANG:** gradien dekoratif, glassmorphism berlebihan, kartu besar bergaya dashboard SaaS/"AI slop", panel log CLI tempelan, atau warna merah untuk status limit.

DESIGN TOKENS (CSS VARIABLES EKSAK):
- Surface:
  --bg-app: #ECEEF2;
  --bg-chrome: #E5E8ED;        /* background top tab strip */
  --bg-window: #FFFFFF;
  --bg-subtle: #F6F7F9;        /* toolbar, table header, status bar */
  --bg-hover: #EEF1F5;
  --bg-limited-row: #F8FAFC;
- Borders:
  --border: #D5DAE2;
  --border-light: #E6E9EF;
- Text:
  --text-primary: #181C23;
  --text-secondary: #475569;
  --text-muted: #64748B;
  --text-dim: #94A3B8;
- Accent (Primary Action / Active Focus):
  --accent: #2563EB;
  --accent-hover: #1D4ED8;
  --accent-bg: #EFF6FF;
- Status READY (Hijau):
  --green: #16A34A;
  --green-hover: #15803D;
  --green-bg: #F0FDF4;
  --green-border: #BBF7D0;
- Status LIMITED (Slate Gray — Abu-abu agar profil READY langsung menonjol!):
  --limit: #64748B;
  --limit-dot: #94A3B8;
  --limit-bar: #CBD5E1;
  --limit-bg: #F1F5F9;
  --limit-border: #CBD5E1;
- Destructive ONLY (Delete & Terminate):
  --danger: #DC2626;
  --danger-hover: #B91C1C;
  --danger-bg: #FEF2F2;
  --danger-border: #FECACA;
- Typography:
  --font-sans: "Segoe UI", "Inter", system-ui, -apple-system, sans-serif; (base 13px, line-height 1.4)
  --font-mono: "Cascadia Code", "Consolas", ui-monospace, monospace; (gunakan `font-variant-numeric: tabular-nums` untuk timer, jam, dan path folder)
- Radius: --radius-sm: 4px; --radius-md: 6px; --radius-lg: 8px;

STRUKTUR TATA LETAK:

A. Top Tab Strip (height: 40px, background #E5E8ED):
   - Tab 1 (Pinned di kiri): Ikon menu + `Profiles` + badge pil jumlah siap (`4/6 Ready`).
   - Tab Profil Dinamis (1 tab = 1 profil aktif, max-width 220px):
     - Titik status bulat 7px (hijau = READY, abu-abu = LIMITED)
     - Logo website 14x14px (di-dim grayscale jika LIMITED dan tab tidak aktif)
     - Nama profil (ellipsis jika panjang)
     - Badge timer monospace kecil (hanya muncul saat LIMITED, mis. `02:14:10` atau `22s`)
     - Tombol tutup `×`
   - Tombol `+` di ujung kanan tab: membuka dropdown berisi profil yang belum terbuka (logo + nama + status READY/LIMITED).
   - Window controls kanan atas (`—`, `□`, `×`) untuk frameless Tauri window.

B. Main Menu View (`Profiles`):
   - **Toolbar Minimalis 1 Baris** (jangan tambah bar filter kedua!):
     - Kiri: Input Search (250px) + **1 tombol dropdown `Sort`** (menampilkan `Sort: Group by Website` atau `Sort: claude.ai · Group by Website` jika filter aktif dengan highlight biru tipis).
     - Kanan: Tombol ikon `Settings` (28x28px, untuk bahasa & browser path/mode) + tombol biru `+ New Profile`.
   - **Popover `Sort` Terpadu:**
     - Bagian 1: `Sort Order` (`Group by Website`, `Status (Ready First)`, `Website (A–Z)`, `Name (A–Z)`).
     - Divider.
     - Bagian 2: `Filter by Website` (otomatis dibuat dari semua domain profil: `All Websites`, `claude.ai`, `chatgpt.com`, dst. lengkap dengan logo & rasio `ready/total`).
     - Footer: tombol `Reset` (kiri) dan tombol biru `Save` (kanan) untuk menyimpan preferensi ke SQLite.
   - **Tabel Profil (4 Kolom, sticky header, min-width 720px):**
     - Baris group header (hanya pada mode `group-web`): background `#F4F6F9`, klik untuk collapse/expand, tampilkan chevron + logo + nama domain di kiri, dan `X ready · Y limited` di kanan.
     - Setiap baris profil memiliki garis aksen vertikal kiri `inset 3px 0 0`: hijau (`--green`) untuk READY, abu-abu (`--limit-bar`) untuk LIMITED. Baris LIMITED memakai background `#F8FAFC` dengan logo `opacity: 0.55; filter: grayscale(0.55)` dan nama diredupkan ke `#64748B`.
     - Kolom 1 — `Profile` (34%): Kotak logo otomatis `30x30px` di sisi kiri + Nama Profil + tag kecil `RUNNING` (jika tab/proses terbuka) + baris subtitle `email · profiles/folder`.
     - Kolom 2 — `Status` (16%): Pill status yang bisa diklik (`READY` hijau atau `LIMITED` abu-abu + countdown monospace), serta subtitle kecil `Resets HH:MM TZ` di bawahnya saat limited.
     - Kolom 3 — `Notes` (26%): Catatan langsung tampil (max 2 baris line-clamp) atau placeholder miring `+ Add note`; bisa diklik untuk membuka popover edit Note & Status.
     - Kolom 4 — `Actions` (24%, rata kanan):
       - Saat tertutup: tombol `▶ Launch` (hijau jika READY, netral jika LIMITED).
       - Saat terbuka/running: tombol biru `Open Tab` + tombol netral `Stop`.
       - Ikon pensil (Edit Profil) dan ikon tempat sampah (Delete Profil, hover merah).

C. In-Tab Profile View:
   - **Browser Slim Bar:**
     - Tombol navigasi (`←`, `→`, `↻`), kotak URL dengan ikon gembok hijau, pil konteks profil (`logo + Nama Profil · email · profiles/folder`).
     - Kanan: Pill status yang bisa diklik (toggle cepat READY/LIMITED) + tombol **`Terminate`**.
   - **Banner Limit (hanya muncul jika profil LIMITED):**
     - Background abu-abu (`#F1F5F9`, border `#CBD5E1`) berisi titik abu-abu, informasi waktu reset + countdown + isi note, tombol `Edit Note`, dan tombol hijau **`Switch to Ready Profile ->`**.
   - **Popover `Terminate` (dibuka dari tombol `Terminate`):**
     - Textarea `Note` (tersinkronisasi langsung dengan kolom Notes di Main Menu).
     - Checkbox `Mark as limited (muted gray)` -> jika dicentang, muncul input waktu `Reset time (HH:MM, optional — defaults to +3h)`.
     - Footer: `Cancel`, `Save Note` (simpan tanpa menutup tab), dan tombol merah **`Terminate`** (simpan, hentikan proses/tab, kembali ke Main Menu).
   - **Popover `Note & Status` (dibuka dari tabel Main Menu):**
     - Sama ringkasnya dengan popover Terminate, dengan tombol `Cancel` dan biru `Save`.

D. Modal Create / Edit Profile & Modal Konfirmasi:
   - Form Create/Edit: Profile Name, Target URL dengan **kotak preview logo 32x32px real-time di kiri input** + quick URL chips (`claude.ai`, `chatgpt.com`, `gemini.google.com`, `chat.deepseek.com`, `perplexity.ai`), Account/Email, Data Directory (`--user-data-dir`), Note textarea, Checkbox `Mark as limited` + input waktu opsional, serta opsi checkbox `Open in standalone app window (--app)`.
   - Modal Konfirmasi Kustom (max-width 360px) untuk hapus profil & reset.

E. Status Bar Bawah (height: 26px, background #F6F7F9):
   - Kiri: `Total: X profiles | [dot hijau] Ready: Y | [dot abu-abu] Limited: Z | Open tabs: N`
   - Kanan: Tombol bahasa ringkas (`EN` / `ID` dengan ikon globe), jam lokal real-time (`HH:MM:SS TZ`).

F. Auto Website Logo Resolution (`logos.ts` + `favicon.rs`):
   - Prioritaskan inline SVG tajam untuk domain populer: `claude.ai`/`anthropic.com`, `chatgpt.com`/`openai.com`, `gemini.google.com`, `deepseek.com`, `perplexity.ai`, `github.com`.
   - Untuk domain lain: gunakan cache favicon lokal (di-fetch Rust secara async) atau Google S2 favicon API dengan fallback huruf inisial kapital domain di dalam kotak abu-abu jika sedang offline.

G. Toast Notifications:
   - Muncul di kanan bawah di atas status bar (in-app) + Windows native toast ketika app sedang minimized/tray atau profil berubah dari LIMITED ke READY.
   - Toast pemulihan status READY menyertakan tombol aksi **`Open Tab`**.

======================================================================
7. INTERNASIONALISASI (i18n) — DEFAULT ENGLISH
======================================================================
Bahasa default wajib **English (`en`)** dengan pilihan **Bahasa Indonesia (`id`)** yang tersimpan di SQLite `app_settings` dan langsung memperbarui seluruh UI tanpa restart. Pastikan tidak ada teks hardcoded di luar kamus `i18n.ts`.

Gunakan padanan istilah standar berikut:
| Kunci | English (`en` — Default) | Bahasa Indonesia (`id`) |
|---|---|---|
| Tab Utama | `Profiles` | `Profil` |
| Status Siap | `READY` | `SIAP` |
| Status Limit | `LIMITED` | `LIMIT` |
| Tag Berjalan | `RUNNING` | `AKTIF` |
| Tombol Jalankan | `Launch` | `Jalankan` |
| Tombol Pindah Tab | `Open Tab` | `Buka Tab` |
| Tombol Tutup Tab | `Stop` | `Tutup` |
| Tombol Terminate | `Terminate` | `Terminate` |
| Mode Sort Default | `Group by Website` | `Grup per Situs` |
| Filter Semua Situs | `All Websites` | `Semua Situs` |
| Tombol Pindah Pintar | `Switch to Ready Profile →` | `Beralih ke Profil Siap →` |
| Kolom Catatan | `Notes` | `Catatan` |
| Pengaturan Bahasa | `Display Language` | `Bahasa Tampilan` |

======================================================================
8. KRITERIA SELESAI (ACCEPTANCE CRITERIA)
======================================================================
1. Aplikasi dapat di-build menjadi file `.exe` Windows yang berfungsi penuh lewat `npm run tauri build`.
2. Membuka 2 profil Claude sekaligus menjalankan sesi login & cookie yang benar-benar terpisah.
3. Menandai profil sebagai LIMITED mengubah baris menjadi abu-abu di tabel, meredupkan logo, menampilkan timer countdown real-time, dan status tetap bertahan akurat saat aplikasi ditutup lalu dibuka kembali.
4. Ketika waktu reset tiba, profil otomatis berubah menjadi HIJAU (`READY`), urutan tabel naik ke atas, dan notifikasi muncul dengan aksi `Open Tab`.
5. Catatan dari popover `Terminate` langsung terlihat di kolom `Notes` pada Main Menu dan dapat dicari lewat Search box.
6. Pengaturan `Sort`, `Filter Website`, dan `Language` (`EN` default / `ID`) tersimpan permanen di SQLite.
7. Tidak ada error TypeScript/Rust compiler, tidak ada `alert()`/`confirm()` native, dan semua pembaruan countdown langsung memodifikasi node teks DOM tanpa mencuri fokus input.

Mulai dengan menyusun struktur folder proyek dan membuat file backend Rust (`Cargo.toml`, `tauri.conf.json`, `db.rs`, `models.rs`, `launcher.rs`, `scheduler.rs`, `commands.rs`) terlebih dahulu, lalu lanjutkan ke frontend (`index.html`, `styles.css`, `i18n.ts`, `logos.ts`, `state.ts`, `main.ts`).
````

---

## Bagian 3: Prompt Lanjutan (Opsional untuk Tahap v2 & Build `.exe`)

Setelah aplikasi v1 stabil dan teruji, kamu bisa memakai prompt tambahan ini sesuai kebutuhan:

### 3.1 Prompt Fitur v2 (Proxy, Auto-Detect Limit & Backup)
```text
Kembangkan aplikasi Profile Manager (Rust + Tauri v2) yang sudah ada dengan fitur tahap v2 berikut tanpa merusak kesederhanaan UI Windows 11 minimalis:
1. Dukungan Proxy Opsional per Profil: tambahkan kolom opsional `proxy_url` (HTTP/SOCKS5) di modal Create/Edit Profile, lalu teruskan `--proxy-server=<proxy_url>` saat meluncurkan Chromium.
2. Auto-Detect Pesan Limit (Eksperimental): buatkan ekstensi Chromium MV3 lokal ringan yang otomatis dimuat lewat `--load-extension`, membaca teks reset limit di halaman `claude.ai`, dan mengirim jam reset tersebut ke localhost HTTP endpoint aman di Rust (menggunakan token random per sesi) agar profil otomatis berubah ke LIMITED (abu-abu).
3. Ekspor / Impor Konfigurasi (tanpa cookie sensitif): tambahkan tombol Export/Import JSON di menu Settings untuk memindahkan daftar profil, URL, dan catatan antar komputer.
```

### 3.2 Prompt Optimasi Build `.exe` Windows
```text
Siapkan konfigurasi release build Tauri v2 untuk Windows (`x86_64-pc-windows-msvc`) pada proyek Profile Manager ini:
- Optimalkan profil `[profile.release]` di `Cargo.toml` (`opt-level = "s"`, `lto = true`, `codegen-units = 1`, `strip = true`, `panic = "abort"`) agar ukuran `.exe` sekecil dan secepat mungkin.
- Tambahkan ikon aplikasi kustom dan konfigurasi WebView2 bootstrapper di `tauri.conf.json`.
- Tuliskan langkah perintah build beserta cara verifikasi path instalasi dan lokasi database SQLite lokal `%APPDATA%`.
```