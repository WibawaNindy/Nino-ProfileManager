import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { LangCode } from './i18n';
import { escapeHtml, extractDomain, renderLogoHtml, requestFaviconIfNeeded } from './logos';
import {
  AppSettings,
  findProfileById,
  formatLocalClock,
  formatRemaining,
  formatResetClock,
  getFilteredProfiles,
  getShortTimeZone,
  getSortLabel,
  isLimited,
  loadInitialData,
  ProfileWithRuntime,
  refreshProfiles,
  slugifyName,
  SortMode,
  state,
  t,
  timeInputToNextTimestamp,
  timestampToTimeInput,
} from './state';

const SORT_MODES: SortMode[] = ['group-web', 'status', 'web-az', 'name-az'];

let editingProfileId: string | null = null;
let folderManuallyEdited = false;
let activeNoteProfileId: string | null = null;
let activeTerminateProfileId: string | null = null;
let confirmCallback: ((deleteDiskData: boolean) => Promise<void> | void) | null = null;

interface DownloadItem {
  name: string;
  path: string;
  status: 'downloading' | 'done' | 'failed';
  time: string;
}

const downloadsHistory: DownloadItem[] = [];
let hasUnseenDownload = false;

function updateDownloadBadge(): void {
  const isDownloading = downloadsHistory.some((d) => d.status === 'downloading');
  document.querySelectorAll<HTMLElement>('[data-dl-dot]').forEach((dot) => {
    dot.classList.remove('active', 'done');
    if (isDownloading) {
      dot.classList.add('active');
    } else if (hasUnseenDownload) {
      dot.classList.add('done');
    }
  });
}

// ==================== TOASTS ====================
function showToast(
  title: string,
  message: string,
  actionLabel?: string,
  onAction?: () => void,
  variant: 'default' | 'error' = 'default',
): void {
  const container = document.getElementById('toast-container');
  if (!container) return;

  const toast = document.createElement('div');
  toast.className = 'toast';
  if (variant === 'error') {
    toast.style.borderColor = 'var(--danger-border)';
  }

  toast.innerHTML = `
    <div class="toast-body">
      <div class="toast-title" style="${variant === 'error' ? 'color:var(--danger);' : ''}">${escapeHtml(title)}</div>
      <div class="toast-msg">${escapeHtml(message)}</div>
    </div>
  `;

  if (actionLabel && onAction) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-sm btn-green';
    btn.textContent = actionLabel;
    btn.addEventListener('click', () => {
      onAction();
      toast.remove();
    });
    toast.appendChild(btn);
  }

  container.appendChild(toast);
  setTimeout(() => {
    toast.remove();
  }, 4500);
}

// ==================== WEBVIEW BOUNDS SYNC ====================
function hasOpenOverlay(): boolean {
  return Boolean(
    document.querySelector('.popover.open') || document.querySelector('.modal-backdrop.open'),
  );
}

function syncWebviewBounds(forceHide = false): void {
  const isProfileTab = state.activeTabId !== 'main';
  const isEmbedded = state.settings.browserMode === 'embedded';
  const host = document.getElementById('webview-host');

  if (!isProfileTab || !isEmbedded || !host || forceHide || hasOpenOverlay()) {
    void invoke('sync_webview_bounds', {
      activeProfileId: isProfileTab ? state.activeTabId : null,
      x: 0,
      y: 0,
      width: 0,
      height: 0,
      visible: false,
    });
    return;
  }

  const rect = host.getBoundingClientRect();
  void invoke('sync_webview_bounds', {
    activeProfileId: state.activeTabId,
    x: rect.left,
    y: rect.top,
    width: rect.width,
    height: rect.height,
    visible: rect.width > 1 && rect.height > 1,
  });
}

// ==================== POPOVER MANAGEMENT ====================
function closeAllPopovers(): void {
  document.querySelectorAll('.popover.open').forEach((el) => el.classList.remove('open'));
  syncWebviewBounds();
}

function positionPopover(popover: HTMLElement, anchor: HTMLElement, alignRight = false): void {
  const rect = anchor.getBoundingClientRect();
  popover.style.visibility = 'hidden';
  popover.classList.add('open');
  syncWebviewBounds(true);
  const popRect = popover.getBoundingClientRect();

  let left = alignRight ? rect.right - popRect.width : rect.left;
  let top = rect.bottom + 4;

  if (left + popRect.width > window.innerWidth - 8) {
    left = window.innerWidth - popRect.width - 8;
  }
  if (left < 8) left = 8;

  if (top + popRect.height > window.innerHeight - 32) {
    top = Math.max(8, rect.top - popRect.height - 4);
  }

  popover.style.left = `${left}px`;
  popover.style.top = `${top}px`;
  popover.style.visibility = 'visible';
}

// ==================== STATIC I18N SYNC ====================
function applyStaticTranslations(): void {
  document.documentElement.lang = state.settings.language;
  document.title = t('appTitle');

  const setText = (id: string, text: string) => {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  };
  const setAttr = (id: string, attr: string, val: string) => {
    const el = document.getElementById(id);
    if (el) el.setAttribute(attr, val);
  };

  setAttr('tab-strip', 'aria-label', t('ariaTabList'));
  setAttr('view-main', 'aria-label', t('ariaMainView'));
  setAttr('view-profile', 'aria-label', t('ariaProfileView'));
  setAttr('search-input', 'placeholder', t('searchPlaceholder'));
  setAttr('sort-trigger-btn', 'title', t('sortBtnTitle'));
  setAttr('btn-settings', 'title', t('settingsBtnTitle'));
  setAttr('btn-settings', 'aria-label', t('settingsBtnTitle'));
  setText('btn-new-profile', t('newProfileBtn'));
  setText('th-profile', t('colProfile'));
  setText('th-status', t('colStatus'));
  setText('th-note', t('colNotes'));
  setText('th-actions', t('colActions'));
  setText('sb-lang-label', t('langShort'));
  setAttr('sb-lang-btn', 'title', t('langBtnTitle'));

  setText('pm-label-name', t('labelName'));
  setAttr('pm-name', 'placeholder', t('placeholderName'));
  setText('pm-label-url', t('labelUrl'));
  setText('pm-label-email', t('labelEmail'));
  setAttr('pm-email', 'placeholder', t('placeholderEmail'));
  setText('pm-label-folder', t('labelFolder'));
  setAttr('pm-folder', 'placeholder', t('placeholderFolder'));
  setText('pm-label-note', t('labelNoteModal'));
  setAttr('pm-note', 'placeholder', t('placeholderNoteModal'));
  setText('pm-label-limited', t('markLimitedLabel'));
  setText('pm-label-limit-time', t('limitTimeModalLabel', { tz: getShortTimeZone() }));
  setText('pm-cancel', t('cancel'));
  setText('cm-cancel', t('cancel'));
  setText('cm-delete-disk-label', t('confirmDeleteDisk'));
}

