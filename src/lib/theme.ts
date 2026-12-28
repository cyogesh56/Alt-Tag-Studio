// Light/dark mode and the system accent color, kept readable on every surface.
import { useEffect, useState } from 'react';
import { Appearance, ThemeMode } from './platform';

type Rgb = [number, number, number];

const parseHex = (hex: string): Rgb | null => {
  const m = hex.replace('#', '').match(/^([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i);
  return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : null;
};
const toHex = (c: Rgb) => '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [0, 1, 2].map((i) => a[i] + (b[i] - a[i]) * t) as Rgb;

const luminance = (c: Rgb) => {
  const [r, g, b] = c.map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

export const contrast = (a: string, b: string) => {
  const [x, y] = [luminance(parseHex(a)!), luminance(parseHex(b)!)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

/** Move `color` toward `target` until it reaches `ratio` against every background. */
const until = (color: Rgb, target: Rgb, against: Rgb[], ratio: number): Rgb => {
  for (let t = 0; t <= 1; t += 0.02) {
    const c = mix(color, target, t);
    if (against.every((bg) => contrast(toHex(c), toHex(bg)) >= ratio)) return c;
  }
  return target;
};

const WHITE: Rgb = [255, 255, 255];
const BLACK: Rgb = [0, 0, 0];

/** Accent tokens derived from any color, with AA contrast guaranteed. */
export function accentTokens(hex: string, dark: boolean) {
  const base = parseHex(hex);
  if (!base) return null;
  const surface = dark ? parseHex('#202124')! : WHITE;
  const soft = mix(surface, base, dark ? 0.24 : 0.12);
  const solid = until(base, BLACK, [WHITE], 4.6);
  const backgrounds = dark ? [surface, parseHex('#2a2b2f')!, soft] : [surface, parseHex('#ececef')!, soft];
  const ink = until(base, dark ? WHITE : BLACK, backgrounds, 4.6);
  return {
    '--accent': toHex(solid),
    '--accent-hover': toHex(mix(solid, BLACK, 0.14)),
    '--on-accent': '#ffffff',
    '--accent-ink': toHex(ink),
    '--accent-soft': toHex(soft),
  };
}

const ACCENT_VARS = ['--accent', '--accent-hover', '--on-accent', '--accent-ink', '--accent-soft'];

/** Applies the theme to <html> and follows system changes live. */
export function useTheme(mode: ThemeMode, useSystemAccent: boolean) {
  const [systemDark, setSystemDark] = useState(() => matchMedia('(prefers-color-scheme: dark)').matches);
  const [appearance, setAppearance] = useState<Appearance>({ accent: null });
  const isDark = mode === 'system' ? systemDark : mode === 'dark';

  useEffect(() => {
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => setSystemDark(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    const d = window.desktop;
    if (!d) return;
    document.documentElement.dataset.platform = d.platform;
    if (d.material) document.documentElement.dataset.material = '';
    d.getAppearance().then(setAppearance).catch(() => {});
    return d.onAppearance(setAppearance);
  }, []);

  useEffect(() => window.desktop?.setTheme(mode), [mode]);

  useEffect(() => {
    document.documentElement.toggleAttribute('data-fullscreen', !!appearance.fullscreen);
  }, [appearance.fullscreen]);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', isDark);
    const tokens = useSystemAccent && appearance.accent ? accentTokens(appearance.accent, isDark) : null;
    for (const name of ACCENT_VARS) {
      if (tokens) root.style.setProperty(name, tokens[name as keyof typeof tokens]);
      else root.style.removeProperty(name);
    }
  }, [isDark, appearance.accent, useSystemAccent]);

  return { isDark, hasSystemAccent: !!appearance.accent };
}
