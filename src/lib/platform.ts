// What the app knows about the system it runs on.

export interface Appearance {
  accent: string | null;
  fullscreen?: boolean;
}

export type MenuCommand =
  | 'open' | 'save' | 'save-all' | 'save-copy' | 'restore' | 'undo' | 'redo'
  | 'settings' | 'report' | 'palette' | 'shortcuts' | 'toggle-pages' | 'toggle-code' | 'website' | 'services';

interface DesktopBridge {
  platform: string;
  /** True when the OS draws a translucent material behind the window. */
  material: boolean;
  getAppearance: () => Promise<Appearance>;
  onAppearance: (cb: (a: Appearance) => void) => () => void;
  setTheme: (mode: ThemeMode) => void;
  onCommand: (cb: (c: MenuCommand) => void) => () => void;
}

declare global {
  interface Window {
    desktop?: DesktopBridge;
  }
}

export type ThemeMode = 'system' | 'light' | 'dark';

export const isMac =
  typeof navigator !== 'undefined' && (typeof window !== 'undefined' && window.desktop ? window.desktop.platform === 'darwin' : /Mac|iPhone|iPad/.test(navigator.platform));

const MAC_KEYS: Record<string, string> = { mod: '⌘', shift: '⇧', alt: '⌥', enter: '↩', up: '↑', down: '↓' };
const PC_KEYS: Record<string, string> = { mod: 'Ctrl', shift: 'Shift', alt: 'Alt', enter: 'Enter', up: '↑', down: '↓' };

/** "mod+shift+z" → ["⌘","⇧","Z"] or ["Ctrl","Shift","Z"]. */
export const keyParts = (combo: string) =>
  combo.split('+').map((k) => (isMac ? MAC_KEYS : PC_KEYS)[k] ?? k.toUpperCase());

/** Value for aria-keyshortcuts. */
export const ariaKeys = (combo: string) =>
  combo
    .split('+')
    .map((k) => ({ mod: isMac ? 'Meta' : 'Control', shift: 'Shift', alt: 'Alt', enter: 'Enter', up: 'ArrowUp', down: 'ArrowDown' })[k] ?? k.toUpperCase())
    .join('+');