// ==================== RENDER FUNCTIONS ====================
function renderTabStrip(): void {
  const strip = document.getElementById('tab-strip');
  if (!strip) return;

  const readyCount = state.profiles.filter((p) => !isLimited(p)).length;
  const totalCount = state.profiles.length;

  let html = `
    <button type="button" class="tab-item tab-pinned ${state.activeTabId === 'main' ? 'active' : ''}" data-action="select-tab" data-tab-id="main" role="tab" aria-selected="${state.activeTabId === 'main'}">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <path d="M3 6h18M3 12h18M3 18h18"></path>
      </svg>
      <span>${escapeHtml(t('tabMain'))}</span>
      <span class="tab-count-pill">${escapeHtml(t('tabReadyCount', { ready: readyCount, total: totalCount }))}</span>
    </button>
  `;

  for (const id of state.openTabs) {
    const p = findProfileById(id);
    if (!p) continue;
    const limited = isLimited(p);
    const active = state.activeTabId === p.id;
    const rem = limited && p.limitUntil ? formatRemaining(p.limitUntil - Date.now()) : '';

    html += `
      <div class="tab-item ${active ? 'active' : ''} ${limited ? 'is-limited' : ''}" draggable="true" data-action="select-tab" data-tab-id="${p.id}" role="tab" aria-selected="${active}">
        <span class="tab-status-dot ${limited ? 'limited' : 'ready'}"></span>
        <span class="tab-logo-wrap">${renderLogoHtml(p.url, 14)}</span>
        <span class="tab-label">${escapeHtml(p.name)}</span>
        ${limited ? `<span class="tab-timer" data-countdown-id="${p.id}">${rem}</span>` : ''}
        <button type="button" class="tab-close" data-action="close-tab" data-profile-id="${p.id}" title="${escapeHtml(t('tabCloseTitle', { name: p.name }))}" aria-label="${escapeHtml(t('tabCloseTitle', { name: p.name }))}">&#10005;</button>
      </div>
    `;
  }

  html += `
    <button type="button" class="tab-add-btn" id="btn-tab-add" title="${escapeHtml(t('tabAddTitle'))}" aria-label="${escapeHtml(t('tabAddTitle'))}">+</button>
  `;

  strip.innerHTML = html;
}

function renderSortTrigger(): void {
  const btn = document.getElementById('sort-trigger-btn');
  const txt = document.getElementById('sort-trigger-text');
  if (!btn || !txt) return;

  const modeLabel = getSortLabel(state.settings.sortMode);
  if (state.settings.selectedDomain !== 'all') {
    btn.classList.add('has-filter');
    txt.textContent = t('sortTriggerFiltered', {
      domain: state.settings.selectedDomain,
      mode: modeLabel,
    });
  } else {
    btn.classList.remove('has-filter');
    txt.textContent = t('sortTriggerDefault', { mode: modeLabel });
  }
}

function renderProfileRow(p: ProfileWithRuntime): string {
  const limited = isLimited(p);
  const rem = limited && p.limitUntil ? formatRemaining(p.limitUntil - Date.now()) : '';
  const resetStr = limited && p.limitUntil ? formatResetClock(p.limitUntil) : '';

  requestFaviconIfNeeded(p.url, () => renderAll());

  return `
    <tr class="profile-row ${limited ? 'limited' : 'ready'}" data-profile-id="${p.id}">
      <td>
        <div class="profile-cell">
          <div class="profile-logo-box">${renderLogoHtml(p.url, 18)}</div>
          <div class="profile-info">
            <div class="profile-name-line">
              <span class="profile-name">${escapeHtml(p.name)}</span>
              ${p.isRunning ? `<span class="running-tag">${escapeHtml(t('runningTag'))}</span>` : ''}
            </div>
            <div class="profile-sub">
              <span>${escapeHtml(p.email || p.domain)}</span>
              <span>·</span>
              <span class="mono-text">profiles/${escapeHtml(p.folderSlug)}</span>
            </div>
          </div>
        </div>
      </td>
      <td>
        <div class="status-cell">
          <button type="button" class="status-pill ${limited ? 'limited' : 'ready'}" data-action="open-note-popover" data-profile-id="${p.id}" title="${escapeHtml(t('statusToggleHint'))}">
            <span class="dot"></span>
            <span>${escapeHtml(limited ? t('statusLimited') : t('statusReady'))}</span>
            ${limited ? `<span class="mono-text" data-countdown-id="${p.id}">${rem}</span>` : ''}
          </button>
          ${limited ? `<span class="status-sub">${escapeHtml(t('resetsAt', { time: resetStr }))}</span>` : ''}
        </div>
      </td>
      <td>
        <button type="button" class="note-cell-btn" data-action="open-note-popover" data-profile-id="${p.id}" title="${escapeHtml(t('editNoteHint'))}">
          ${
            p.note
              ? `<span class="note-text">${escapeHtml(p.note)}</span>`
              : `<span class="note-placeholder">${escapeHtml(t('addNotePlaceholder'))}</span>`
          }
        </button>
      </td>
      <td>
        <div class="actions-group">
          ${
            p.isRunning
              ? `<button type="button" class="btn btn-sm btn-focus" data-action="launch-profile" data-profile-id="${p.id}">${escapeHtml(t('btnFocus'))}</button>
                 <button type="button" class="btn btn-sm" data-action="stop-profile" data-profile-id="${p.id}">${escapeHtml(t('btnStop'))}</button>`
              : `<button type="button" class="btn btn-sm ${limited ? '' : 'btn-green'}" data-action="launch-profile" data-profile-id="${p.id}">&#9654; ${escapeHtml(t('btnLaunch'))}</button>`
          }
          <button type="button" class="btn-icon" data-action="edit-profile" data-profile-id="${p.id}" title="${escapeHtml(t('editProfileTitle'))}" aria-label="${escapeHtml(t('editProfileTitle'))}">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M12 20h9"></path>
              <path d="M16.5 3.5a2.121 2.121 0 013 3L7 19l-4 1 1-4L16.5 3.5z"></path>
            </svg>
          </button>
          <button type="button" class="btn-icon danger" data-action="delete-profile" data-profile-id="${p.id}" title="${escapeHtml(t('deleteProfileTitle'))}" aria-label="${escapeHtml(t('deleteProfileTitle'))}">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <polyline points="3 6 5 6 21 6"></polyline>
              <path d="M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6"></path>
              <path d="M10 11v6M14 11v6"></path>
            </svg>
          </button>
        </div>
      </td>
    </tr>
  `;
}

function renderProfileTable(): void {
  const tbody = document.getElementById('profile-table-body');
  if (!tbody) return;

  const list = getFilteredProfiles();
  if (list.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="4">
          <div class="empty-state">
            <h4>${escapeHtml(t('emptyTitle'))}</h4>
            <p>${escapeHtml(t('emptyDesc'))}</p>
          </div>
        </td>
      </tr>
    `;
    return;
  }

  if (state.settings.sortMode === 'group-web') {
    const groups = new Map<string, ProfileWithRuntime[]>();
    for (const p of list) {
      const arr = groups.get(p.domain) || [];
      arr.push(p);
      groups.set(p.domain, arr);
    }

    let html = '';
    for (const [domain, items] of groups.entries()) {
      const collapsed = state.collapsedDomains.has(domain);
      const readyCount = items.filter((p) => !isLimited(p)).length;
      const limitCount = items.length - readyCount;

      html += `
        <tr class="group-header-row" data-action="toggle-group" data-domain="${escapeHtml(domain)}">
          <td colspan="4">
            <div class="group-header-inner">
              <div class="group-left">
                <span class="group-chevron ${collapsed ? 'collapsed' : ''}">&#9660;</span>
                ${renderLogoHtml(items[0].url, 15)}
                <span>${escapeHtml(domain)}</span>
              </div>
              <div class="group-meta">${t('groupMeta', { ready: readyCount, limit: limitCount })}</div>
            </div>
          </td>
        </tr>
      `;

      if (!collapsed) {
        for (const p of items) {
          html += renderProfileRow(p);
        }
      }
    }
    tbody.innerHTML = html;
    return;
  }

  tbody.innerHTML = list.map((p) => renderProfileRow(p)).join('');
}

