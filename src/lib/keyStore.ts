// API key storage. In the desktop app keys are encrypted with the OS keychain
// (Electron safeStorage, via the preload bridge). In a plain browser, or where
// the OS offers no encryption, they fall back to localStorage.

export type ApiKeys = Record<string, string>;

interface SecureKeysBridge {
  isAvailable: () => Promise<boolean>;
  get: () => Promise<ApiKeys | null>;
  set: (keys: ApiKeys) => Promise<boolean>;
}

declare global {
  interface Window {
    secureKeys?: SecureKeysBridge;
  }
}

const LEGACY_KEY = 'apiKeys';
export const EMPTY_KEYS: ApiKeys = { gemini: '', openai: '', anthropic: '' };

const readLocal = (): ApiKeys | null => {
  try {
    const raw = localStorage.getItem(LEGACY_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

let secureAvailable: boolean | null = null;
const hasSecureStore = async () => {
  if (secureAvailable === null) {
    try {
      secureAvailable = !!window.secureKeys && (await window.secureKeys.isAvailable());
    } catch {
      secureAvailable = false;
    }
  }
  return secureAvailable;
};

export const loadApiKeys = async (): Promise<ApiKeys> => {
  const local = readLocal();
  if (await hasSecureStore()) {
    const secure = (await window.secureKeys!.get()) || {};
    if (local) {
      // One-time move of plain-text keys into encrypted storage.
      const merged: ApiKeys = { ...local };
      for (const [k, v] of Object.entries(secure)) if (v) merged[k] = v;
      if (await window.secureKeys!.set(merged)) localStorage.removeItem(LEGACY_KEY);
      return { ...EMPTY_KEYS, ...merged };
    }
    return { ...EMPTY_KEYS, ...secure };
  }
  return { ...EMPTY_KEYS, ...(local || {}) };
};

export const saveApiKeys = async (keys: ApiKeys) => {
  if (await hasSecureStore()) {
    if (await window.secureKeys!.set(keys)) return;
  }
  localStorage.setItem(LEGACY_KEY, JSON.stringify(keys));
};
