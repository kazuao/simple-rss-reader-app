import { useCallback, useEffect, useState } from 'react';

type StoredScheme = 'light' | 'dark' | null;
type ResolvedScheme = 'light' | 'dark';

const STORAGE_KEY = 'color-scheme';

function readStoredScheme(): StoredScheme {
  try {
    const val = localStorage.getItem(STORAGE_KEY);
    if (val === 'light' || val === 'dark') return val;
  } catch {
    // Ignore storage access errors
  }
  return null;
}

function getSystemScheme(): ResolvedScheme {
  if (typeof window === 'undefined' || !window.matchMedia) return 'light';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function applyMetaColorScheme(stored: StoredScheme): void {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  if (meta) {
    meta.content = stored ?? 'light dark';
  }
}

export function useTheme() {
  const [storedScheme, setStoredScheme] = useState<StoredScheme>(() => readStoredScheme());
  const [systemScheme, setSystemScheme] = useState<ResolvedScheme>(() => getSystemScheme());

  const resolvedScheme: ResolvedScheme = storedScheme ?? systemScheme;

  useEffect(() => {
    applyMetaColorScheme(storedScheme);
  }, [storedScheme]);

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onMediaChange = (event: MediaQueryListEvent) => {
      setSystemScheme(event.matches ? 'dark' : 'light');
    };
    media.addEventListener('change', onMediaChange);

    const onStorage = (event: StorageEvent) => {
      if (event.key === STORAGE_KEY) {
        const next = readStoredScheme();
        setStoredScheme(next);
        applyMetaColorScheme(next);
      }
    };
    window.addEventListener('storage', onStorage);

    return () => {
      media.removeEventListener('change', onMediaChange);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const toggleTheme = useCallback(() => {
    const currentSystem = getSystemScheme();
    const currentRendered: ResolvedScheme = storedScheme ?? currentSystem;
    const target: ResolvedScheme = currentRendered === 'dark' ? 'light' : 'dark';

    const nextStored: StoredScheme = target === currentSystem ? null : target;
    setStoredScheme(nextStored);
    applyMetaColorScheme(nextStored);

    try {
      if (nextStored === null) {
        localStorage.removeItem(STORAGE_KEY);
      } else {
        localStorage.setItem(STORAGE_KEY, nextStored);
      }
    } catch {
      // Theme still applies in memory even if storage is blocked
    }
  }, [storedScheme]);

  return {
    resolvedScheme,
    isOverride: storedScheme !== null,
    toggleTheme,
  };
}