function renderProfileTabView(): void {
  const pane = document.getElementById('view-profile');
  if (!pane) return;

  if (state.activeTabId === 'main') {
    pane.classList.remove('active');
    return;
  }

  const p = findProfileById(state.activeTabId);
  if (!p) {
    state.activeTabId = 'main';
    pane.classList.remove('active');
    return;
  }

  const limited = isLimited(p);
  const rem = limited && p.limitUntil ? formatRemaining(p.limitUntil - Date.now()) : '';
  const resetStr = limited && p.limitUntil ? formatResetClock(p.limitUntil) : '';
  const isEmbedded = state.settings.browserMode === 'embedded';

  pane.innerHTML = `
    <div class="browser-bar">
      ${
        isEmbedded
          ? `<div class="nav-btns">
              <button type="button" class="btn-icon" data-action="nav-back" data-profile-id="${p.id}" title="Back">&#8592;</button>
              <button type="button" class="btn-icon" data-action="nav-forward" data-profile-id="${p.id}" title="Forward">&#8594;</button>
              <button type="button" class="btn-icon" data-action="nav-reload" data-profile-id="${p.id}" title="Reload">&#8635;</button>
            </div>`
          : ''
      }
      <div class="url-pill">
        <svg class="lock-icon" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
          <rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect>
          <path d="M7 11V7a5 5 0 0110 0v4"></path>
        </svg>
        <span class="url-text mono-text">${escapeHtml(p.url)}</span>
      </div>

      <div class="profile-context-pill">
        ${renderLogoHtml(p.url, 14)}
        <span>${escapeHtml(p.name)}</span>
        <span style="color:var(--text-dim);">·</span>
        <span class="mono-text" style="font-size:11px; color:var(--text-muted);">profiles/${escapeHtml(p.folderSlug)}</span>
      </div>

      <div class="browser-bar-right">
        <button type="button" class="btn-icon dl-trigger-btn" data-action="open-downloads-popover" data-profile-id="${p.id}" title="${escapeHtml(t('downloadsTitle'))}" aria-label="${escapeHtml(t('downloadsTitle'))}" style="width:26px; height:26px;">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"></path>
            <polyline points="7 10 12 15 17 10"></polyline>
            <line x1="12" y1="15" x2="12" y2="3"></line>
          </svg>
          <span class="dl-badge-dot" data-dl-dot></span>
        </button>
        <button type="button" class="status-pill ${limited ? 'limited' : 'ready'}" data-action="quick-toggle-status" data-profile-id="${p.id}" title="${escapeHtml(t('toggleStatusTitle'))}">
          <span class="dot"></span>
          <span>${escapeHtml(limited ? t('statusLimited') : t('statusReady'))}</span>
          ${limited ? `<span class="mono-text" data-countdown-id="${p.id}">${rem}</span>` : ''}
        </button>
        <button type="button" class="btn btn-sm btn-danger" id="btn-terminate-trigger" data-action="open-terminate-popover" data-profile-id="${p.id}">
          ${escapeHtml(t('btnTerminate'))}
        </button>
      </div>
    </div>

    ${
      limited
        ? `
      <div class="limit-banner">
        <div class="limit-banner-left">
          <span class="tab-status-dot limited"></span>
          <span>${t('limitBannerText', { time: `${escapeHtml(resetStr)} (<span class="mono-text" data-countdown-id="${p.id}">${rem}</span>)` })}</span>
          ${p.note ? `<span style="color:var(--text-muted);">· ${escapeHtml(p.note)}</span>` : ''}
        </div>
        <div class="limit-banner-actions">
          <button type="button" class="btn btn-sm" data-action="open-note-popover" data-profile-id="${p.id}">${escapeHtml(t('btnEditNote'))}</button>
          <button type="button" class="btn btn-sm btn-green" data-action="switch-ready" data-profile-id="${p.id}">${escapeHtml(t('btnSwitchReady'))}</button>
        </div>
      </div>
    `
        : ''
    }

    ${
      isEmbedded
        ? `<div id="webview-host" style="flex:1; min-height:0; position:relative; background:var(--bg-window);"></div>`
        : `<div class="profile-session-body" style="flex:1; display:flex; align-items:center; justify-content:center; padding:24px; background:var(--bg-subtle);">
            <div style="max-width:460px; width:100%; background:var(--bg-window); border:1px solid var(--border); border-radius:var(--radius-lg); padding:22px; text-align:center;">
              <div style="display:inline-flex; width:44px; height:44px; border-radius:10px; border:1px solid var(--border-light); background:var(--bg-subtle); align-items:center; justify-content:center; margin-bottom:12px;">
                ${renderLogoHtml(p.url, 24)}
              </div>
              <h3 style="margin:0 0 6px; font-size:15px; font-weight:600;">${escapeHtml(t('sessionActiveTitle'))}</h3>
              <p style="margin:0 0 12px; font-size:12.5px; color:var(--text-secondary); line-height:1.5;">
                ${escapeHtml(t('sessionActiveDesc'))}
              </p>
              <div class="mono-text" style="background:var(--bg-subtle); border:1px solid var(--border-light); border-radius:var(--radius-md); padding:7px 10px; font-size:11.5px; color:var(--text-primary); margin-bottom:12px;">
                profiles/${escapeHtml(p.folderSlug)}
              </div>
              <div style="font-size:11.5px; color:var(--text-muted); margin-bottom:16px;">
                ${p.pid ? escapeHtml(t('sessionPidLabel', { pid: p.pid })) : escapeHtml(t('sessionEmbeddedLabel'))}
              </div>
              <div style="display:flex; justify-content:center; gap:8px;">
                <button type="button" class="btn btn-primary" data-action="launch-profile" data-profile-id="${p.id}">
                  ${escapeHtml(t('btnFocusWindow'))}
                </button>
                <button type="button" class="btn" data-action="open-note-popover" data-profile-id="${p.id}">
                  ${escapeHtml(t('btnEditNote'))}
                </button>
              </div>
            </div>
          </div>`
    }
  `;
}

function renderWorkspaceViews(): void {
  const mainPane = document.getElementById('view-main');
  const profilePane = document.getElementById('view-profile');
  if (!mainPane || !profilePane) return;

  if (state.activeTabId === 'main') {
    mainPane.classList.add('active');
    profilePane.classList.remove('active');
    renderProfileTable();
  } else {
    mainPane.classList.remove('active');
    profilePane.classList.add('active');
    renderProfileTabView();
  }
}

function renderStatusBar(): void {
  const stats = document.getElementById('status-bar-stats');
  if (!stats) return;

  const total = state.profiles.length;
  const ready = state.profiles.filter((p) => !isLimited(p)).length;
  const limited = total - ready;
  const openCount = state.openTabs.length;

  stats.innerHTML = `
    <span>${t('sbTotal', { n: total })}</span>
    <span>|</span>
    <span class="status-bar-dot ready"></span>
    <span>${t('sbReady', { n: ready })}</span>
    <span>|</span>
    <span class="status-bar-dot limited"></span>
    <span>${t('sbLimited', { n: limited })}</span>
    <span>|</span>
    <span>${t('sbOpenTabs', { n: openCount })}</span>
  `;

  const clock = document.getElementById('sb-clock');
  if (clock) clock.textContent = formatLocalClock();
}

function renderAll(): void {
  applyStaticTranslations();
  renderTabStrip();
  renderSortTrigger();
  renderWorkspaceViews();
  renderStatusBar();
  updateDownloadBadge();
  requestAnimationFrame(() => syncWebviewBounds());
}

