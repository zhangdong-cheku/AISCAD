import { useSyncExternalStore } from 'react';
import { setHostUiLanguage } from './desktopHost';

export type UiLanguagePref = 'auto' | 'zh' | 'en';
export type UiLanguage = 'zh' | 'en';

const STORAGE_KEY = 'aiscad.uiLang.v1';

export function normalizeUiLanguagePref(raw: unknown): UiLanguagePref {
  if (typeof raw !== 'string') return 'auto';
  const lower = raw.trim().toLowerCase();
  if (lower === 'zh' || lower.startsWith('zh-')) return 'zh';
  if (lower === 'en' || lower.startsWith('en-')) return 'en';
  return 'auto';
}

function detectBrowserLocale(): string {
  if (typeof navigator !== 'undefined') {
    if (typeof navigator.language === 'string' && navigator.language) return navigator.language;
    if (Array.isArray(navigator.languages) && navigator.languages[0]) return navigator.languages[0];
  }
  return 'zh-CN';
}

function localeToTwoLetter(locale: string): UiLanguage {
  return (locale || '').trim().toLowerCase().startsWith('zh') ? 'zh' : 'en';
}

let hasExplicitLocalChoice = false;
let currentPref: UiLanguagePref = (() => {
  if (typeof window === 'undefined') return 'auto';
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      hasExplicitLocalChoice = true;
      return normalizeUiLanguagePref(saved);
    }
  } catch {
    // ignore storage access issues
  }
  return 'auto';
})();

let hostSystemLocale: string | null = null;
const listeners = new Set<() => void>();

let enModulePromise: Promise<typeof import('./uiLocaleEn')> | null = null;
let enModuleCache: typeof import('./uiLocaleEn') | null = null;

export function getUiLanguagePref(): UiLanguagePref {
  return currentPref;
}

export function getDetectedSystemLanguage(): UiLanguage {
  if (hostSystemLocale) return localeToTwoLetter(hostSystemLocale);
  return localeToTwoLetter(detectBrowserLocale());
}

export function getEffectiveUiLanguage(): UiLanguage {
  if (currentPref === 'zh') return 'zh';
  if (currentPref === 'en') return 'en';
  return getDetectedSystemLanguage();
}

export function pickUiText(zh: string, en: string): string {
  return getEffectiveUiLanguage() === 'en' ? en : zh;
}

function syncDomAndObserver(): void {
  if (typeof document === 'undefined') return;
  const eff = getEffectiveUiLanguage();
  document.documentElement.lang = eff === 'en' ? 'en' : 'zh-CN';
  document.documentElement.dataset.uiLang = eff;
  if (eff === 'en') {
    if (enModuleCache) {
      enModuleCache.activateEnglishDomLocalizer();
    } else {
      if (!enModulePromise) {
        enModulePromise = import('./uiLocaleEn').then((mod) => {
          enModuleCache = mod;
          return mod;
        });
      }
      void enModulePromise.then((mod) => {
        if (getEffectiveUiLanguage() === 'en') {
          mod.activateEnglishDomLocalizer();
        }
      });
    }
  } else if (enModuleCache) {
    enModuleCache.deactivateEnglishDomLocalizer();
  }
}

function emitChange(): void {
  syncDomAndObserver();
  for (const fn of listeners) fn();
}

export function setUiLanguagePref(
  nextPref: UiLanguagePref,
  options: { syncHost?: boolean } = {}
): void {
  const normalized = normalizeUiLanguagePref(nextPref);
  const prevEff = getEffectiveUiLanguage();
  const prevPref = currentPref;
  currentPref = normalized;
  hasExplicitLocalChoice = true;
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(STORAGE_KEY, normalized);
    } catch {
      // ignore storage errors
    }
  }
  if (options.syncHost !== false) {
    void setHostUiLanguage(normalized);
  }
  const nextEff = getEffectiveUiLanguage();
  if (prevPref !== normalized || prevEff !== nextEff) {
    emitChange();
  } else {
    syncDomAndObserver();
  }
}

export function syncHostLanguageStatus(hostPref?: string, systemLocale?: string): void {
  const prevEff = getEffectiveUiLanguage();
  const prevPref = currentPref;
  if (typeof systemLocale === 'string' && systemLocale.trim()) {
    hostSystemLocale = systemLocale.trim();
  }
  if (typeof hostPref === 'string' && hostPref.trim()) {
    const normHost = normalizeUiLanguagePref(hostPref);
    // Adopt persisted C# settings.json preference when browser storage had no explicit user override
    if (!hasExplicitLocalChoice || normHost !== 'auto') {
      if (!hasExplicitLocalChoice) {
        currentPref = normHost;
      }
    }
  }
  const nextEff = getEffectiveUiLanguage();
  if (prevPref !== currentPref || prevEff !== nextEff) {
    emitChange();
  } else {
    syncDomAndObserver();
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

let snapshotCache: { pref: UiLanguagePref; lang: UiLanguage } = {
  pref: currentPref,
  lang: getEffectiveUiLanguage(),
};

function getSnapshot(): { pref: UiLanguagePref; lang: UiLanguage } {
  const lang = getEffectiveUiLanguage();
  if (snapshotCache.pref !== currentPref || snapshotCache.lang !== lang) {
    snapshotCache = { pref: currentPref, lang };
  }
  return snapshotCache;
}

export function useUiLanguage(): {
  pref: UiLanguagePref;
  lang: UiLanguage;
  isEn: boolean;
  systemLang: UiLanguage;
  setPref: (pref: UiLanguagePref) => void;
  tr: (zh: string, en: string) => string;
} {
  const snap = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const isEn = snap.lang === 'en';
  return {
    pref: snap.pref,
    lang: snap.lang,
    isEn,
    systemLang: getDetectedSystemLanguage(),
    setPref: setUiLanguagePref,
    tr: (zh: string, en: string) => (isEn ? en : zh),
  };
}

if (typeof window !== 'undefined') {
  window.addEventListener('languagechange', () => {
    if (currentPref === 'auto') {
      emitChange();
    }
  });
  // Activate immediately on startup if initial resolved language is English
  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', () => syncDomAndObserver(), { once: true });
    } else {
      syncDomAndObserver();
    }
  }
}
