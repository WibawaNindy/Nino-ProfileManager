import { invoke } from '@tauri-apps/api/core';
import { I18N, LangCode } from './i18n';

export interface ProfileWithRuntime {
  id: string;
  name: string;
  url: string;
  domain: string;
  email: string;
  folderSlug: string;
  note: string;
  limitUntil: number | null;
  appMode: boolean;
  createdAt: number;
  updatedAt: number;
  isRunning: boolean;
  pid: number | null;
}

export interface AppSettings {
  language: LangCode;
  sortMode: SortMode;
  selectedDomain: string;
  browserMode: 'external' | 'embedded';
  browserPath: string;
  closeToTray: boolean;
}

export interface DetectedBrowser {
  name: string;
  path: string;
}

export type SortMode = 'group-web' | 'status' | 'web-az' | 'name-az';

export interface AppState {
  profiles: ProfileWithRuntime[];
  openTabs: string[];
  activeTabId: string;
  settings: AppSettings;
  detectedBrowsers: DetectedBrowser[];
  searchQuery: string;
  collapsedDomains: Set<string>;
}

export const state: AppState = {
  profiles: [],
  openTabs: [],
  activeTabId: 'main',
  settings: {
    language: 'en',
    sortMode: 'group-web',
    selectedDomain: 'all',
    browserMode: 'external',
    browserPath: '',
    closeToTray: false,
  },
  detectedBrowsers: [],
  searchQuery: '',
  collapsedDomains: new Set(),
};

export function t(key: string, params: Record<string, string | number> = {}): string {
  const dict = I18N[state.settings.language] || I18N.en;
  let val = (dict as Record<string, unknown>)[key];
  if (val === undefined) val = (I18N.en as Record<string, unknown>)[key];
  if (typeof val !== 'string') return key;
  return val.replace(/\{(\w+)\}/g, (_, k) =>
    params[k] !== undefined ? String(params[k]) : '',
  );
}

export function getSortLabel(mode: string): string {
  const dict = I18N[state.settings.language] || I18N.en;
  return dict.sortModes[mode] || I18N.en.sortModes['group-web'];
}

export function getShortTimeZone(): string {
  try {
    const parts = new Intl.DateTimeFormat('en-US', { timeZoneName: 'short' }).formatToParts(
      new Date(),
    );
    const tzPart = parts.find((p) => p.type === 'timeZoneName');
    return tzPart ? tzPart.value : 'Local';
  } catch {
    return 'Local';
  }
}

export function isLimited(p: ProfileWithRuntime): boolean {
  return p.limitUntil !== null && p.limitUntil > Date.now();
}

export function formatRemaining(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hrs > 0) return `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
  if (mins > 0) return `${pad(mins)}:${pad(secs)}`;
  return `${secs}s`;
}

export function formatResetClock(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())} ${getShortTimeZone()}`;
}

export function formatLocalClock(): string {
  const tz = getShortTimeZone();
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())} ${tz}`;
}

export function timestampToTimeInput(ts: number | null): string {
  if (!ts) return '';
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function timeInputToNextTimestamp(hhmm: string): number | null {
  if (!hhmm || !/^\d{2}:\d{2}$/.test(hhmm)) return null;
  const [hh, mm] = hhmm.split(':').map(Number);
  const target = new Date();
  target.setHours(hh, mm, 0, 0);
  if (target.getTime() <= Date.now()) {
    target.setDate(target.getDate() + 1);
  }
  return target.getTime();
}

export function slugifyName(name: string): string {
  const slug = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return slug || t('defaultFolderSlug');
}

export function findProfileById(id: string): ProfileWithRuntime | null {
  return state.profiles.find((p) => p.id === id) || null;
}

export function getSortedProfiles(list: ProfileWithRuntime[]): ProfileWithRuntime[] {
  const copy = [...list];
  const cmpStatus = (a: ProfileWithRuntime, b: ProfileWithRuntime) => {
    const aLim = isLimited(a) ? 1 : 0;
    const bLim = isLimited(b) ? 1 : 0;
    if (aLim !== bLim) return aLim - bLim;
    if (aLim === 1 && a.limitUntil && b.limitUntil && a.limitUntil !== b.limitUntil) {
      return a.limitUntil - b.limitUntil;
    }
    return a.name.localeCompare(b.name);
  };

  if (state.settings.sortMode === 'status') {
    return copy.sort(cmpStatus);
  }
  if (state.settings.sortMode === 'web-az' || state.settings.sortMode === 'group-web') {
    return copy.sort((a, b) => {
      const dom = a.domain.localeCompare(b.domain);
      if (dom !== 0) return dom;
      return cmpStatus(a, b);
    });
  }
  if (state.settings.sortMode === 'name-az') {
    return copy.sort((a, b) => a.name.localeCompare(b.name));
  }
  return copy;
}

export function getFilteredProfiles(): ProfileWithRuntime[] {
  const q = state.searchQuery.trim().toLowerCase();
  const filtered = state.profiles.filter((p) => {
    if (state.settings.selectedDomain !== 'all' && p.domain !== state.settings.selectedDomain) {
      return false;
    }
    if (!q) return true;
    return (
      p.name.toLowerCase().includes(q) ||
      p.email.toLowerCase().includes(q) ||
      p.url.toLowerCase().includes(q) ||
      p.domain.toLowerCase().includes(q) ||
      p.folderSlug.toLowerCase().includes(q) ||
      p.note.toLowerCase().includes(q)
    );
  });
  return getSortedProfiles(filtered);
}

export async function refreshProfiles(): Promise<void> {
  state.profiles = await invoke<ProfileWithRuntime[]>('list_profiles');
  // Sync openTabs with running profiles
  for (const p of state.profiles) {
    if (p.isRunning && !state.openTabs.includes(p.id)) {
      state.openTabs.push(p.id);
    }
  }
  state.openTabs = state.openTabs.filter((id) => {
    const p = findProfileById(id);
    return p && p.isRunning;
  });
  if (state.activeTabId !== 'main' && !state.openTabs.includes(state.activeTabId)) {
    state.activeTabId = 'main';
  }
  // Validate selectedDomain
  if (
    state.settings.selectedDomain !== 'all' &&
    !state.profiles.some((p) => p.domain === state.settings.selectedDomain)
  ) {
    state.settings.selectedDomain = 'all';
    await invoke('save_settings', { settings: { selectedDomain: 'all' } });
  }
}

export async function loadInitialData(): Promise<void> {
  const [settings, browsers] = await Promise.all([
    invoke<AppSettings>('get_settings'),
    invoke<DetectedBrowser[]>('detect_browsers'),
  ]);
  state.settings = settings;
  state.detectedBrowsers = browsers;
  await refreshProfiles();
}