// ==================== POPOVER RENDERERS ====================
function openSortPopover(anchor: HTMLElement): void {
  const pop = document.getElementById('sort-popover');
  if (!pop) return;
  if (pop.classList.contains('open')) {
    closeAllPopovers();
    return;
  }
  closeAllPopovers();

  let draftSort = state.settings.sortMode;
  let draftDomain = state.settings.selectedDomain;

  const domainMap = new Map<string, { url: string; total: number; ready: number }>();
  for (const p of state.profiles) {
    const cur = domainMap.get(p.domain) || { url: p.url, total: 0, ready: 0 };
    cur.total += 1;
    if (!isLimited(p)) cur.ready += 1;
    domainMap.set(p.domain, cur);
  }

  const totalReady = state.profiles.filter((p) => !isLimited(p)).length;

  const renderContent = () => {
    let html = `<div class="pop-section-title">${escapeHtml(t('sortSectionOrder'))}</div>
      <div class="sort-list">`;

    for (const mode of SORT_MODES) {
      const isAct = draftSort === mode;
      html += `
        <button type="button" class="sort-option ${isAct ? 'active' : ''}" data-sort-choice="${mode}">
          <span>${escapeHtml(getSortLabel(mode))}</span>
          <span class="sort-option-meta">${isAct ? '&#10003;' : ''}</span>
        </button>
      `;
    }

    html += `</div><div class="pop-divider"></div>
      <div class="pop-section-title">${escapeHtml(t('sortSectionFilter'))}</div>
      <div class="sort-list">
        <button type="button" class="sort-option ${draftDomain === 'all' ? 'active' : ''}" data-domain-choice="all">
          <span class="sort-option-left">
            <span>${escapeHtml(t('allWebsites'))}</span>
          </span>
          <span class="sort-option-meta">${escapeHtml(t('readyRatio', { ready: totalReady, total: state.profiles.length }))}</span>
        </button>
    `;

    for (const [dom, info] of Array.from(domainMap.entries()).sort((a, b) => a[0].localeCompare(b[0]))) {
      html += `
        <button type="button" class="sort-option ${draftDomain === dom ? 'active' : ''}" data-domain-choice="${escapeHtml(dom)}">
          <span class="sort-option-left">
            ${renderLogoHtml(info.url, 14)}
            <span>${escapeHtml(dom)}</span>
          </span>
          <span class="sort-option-meta">${escapeHtml(t('readyRatio', { ready: info.ready, total: info.total }))}</span>
        </button>
      `;
    }

    html += `</div>
      <div class="pop-footer">
        <button type="button" class="btn btn-sm" id="sort-pop-reset">${escapeHtml(t('reset'))}</button>
        <button type="button" class="btn btn-sm btn-primary" id="sort-pop-save">${escapeHtml(t('save'))}</button>
      </div>
    `;

    pop.innerHTML = html;

    pop.querySelectorAll('[data-sort-choice]').forEach((el) => {
      el.addEventListener('click', () => {
        draftSort = (el.getAttribute('data-sort-choice') as SortMode) || 'group-web';
        renderContent();
      });
    });

    pop.querySelectorAll('[data-domain-choice]').forEach((el) => {
      el.addEventListener('click', () => {
        draftDomain = el.getAttribute('data-domain-choice') || 'all';
        renderContent();
      });
    });

    pop.querySelector('#sort-pop-reset')?.addEventListener('click', async () => {
      const updated = await invoke<AppSettings>('save_settings', {
        settings: { sortMode: 'group-web', selectedDomain: 'all' },
      });
      state.settings = updated;
      closeAllPopovers();
      renderAll();
      showToast(t('toastSortResetTitle'), t('toastSortResetMsg'));
    });

    pop.querySelector('#sort-pop-save')?.addEventListener('click', async () => {
      const updated = await invoke<AppSettings>('save_settings', {
        settings: { sortMode: draftSort, selectedDomain: draftDomain },
      });
      state.settings = updated;
      closeAllPopovers();
      renderAll();
      showToast(
        t('toastSortSavedTitle'),
        t('toastSortSavedMsg', {
          mode: getSortLabel(draftSort),
          domain: draftDomain === 'all' ? t('allWebsites') : draftDomain,
        }),
      );
    });
  };

  renderContent();
  positionPopover(pop, anchor);
}

function openSettingsPopover(anchor: HTMLElement): void {
  const pop = document.getElementById('settings-popover');
  if (!pop) return;
  if (pop.classList.contains('open')) {
    closeAllPopovers();
    return;
  }
  closeAllPopovers();

  let draftLang: LangCode = state.settings.language;
  let draftMode = state.settings.browserMode;
  let draftPath = state.settings.browserPath;
  let draftTray = state.settings.closeToTray;

  const browserDatalist = state.detectedBrowsers
    .map((b) => `<option value="${escapeHtml(b.path)}">${escapeHtml(b.name)}</option>`)
    .join('');

  pop.innerHTML = `
    <div class="pop-section-title">${escapeHtml(t('settings'))}</div>

    <div class="field-group">
      <div class="field-label">${escapeHtml(t('settingsLanguage'))}</div>
      <div class="lang-switch-group">
        <button type="button" class="lang-opt ${draftLang === 'en' ? 'active' : ''}" data-lang="en">English</button>
        <button type="button" class="lang-opt ${draftLang === 'id' ? 'active' : ''}" data-lang="id">Indonesia</button>
      </div>
    </div>

    <div class="field-group">
      <div class="field-label">${escapeHtml(t('settingsBrowserMode'))}</div>
      <select id="set-browser-mode" class="field-select">
        <option value="embedded" ${draftMode === 'embedded' ? 'selected' : ''}>${escapeHtml(t('settingsModeEmbedded'))}</option>
        <option value="external" ${draftMode === 'external' ? 'selected' : ''}>${escapeHtml(t('settingsModeExternal'))}</option>
      </select>
      <div class="field-hint">${escapeHtml(t('settingsModeHint'))}</div>
    </div>

    <div class="field-group">
      <div class="field-label">${escapeHtml(t('settingsBrowserPath'))}</div>
      <input type="text" id="set-browser-path" list="detected-browsers-list" class="field-input mono-text" value="${escapeHtml(draftPath)}" placeholder="${escapeHtml(t('settingsBrowserPathPlaceholder'))}" />
      <datalist id="detected-browsers-list">${browserDatalist}</datalist>
    </div>

    <label class="checkbox-row" style="margin-bottom:4px;">
      <input type="checkbox" id="set-close-tray" ${draftTray ? 'checked' : ''} />
      <span style="font-size:12px;">${escapeHtml(t('settingsCloseToTray'))}</span>
    </label>

    <div class="settings-hint">${escapeHtml(t('settingsSavedHint'))}</div>
    <div class="pop-footer">
      <button type="button" class="btn btn-sm" id="set-cancel">${escapeHtml(t('cancel'))}</button>
      <button type="button" class="btn btn-sm btn-primary" id="set-save">${escapeHtml(t('save'))}</button>
    </div>
  `;

  pop.querySelectorAll('[data-lang]').forEach((btn) => {
    btn.addEventListener('click', () => {
      draftLang = (btn.getAttribute('data-lang') as LangCode) || 'en';
      pop.querySelectorAll('[data-lang]').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
    });
  });

  pop.querySelector('#set-cancel')?.addEventListener('click', closeAllPopovers);

  pop.querySelector('#set-save')?.addEventListener('click', async () => {
    const modeEl = pop.querySelector('#set-browser-mode') as HTMLSelectElement | null;
    const pathEl = pop.querySelector('#set-browser-path') as HTMLInputElement | null;
    const trayEl = pop.querySelector('#set-close-tray') as HTMLInputElement | null;

    const updated = await invoke<AppSettings>('save_settings', {
      settings: {
        language: draftLang,
        browserMode: modeEl?.value || 'external',
        browserPath: pathEl?.value.trim() || '',
        closeToTray: trayEl?.checked ?? false,
      },
    });
    state.settings = updated;
    closeAllPopovers();
    renderAll();
    showToast(t('toastLangTitle'), t('toastLangMsg'));
  });

  positionPopover(pop, anchor, true);
}

