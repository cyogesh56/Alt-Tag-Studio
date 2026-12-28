import { describe, expect, it } from 'vitest';
import { createSeenText, flattenArgs, kindOfCall } from './approval';

describe('approving changes', () => {
  it('lists nested arguments', () => {
    expect(flattenArgs({ id: 7, items: [{ alt: 'A hut' }, { alt: '' }], none: [] })).toEqual([
      { path: 'id', value: '7' }, { path: 'items[1].alt', value: 'A hut' }, { path: 'items[2].alt', value: '(empty)' }, { path: 'none', value: '[]' },
    ]);
  });
  it('treats only content changes as the same kind', () => {
    const a = kindOfCall('asset', { action: 'update', id: 1, alt: 'A' });
    expect(kindOfCall('asset', { action: 'update', id: 2, alt: 'B' })).toBe(a);
    expect(kindOfCall('asset', { action: 'delete', id: 2, alt: 'B' })).not.toBe(a);
    expect(kindOfCall('asset', { action: 'update', id: 2, alt: 'B', folder: 'x' })).not.toBe(a);
    expect(kindOfCall('other', { action: 'update', id: 1, alt: 'A' })).not.toBe(a);
    expect(kindOfCall('t', { actions: [{ update: { id: 1 } }] })).not.toBe(kindOfCall('t', { actions: [{ remove: { id: 1 } }] }));
    expect(kindOfCall('t', { live: true })).not.toBe(kindOfCall('t', { live: false }));
  });
  it('only accepts whole addresses that were shown', () => {
    const seen = createSeenText();
    seen.add('{"url":"https:\\/\\/cdn.example\\/a.png?x=1&amp;y=2"} and https://cdn.example/b.png');
    expect(seen.has('https://cdn.example/a.png?x=1&y=2')).toBe(true);
    expect(seen.has('https://cdn.example/b.png')).toBe(true);
    expect(seen.has('https://cdn.example/b')).toBe(false);
    expect(seen.has('https://cdn.example/b.png?secret=1')).toBe(false);
  });
});
