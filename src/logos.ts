import { invoke } from '@tauri-apps/api/core';

const faviconCache = new Map<string, string | null>();
const pendingFavicons = new Set<string>();

export function escapeHtml(str: string): string {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function extractDomain(rawUrl: string): string {
  try {
    const withScheme = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;
    const u = new URL(withScheme);
    return u.hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return 'unknown';
  }
}

export function hasBuiltinLogo(domain: string): boolean {
  return (
    domain.includes('claude.ai') ||
    domain.includes('anthropic.com') ||
    domain.includes('chatgpt.com') ||
    domain.includes('openai.com') ||
    domain.includes('gemini.google.com') ||
    domain.includes('deepseek.com') ||
    domain.includes('perplexity.ai') ||
    domain.includes('github.com')
  );
}

export function requestFaviconIfNeeded(url: string, onResolved: () => void): void {
  const domain = extractDomain(url);
  if (
    domain === 'unknown' ||
    hasBuiltinLogo(domain) ||
    faviconCache.has(domain) ||
    pendingFavicons.has(domain)
  ) {
    return;
  }

  pendingFavicons.add(domain);
  invoke<string | null>('resolve_favicon', { url })
    .then((dataUrl) => {
      faviconCache.set(domain, dataUrl);
      if (dataUrl) {
        onResolved();
      }
    })
    .catch(() => {
      faviconCache.set(domain, null);
    })
    .finally(() => {
      pendingFavicons.delete(domain);
    });
}

export function renderLogoHtml(url: string, size = 16): string {
  const domain = extractDomain(url);
  const s = Number(size) || 16;

  if (domain.includes('claude.ai') || domain.includes('anthropic.com')) {
    return `<svg width="${s}" height="${s}" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 2.2l1.8 6.1 5.6-3-3 5.6 6.1 1.8-6.1 1.8 3 5.6-5.6-3L12 23.2l-1.8-6.1-5.6 3 3-5.6-6.1-1.8 6.1-1.8-3-5.6 5.6 3z" fill="#D97757"/>
    </svg>`;
  }

  if (domain.includes('chatgpt.com') || domain.includes('openai.com')) {
    return `<svg width="${s}" height="${s}" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="9.5" fill="none" stroke="#10A37F" stroke-width="2.1"/>
      <path d="M8.5 14.5l3.5-6 3.5 6M9.8 12.2h4.4" fill="none" stroke="#10A37F" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`;
  }

  if (domain.includes('gemini.google.com')) {
    return `<svg width="${s}" height="${s}" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 2c1.2 5.4 4.6 8.8 10 10-5.4 1.2-8.8 4.6-10 10-1.2-5.4-4.6-8.8-10-10 5.4-1.2 8.8-4.6 10-10z" fill="#2563EB"/>
    </svg>`;
  }

  if (domain.includes('deepseek.com')) {
    return `<svg width="${s}" height="${s}" viewBox="0 0 24 24" aria-hidden="true">
      <rect x="2.5" y="2.5" width="19" height="19" rx="5" fill="#4D6BFE"/>
      <path d="M7.5 14.5c1.8-3.8 5.2-5.8 9-5.8-1.1 3.7-3.4 6.5-6.9 7.2-.9.2-1.8-.3-2.1-1.4z" fill="#FFFFFF"/>
      <circle cx="13.8" cy="10.8" r="1" fill="#4D6BFE"/>
    </svg>`;
  }

  if (domain.includes('perplexity.ai')) {
    return `<svg width="${s}" height="${s}" viewBox="0 0 24 24" aria-hidden="true">
      <rect x="3" y="3" width="18" height="18" rx="4" fill="#0F766E"/>
      <path d="M12 6.5v11M7.5 9.5L12 12l4.5-2.5M7.5 14.5L12 12l4.5 2.5" fill="none" stroke="#FFFFFF" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`;
  }

  if (domain.includes('github.com')) {
    return `<svg width="${s}" height="${s}" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="9.5" fill="#1F2937"/>
      <path d="M9 17c-2.5.8-2.5-1.4-3.5-1.8m7 3.8v-2.6c0-.7.2-1.2.6-1.6-2-.2-4.1-1-4.1-4.4 0-1 .3-1.8.9-2.4-.1-.2-.4-1.1.1-2.3 0 0 .8-.2 2.5.9a8.4 8.4 0 014.4 0c1.7-1.1 2.5-.9 2.5-.9.5 1.2.2 2.1.1 2.3.6.6.9 1.4.9 2.4 0 3.4-2.1 4.2-4.1 4.4.4.3.7 1 .7 2v2.2" fill="none" stroke="#FFFFFF" stroke-width="1.4" stroke-linecap="round"/>
    </svg>`;
  }

  const cached = faviconCache.get(domain);
  const initial = escapeHtml((domain.charAt(0) || 'W').toUpperCase());
  const fontSize = Math.max(9, Math.round(s * 0.62));

  if (cached) {
    return `<img src="${cached}" width="${s}" height="${s}" alt="${escapeHtml(domain)}" style="display:block;border-radius:3px;" />`;
  }

  return `<span style="display:inline-flex;width:${s}px;height:${s}px;border-radius:3px;background:#E2E8F0;color:#334155;font-size:${fontSize}px;font-weight:700;align-items:center;justify-content:center;line-height:1;">${initial}</span>`;
}