function openDownloadsPopover(anchor: HTMLElement): void {
  const pop = document.getElementById('downloads-popover');
  if (!pop) return;
  if (pop.classList.contains('open')) {
    closeAllPopovers();
    return;
  }
  closeAllPopovers();
  hasUnseenDownload = false;
  updateDownloadBadge();

  let html = `<div class="pop-title">
    <span>${escapeHtml(t('downloadsTitle'))}</span>
    <button type="button" class="btn btn-sm" id="dl-open-folder">${escapeHtml(t('downloadsOpenFolder'))}</button>
  </div>`;

  if (downloadsHistory.length === 0) {
    html += `<div style="padding:14px 6px; text-align:center; font-size:12px; color:var(--text-muted);">${escapeHtml(t('downloadsEmpty'))}</div>`;
  } else {
    html += `<div class="dl-list">`;
    for (const item of downloadsHistory) {
      const statusText =
        item.status === 'downloading'
          ? t('downloadsStatusDownloading')
          : item.status === 'done'
            ? t('downloadsStatusDone')
            : t('downloadsStatusFailed');
      html += `
        <div class="dl-item" ${item.status === 'done' && item.path ? `data-drag-path="${escapeHtml(item.path)}"` : ''}>
          <div class="dl-item-info">
            <div class="dl-item-name" title="${escapeHtml(item.name)}">${escapeHtml(item.name)}</div>
            <div class="dl-item-meta ${item.status}">${escapeHtml(statusText)} · ${escapeHtml(item.time)}</div>
          </div>
          ${
            item.status === 'done' && item.path
              ? `<button type="button" class="btn btn-sm" data-reveal-path="${escapeHtml(item.path)}">${escapeHtml(t('downloadsShowFile'))}</button>`
              : ''
          }
        </div>
      `;
    }
    html += `</div>`;
  }

  pop.innerHTML = html;

  pop.querySelector('#dl-open-folder')?.addEventListener('click', () => {
    void invoke('open_downloads_folder');
  });

  pop.querySelectorAll('[data-reveal-path]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const filePath = btn.getAttribute('data-reveal-path');
      if (filePath) {
        void invoke('reveal_downloaded_file', { path: filePath });
      }
    });
  });

  pop.querySelectorAll<HTMLElement>('[data-drag-path]').forEach((itemEl) => {
    itemEl.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      if ((e.target as HTMLElement).closest('button')) return;
      const filePath = itemEl.getAttribute('data-drag-path');
      if (!filePath) return;

      const startX = e.clientX;
      const startY = e.clientY;
      let started = false;

      const onMove = (ev: MouseEvent) => {
        if (started) return;
        const dx = ev.clientX - startX;
        const dy = ev.clientY - startY;
        if (dx * dx + dy * dy > 25) {
          started = true;
          cleanup();
          closeAllPopovers();
          void invoke('start_file_drag', { path: filePath });
        }
      };

      const cleanup = () => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', cleanup);
      };

      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', cleanup);
    });
  });

  positionPopover(pop, anchor, true);
}

function openQuickDropdown(anchor: HTMLElement): void {
  const pop = document.getElementById('quick-dropdown');
  if (!pop) return;
  if (pop.classList.contains('open')) {
    closeAllPopovers();
    return;
  }
  closeAllPopovers();

  const unopened = state.profiles.filter((p) => !state.openTabs.includes(p.id));
  let html = `<div class="pop-section-title">${escapeHtml(t('quickOpenTitle'))}</div>`;

  if (unopened.length === 0) {
    html += `<div style="padding:10px 8px; font-size:12px; color:var(--text-muted);">${escapeHtml(t('quickAllOpen'))}</div>`;
  } else {
    for (const p of unopened) {
      const lim = isLimited(p);
      html += `
        <button type="button" class="quick-item" data-quick-launch="${p.id}">
          <span class="quick-item-left">
            ${renderLogoHtml(p.url, 15)}
            <span class="quick-item-name">${escapeHtml(p.name)}</span>
          </span>
          <span class="quick-item-status ${lim ? 'limited' : 'ready'}">${escapeHtml(lim ? t('statusLimited') : t('statusReady'))}</span>
        </button>
      `;
    }
  }
  pop.innerHTML = html;

  pop.querySelectorAll('[data-quick-launch]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.getAttribute('data-quick-launch');
      closeAllPopovers();
      if (id) await handleLaunchProfile(id);
    });
  });

  positionPopover(pop, anchor);
}

function openNotePopover(profileId: string, anchor: HTMLElement): void {
  const p = findProfileById(profileId);
  const pop = document.getElementById('note-popover');
  if (!p || !pop) return;

  closeAllPopovers();
  activeNoteProfileId = profileId;
  const lim = isLimited(p);
  const tz = getShortTimeZone();

  pop.innerHTML = `
    <div class="pop-title">${escapeHtml(t('noteModalTitle', { name: p.name }))}</div>
    <div class="field-group">
      <label class="field-label" for="np-note">${escapeHtml(t('noteLabel'))}</label>
      <textarea id="np-note" class="field-textarea" placeholder="${escapeHtml(t('notePlaceholder'))}">${escapeHtml(p.note)}</textarea>
    </div>
    <label class="checkbox-row">
      <input type="checkbox" id="np-limited" ${lim ? 'checked' : ''} />
      <span>${escapeHtml(t('markLimitedLabel'))}</span>
    </label>
    <div class="limit-time-row ${lim ? 'show' : ''}" id="np-time-wrap">
      <label class="field-label" for="np-time">${escapeHtml(t('limitTimeOptionalLabel', { tz }))}</label>
      <input type="time" id="np-time" class="field-input" value="${timestampToTimeInput(p.limitUntil)}" />
    </div>
    <div class="pop-footer">
      <button type="button" class="btn btn-sm" id="np-cancel">${escapeHtml(t('cancel'))}</button>
      <button type="button" class="btn btn-sm btn-primary" id="np-save">${escapeHtml(t('save'))}</button>
    </div>
  `;

  const chk = pop.querySelector('#np-limited') as HTMLInputElement;
  const timeWrap = pop.querySelector('#np-time-wrap') as HTMLElement;
  chk.addEventListener('change', () => {
    timeWrap.classList.toggle('show', chk.checked);
  });

  pop.querySelector('#np-cancel')?.addEventListener('click', closeAllPopovers);
  pop.querySelector('#np-save')?.addEventListener('click', async () => {
    if (!activeNoteProfileId) return;
    const note = (pop.querySelector('#np-note') as HTMLTextAreaElement).value;
    const isLim = chk.checked;
    const hhmm = (pop.querySelector('#np-time') as HTMLInputElement).value;
    const limitUntil = isLim ? timeInputToNextTimestamp(hhmm) : null;

    await invoke('update_note_and_limit', {
      id: activeNoteProfileId,
      note,
      isLimited: isLim,
      limitUntil,
    });
    await refreshProfiles();
    closeAllPopovers();
    renderAll();
    showToast(t('toastNoteSavedTitle'), t('toastNoteSavedMsg', { name: p.name }));
  });

  positionPopover(pop, anchor, true);
}

