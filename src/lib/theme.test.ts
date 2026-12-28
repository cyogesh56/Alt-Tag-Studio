import { describe, expect, it } from 'vitest';
import { accentTokens, contrast } from './theme';

describe('accentTokens', () => {
  // System accents range from pale yellow to near-black.
  const accents = ['#ffc600', '#007aff', '#8e8e93', '#ff2d55', '#34c759', '#000000', '#ffffff', '#0b62c4'];
  for (const dark of [false, true]) {
    for (const hex of accents) {
      it(`keeps ${hex} readable in ${dark ? 'dark' : 'light'} mode`, () => {
        const t = accentTokens(hex, dark)!;
        const surface = dark ? '#202124' : '#ffffff';
        expect(contrast(t['--on-accent'], t['--accent'])).toBeGreaterThanOrEqual(4.5);
        expect(contrast(t['--accent-ink'], surface)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(t['--accent-ink'], t['--accent-soft'])).toBeGreaterThanOrEqual(4.5);
      });
    }
  }
  it('ignores values that are not colors', () => expect(accentTokens('nope', false)).toBeNull());
});