function openTerminatePopover(profileId: string, anchor: HTMLElement): void {
  const p = findProfileById(profileId);
  const pop = document.getElementById('terminate-popover');
  if (!p || !pop) return;

  closeAllPopovers();
  activeTerminateProfileId = profileId;
  const lim = isLimited(p);
  const tz = getShortTimeZone();

  pop.innerHTML = `
    <div class="pop-title">${escapeHtml(t('terminateTitle', { name: p.name }))}</div>
    <div class="field-group">
      <label class="field-label" for="tp-note">${escapeHtml(t('terminateNoteLabel'))}</label>
      <textarea id="tp-note" class="field-textarea" placeholder="${escapeHtml(t('terminateNotePlaceholder'))}">${escapeHtml(p.note)}</textarea>
    </div>
    <label class="checkbox-row">
      <input type="checkbox" id="tp-limited" ${lim ? 'checked' : ''} />
      <span>${escapeHtml(t('markLimitedLabel'))}</span>
    </label>
    <div class="limit-time-row ${lim ? 'show' : ''}" id="tp-time-wrap">
      <label class="field-label" for="tp-time">${escapeHtml(t('limitTimeOptionalLabel', { tz }))}</label>
      <input type="time" id="tp-time" class="field-input" value="${timestampToTimeInput(p.limitUntil)}" />
    </div>
    <div class="pop-footer">
      <button type="button" class="btn btn-sm" id="tp-cancel">${escapeHtml(t('cancel'))}</button>
      <div class="pop-footer-right">
        <button type="button" class="btn btn-sm" id="tp-save-note">${escapeHtml(t('btnSaveNote'))}</button>
        <button type="button" class="btn btn-sm btn-danger" id="tp-terminate">${escapeHtml(t('btnTerminate'))}</button>
      </div>
    </div>
  `;

  const chk = pop.querySelector('#tp-limited') as HTMLInputElement;
  const timeWrap = pop.querySelector('#tp-time-wrap') as HTMLElement;
  chk.addEventListener('change', () => {
    timeWrap.classList.toggle('show', chk.checked);
  });

  const readValues = () => {
    const note = (pop.querySelector('#tp-note') as HTMLTextAreaElement).value;
    const isLim = chk.checked;
    const hhmm = (pop.querySelector('#tp-time') as HTMLInputElement).value;
    const limitUntil = isLim ? timeInputToNextTimestamp(hhmm) : null;
    return { note, isLim, limitUntil };
  };

  pop.querySelector('#tp-cancel')?.addEventListener('click', closeAllPopovers);

  pop.querySelector('#tp-save-note')?.addEventListener('click', async () => {
    if (!activeTerminateProfileId) return;
    const { note, isLim, limitUntil } = readValues();
    await invoke('update_note_and_limit', {
      id: activeTerminateProfileId,
      note,
      isLimited: isLim,
      limitUntil,
    });
    await refreshProfiles();
    closeAllPopovers();
    renderAll();
    showToast(t('toastNoteSavedTitle'), t('toastNoteSavedMsg', { name: p.name }));
  });

  pop.querySelector('#tp-terminate')?.addEventListener('click', async () => {
    if (!activeTerminateProfileId) return;
    const { note, isLim, limitUntil } = readValues();
    await invoke('terminate_with_note', {
      id: activeTerminateProfileId,
      note,
      isLimited: isLim,
      limitUntil,
    });
    state.openTabs = state.openTabs.filter((id) => id !== activeTerminateProfileId);
    if (state.activeTabId === activeTerminateProfileId) {
      state.activeTabId = 'main';
    }
    await refreshProfiles();
    closeAllPopovers();
    renderAll();
    showToast(t('toastTerminatedTitle'), t('toastTerminatedMsg', { name: p.name }));
  });

  positionPopover(pop, anchor, true);
}

// ==================== MODALS ====================
function openProfileModal(profileId: string | null = null): void {
  const modal = document.getElementById('profile-modal');
  if (!modal) return;

  editingProfileId = profileId;
  const p = profileId ? findProfileById(profileId) : null;
  folderManuallyEdited = Boolean(p);

  const titleEl = document.getElementById('pm-title');
  const submitEl = document.getElementById('pm-submit');
  const nameEl = document.getElementById('pm-name') as HTMLInputElement;
  const urlEl = document.getElementById('pm-url') as HTMLInputElement;
  const emailEl = document.getElementById('pm-email') as HTMLInputElement;
  const folderEl = document.getElementById('pm-folder') as HTMLInputElement;
  const noteEl = document.getElementById('pm-note') as HTMLTextAreaElement;
  const limitedEl = document.getElementById('pm-is-limited') as HTMLInputElement;
  const timeEl = document.getElementById('pm-limit-time') as HTMLInputElement;
  const timeWrap = document.getElementById('pm-limit-time-wrap') as HTMLElement;

  if (titleEl) titleEl.textContent = p ? t('modalEditTitle') : t('modalNewTitle');
  if (submitEl) submitEl.textContent = p ? t('modalSaveBtn') : t('modalCreateBtn');

  nameEl.value = p ? p.name : '';
  urlEl.value = p ? p.url : 'https://claude.ai';
  emailEl.value = p ? p.email : '';
  folderEl.value = p ? p.folderSlug : '';
  noteEl.value = p ? p.note : '';

  const lim = p ? isLimited(p) : false;
  limitedEl.checked = lim;
  timeEl.value = p && lim ? timestampToTimeInput(p.limitUntil) : '';
  timeWrap.classList.toggle('show', lim);

  updateModalLogoPreview();
  modal.classList.add('open');
  syncWebviewBounds(true);
  nameEl.focus();
}

function updateModalLogoPreview(): void {
  const urlEl = document.getElementById('pm-url') as HTMLInputElement | null;
  const previewEl = document.getElementById('pm-logo-preview');
  const hintEl = document.getElementById('pm-domain-hint');
  if (!urlEl || !previewEl || !hintEl) return;

  const raw = urlEl.value.trim() || 'https://claude.ai';
  const domain = extractDomain(raw);
  previewEl.innerHTML = renderLogoHtml(raw, 18);
  hintEl.textContent = t('domainHint', { domain });
}

function openConfirmModal(
  title: string,
  message: string,
  confirmLabel: string,
  showDeleteDisk: boolean,
  onConfirm: (deleteDiskData: boolean) => Promise<void> | void,
): void {
  const modal = document.getElementById('confirm-modal');
  if (!modal) return;
  const titleEl = document.getElementById('cm-title');
  const msgEl = document.getElementById('cm-message');
  const btnEl = document.getElementById('cm-confirm');
  const diskWrap = document.getElementById('cm-delete-disk-wrap');
  const diskChk = document.getElementById('cm-delete-disk') as HTMLInputElement | null;

  if (titleEl) titleEl.textContent = title;
  if (msgEl) msgEl.textContent = message;
  if (btnEl) btnEl.textContent = confirmLabel;
  if (diskWrap) diskWrap.style.display = showDeleteDisk ? 'flex' : 'none';
  if (diskChk) diskChk.checked = false;

  confirmCallback = onConfirm;
  modal.classList.add('open');
  syncWebviewBounds(true);
}

// ==================== ACTIONS ====================
async function handleLaunchProfile(id: string): Promise<void> {
  try {
    const updated = await invoke<ProfileWithRuntime>('launch_or_focus_profile', { id });
    if (!state.openTabs.includes(id)) {
      state.openTabs.push(id);
    }
    state.activeTabId = id;
    await refreshProfiles();
    renderAll();
    showToast(
      t('toastOpenedTitle'),
      t('toastOpenedMsg', { name: updated.name, folder: updated.folderSlug }),
    );
  } catch (err) {
    showToast(t('toastErrorTitle'), String(err), undefined, undefined, 'error');
  }
}

async function handleStopProfile(id: string): Promise<void> {
  const p = findProfileById(id);
  try {
    await invoke('stop_profile', { id });
    state.openTabs = state.openTabs.filter((tabId) => tabId !== id);
    if (state.activeTabId === id) {
      state.activeTabId = 'main';
    }
    await refreshProfiles();
    renderAll();
    if (p) {
      showToast(t('toastClosedTitle'), t('toastClosedMsg', { name: p.name }));
    }
  } catch (err) {
    showToast(t('toastErrorTitle'), String(err), undefined, undefined, 'error');
  }
}

async function handleSwitchToReady(currentId: string): Promise<void> {
  const current = findProfileById(currentId);
  if (!current) return;

  const readyOthers = state.profiles.filter((p) => p.id !== currentId && !isLimited(p));
  if (readyOthers.length === 0) {
    showToast(t('toastNoReadyTitle'), t('toastNoReadyMsg'));
    return;
  }

  const sameDomain = readyOthers.find((p) => p.domain === current.domain);
  const target = sameDomain || readyOthers[0];
  await handleLaunchProfile(target.id);
  showToast(
    t('toastSwitchedTitle'),
    t('toastSwitchedMsg', {
      name: target.name,
      sameSite: sameDomain ? t('sameSiteTag') : '',
    }),
  );
}

// ==================== 1-SECOND DOM TICKER (NO FOCUS STEALING) ====================
function startDomTicker(): void {
  setInterval(() => {
    const now = Date.now();
    const clock = document.getElementById('sb-clock');
    if (clock) {
      clock.textContent = formatLocalClock();
    }

    document.querySelectorAll<HTMLElement>('[data-countdown-id]').forEach((el) => {
      const id = el.getAttribute('data-countdown-id');
      if (!id) return;
      const p = findProfileById(id);
      if (p && p.limitUntil && p.limitUntil > now) {
        el.textContent = formatRemaining(p.limitUntil - now);
      }
    });
  }, 1000);
}

// ==================== EVENT WIRING ====================
function wireEvents(): void {
  const win = getCurrentWindow();

  document.getElementById('win-minimize')?.addEventListener('click', () => win.minimize());
  document.getElementById('win-maximize')?.addEventListener('click', () => win.toggleMaximize());
  document.getElementById('win-close')?.addEventListener('click', () => win.close());

  document.getElementById('search-input')?.addEventListener('input', (e) => {
    state.searchQuery = (e.target as HTMLInputElement).value;
    renderProfileTable();
  });

  document.getElementById('sort-trigger-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    openSortPopover(e.currentTarget as HTMLElement);
  });

  document.getElementById('btn-downloads-main')?.addEventListener('click', (e) => {
    e.stopPropagation();
    openDownloadsPopover(e.currentTarget as HTMLElement);
  });

  document.getElementById('btn-settings')?.addEventListener('click', (e) => {
    e.stopPropagation();
    openSettingsPopover(e.currentTarget as HTMLElement);
  });

  document.getElementById('sb-lang-btn')?.addEventListener('click', async () => {
    const nextLang: LangCode = state.settings.language === 'en' ? 'id' : 'en';
    state.settings = await invoke<AppSettings>('save_settings', {
      settings: { language: nextLang },
    });
    renderAll();
    showToast(t('toastLangTitle'), t('toastLangMsg'));
  });

  document.getElementById('btn-new-profile')?.addEventListener('click', () => {
    openProfileModal(null);
  });

  // Tab strip delegation + drag-and-drop reorder
  let draggingTabId: string | null = null;
  const tabStrip = document.getElementById('tab-strip');

  tabStrip?.addEventListener('dragstart', (e) => {
    const tab = (e.target as HTMLElement).closest('.tab-item:not(.tab-pinned)') as HTMLElement | null;
    if (!tab) return;
    draggingTabId = tab.getAttribute('data-tab-id');
    if (e.dataTransfer && draggingTabId) {
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', draggingTabId);
    }
  });

  tabStrip?.addEventListener('dragover', (e) => {
    if (!draggingTabId) return;
    const tab = (e.target as HTMLElement).closest('.tab-item:not(.tab-pinned)') as HTMLElement | null;
    if (tab) {
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
    }
  });

  tabStrip?.addEventListener('drop', (e) => {
    if (!draggingTabId) return;
    const targetTab = (e.target as HTMLElement).closest('.tab-item:not(.tab-pinned)') as HTMLElement | null;
    const targetId = targetTab?.getAttribute('data-tab-id');
    if (targetId && targetId !== draggingTabId) {
      e.preventDefault();
      const fromIdx = state.openTabs.indexOf(draggingTabId);
      const toIdx = state.openTabs.indexOf(targetId);
      if (fromIdx !== -1 && toIdx !== -1) {
        state.openTabs.splice(fromIdx, 1);
        state.openTabs.splice(toIdx, 0, draggingTabId);
        renderTabStrip();
      }
    }
    draggingTabId = null;
  });

  tabStrip?.addEventListener('dragend', () => {
    draggingTabId = null;
  });

  tabStrip?.addEventListener('click', async (e) => {
    const target = e.target as HTMLElement;
    const addBtn = target.closest('#btn-tab-add') as HTMLElement | null;
    if (addBtn) {
      e.stopPropagation();
      openQuickDropdown(addBtn);
      return;
    }

    const closeBtn = target.closest('[data-action="close-tab"]') as HTMLElement | null;
    if (closeBtn) {
      e.stopPropagation();
      const id = closeBtn.getAttribute('data-profile-id');
      if (id) await handleStopProfile(id);
      return;
    }

    const tab = target.closest('[data-action="select-tab"]') as HTMLElement | null;
    if (tab) {
      const tabId = tab.getAttribute('data-tab-id');
      if (tabId) {
        state.activeTabId = tabId;
        renderAll();
      }
    }
  });

  // Workspace delegation
  document.querySelector('.workspace')?.addEventListener('click', async (e) => {
    const target = e.target as HTMLElement;
    const actionEl = target.closest('[data-action]') as HTMLElement | null;
    if (!actionEl) return;

    const action = actionEl.getAttribute('data-action');
    const profileId = actionEl.getAttribute('data-profile-id');

    if (action === 'toggle-group') {
      const dom = actionEl.getAttribute('data-domain');
      if (dom) {
        if (state.collapsedDomains.has(dom)) state.collapsedDomains.delete(dom);
        else state.collapsedDomains.add(dom);
        renderProfileTable();
      }
      return;
    }

    if (!profileId) return;

    if (action === 'launch-profile') {
      await handleLaunchProfile(profileId);
    } else if (action === 'stop-profile') {
      await handleStopProfile(profileId);
    } else if (action === 'edit-profile') {
      openProfileModal(profileId);
    } else if (action === 'delete-profile') {
      const p = findProfileById(profileId);
      if (!p) return;
      openConfirmModal(
        t('confirmDeleteTitle'),
        t('confirmDeleteMsg', { name: p.name, folder: p.folderSlug }),
        t('confirmDeleteBtn'),
        true,
        async (deleteDiskData) => {
          await invoke('delete_profile', { id: p.id, deleteDiskData });
          state.openTabs = state.openTabs.filter((id) => id !== p.id);
          if (state.activeTabId === p.id) state.activeTabId = 'main';
          await refreshProfiles();
          renderAll();
          showToast(t('toastDeletedTitle'), t('toastDeletedMsg', { name: p.name }));
        },
      );
    } else if (action === 'open-downloads-popover') {
      e.stopPropagation();
      openDownloadsPopover(actionEl);
    } else if (action === 'open-note-popover') {
      e.stopPropagation();
      openNotePopover(profileId, actionEl);
    } else if (action === 'open-terminate-popover') {
      e.stopPropagation();
      openTerminatePopover(profileId, actionEl);
    } else if (action === 'switch-ready') {
      await handleSwitchToReady(profileId);
    } else if (action === 'nav-back') {
      await invoke('navigate_webview', { profileId, action: 'back' });
    } else if (action === 'nav-forward') {
      await invoke('navigate_webview', { profileId, action: 'forward' });
    } else if (action === 'nav-reload') {
      await invoke('navigate_webview', { profileId, action: 'reload' });
    } else if (action === 'quick-toggle-status') {
      const p = findProfileById(profileId);
      if (!p) return;
      const nextLimited = !isLimited(p);
      await invoke('update_note_and_limit', {
        id: p.id,
        note: p.note,
        isLimited: nextLimited,
        limitUntil: nextLimited ? Date.now() + 3 * 3600 * 1000 : null,
      });
      await refreshProfiles();
      renderAll();
      showToast(
        t('toastStatusTitle'),
        nextLimited
          ? t('toastStatusLimitedMsg', { name: p.name })
          : t('toastStatusReadyMsg', { name: p.name }),
      );
    }
  });

  // Profile Modal events
  const pmModal = document.getElementById('profile-modal');
  const pmName = document.getElementById('pm-name') as HTMLInputElement;
  const pmUrl = document.getElementById('pm-url') as HTMLInputElement;
  const pmFolder = document.getElementById('pm-folder') as HTMLInputElement;
  const pmLimited = document.getElementById('pm-is-limited') as HTMLInputElement;
  const pmTimeWrap = document.getElementById('pm-limit-time-wrap') as HTMLElement;

  pmName?.addEventListener('input', () => {
    if (!folderManuallyEdited) {
      pmFolder.value = slugifyName(pmName.value);
    }
  });
  pmFolder?.addEventListener('input', () => {
    folderManuallyEdited = true;
  });
  pmUrl?.addEventListener('input', updateModalLogoPreview);

  document.getElementById('pm-quick-urls')?.addEventListener('click', (e) => {
    const chip = (e.target as HTMLElement).closest('.url-chip') as HTMLElement | null;
    if (!chip) return;
    const url = chip.getAttribute('data-url');
    if (url) {
      pmUrl.value = url;
      updateModalLogoPreview();
    }
  });

  pmLimited?.addEventListener('change', () => {
    pmTimeWrap.classList.toggle('show', pmLimited.checked);
  });

  const closeProfileModal = () => {
    pmModal?.classList.remove('open');
    syncWebviewBounds();
  };
  document.getElementById('pm-close-x')?.addEventListener('click', closeProfileModal);
  document.getElementById('pm-cancel')?.addEventListener('click', closeProfileModal);

  document.getElementById('profile-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = (document.getElementById('pm-email') as HTMLInputElement).value;
    const note = (document.getElementById('pm-note') as HTMLTextAreaElement).value;
    const isLim = pmLimited.checked;
    const hhmm = (document.getElementById('pm-limit-time') as HTMLInputElement).value;
    const limitUntil = isLim
      ? timeInputToNextTimestamp(hhmm) ?? Date.now() + 3 * 3600 * 1000
      : null;

    const payload = {
      name: pmName.value,
      url: pmUrl.value,
      email,
      folderSlug: pmFolder.value,
      note,
      limitUntil,
      appMode: false,
    };

    try {
      if (editingProfileId) {
        await invoke('update_profile', { id: editingProfileId, payload });
        showToast(t('toastUpdatedTitle'), t('toastUpdatedMsg', { name: payload.name }));
      } else {
        await invoke('create_profile', { payload });
        showToast(t('toastCreatedTitle'), t('toastCreatedMsg', { name: payload.name }));
      }
      closeProfileModal();
      await refreshProfiles();
      renderAll();
    } catch (err) {
      showToast(t('toastErrorTitle'), String(err), undefined, undefined, 'error');
    }
  });

  // Confirm Modal events
  const cmModal = document.getElementById('confirm-modal');
  const closeConfirmModal = () => {
    cmModal?.classList.remove('open');
    confirmCallback = null;
    syncWebviewBounds();
  };
  document.getElementById('cm-close-x')?.addEventListener('click', closeConfirmModal);
  document.getElementById('cm-cancel')?.addEventListener('click', closeConfirmModal);
  document.getElementById('cm-confirm')?.addEventListener('click', async () => {
    const diskChk = document.getElementById('cm-delete-disk') as HTMLInputElement | null;
    const cb = confirmCallback;
    const deleteDisk = diskChk?.checked ?? false;
    closeConfirmModal();
    if (cb) {
      try {
        await cb(deleteDisk);
      } catch (err) {
        showToast(t('toastErrorTitle'), String(err), undefined, undefined, 'error');
      }
    }
  });

  window.addEventListener('resize', () => {
    syncWebviewBounds();
  });

  // Close popovers on outside click
  document.querySelectorAll('.popover').forEach((pop) => {
    pop.addEventListener('click', (e) => e.stopPropagation());
  });

  document.addEventListener('click', (e) => {
    const target = e.target as HTMLElement;
    if (!target.closest('.popover')) {
      closeAllPopovers();
    }
  });
}

// ==================== TAURI BACKEND EVENTS ====================
async function listenBackendEvents(): Promise<void> {
  await listen<{ id: string; name: string }>('profile-ready', async (event) => {
    await refreshProfiles();
    renderAll();
    const { id, name } = event.payload;
    showToast(
      t('toastReadyAgainTitle'),
      t('toastReadyAgainMsg', { name }),
      t('toastReadyAgainAction'),
      () => {
        void handleLaunchProfile(id);
      },
    );
  });

  await listen<{ id: string }>('profile-stopped', async (event) => {
    const { id } = event.payload;
    state.openTabs = state.openTabs.filter((tabId) => tabId !== id);
    if (state.activeTabId === id) {
      state.activeTabId = 'main';
    }
    await refreshProfiles();
    renderAll();
  });

  await listen<string>('webview-ready', () => {
    requestAnimationFrame(() => syncWebviewBounds());
  });

  await listen<{ name: string; path: string }>('download-started', (event) => {
    const nowTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    downloadsHistory.unshift({
      name: event.payload.name || 'download',
      path: event.payload.path || '',
      status: 'downloading',
      time: nowTime,
    });
    if (downloadsHistory.length > 25) downloadsHistory.pop();
    updateDownloadBadge();
    showToast(
      t('toastDownloadStartedTitle'),
      t('toastDownloadStartedMsg', { name: event.payload.name }),
    );
  });

  await listen<{ name: string; path: string; success: boolean }>('download-finished', (event) => {
    const { name, path, success } = event.payload;
    const match = downloadsHistory.find(
      (d) => d.status === 'downloading' && (d.path === path || d.name === name),
    );
    if (match) {
      match.status = success ? 'done' : 'failed';
      if (path) match.path = path;
    } else {
      const nowTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      downloadsHistory.unshift({
        name: name || 'download',
        path: path || '',
        status: success ? 'done' : 'failed',
        time: nowTime,
      });
    }
    if (success) hasUnseenDownload = true;
    updateDownloadBadge();
    if (document.getElementById('downloads-popover')?.classList.contains('open')) {
      const anchor =
        document.querySelector<HTMLElement>('[data-action="open-downloads-popover"]') ||
        document.getElementById('btn-downloads-main');
      if (anchor) {
        closeAllPopovers();
        openDownloadsPopover(anchor);
      }
    }
    if (success) {
      showToast(t('toastDownloadDoneTitle'), t('toastDownloadDoneMsg', { name }));
    } else {
      showToast(t('toastErrorTitle'), t('toastDownloadFailedMsg'), undefined, undefined, 'error');
    }
  });
}

// ==================== BOOTSTRAP ====================
async function init(): Promise<void> {
  wireEvents();
  renderAll();
  startDomTicker();

  try {
    await loadInitialData();
    renderAll();
  } catch (err) {
    showToast(t('toastErrorTitle'), String(err), undefined, undefined, 'error');
  }

  try {
    await listenBackendEvents();
  } catch (err) {
    console.error('Failed to listen backend events:', err);
  }
}

void init();
