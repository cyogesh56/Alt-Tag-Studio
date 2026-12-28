// Helps the user judge what an AI wants to change through a connected service.

/** "a.b[0].c" → value pairs, so nested arguments read as a short list. */
export const flattenArgs = (value: unknown, path = ''): { path: string; value: string }[] => {
  if (value && typeof value === 'object') {
    const entries = Array.isArray(value) ? value.map((v, i) => [`${path}[${i + 1}]`, v] as const) : Object.entries(value).map(([k, v]) => [path ? `${path}.${k}` : k, v] as const);
    if (entries.length) return entries.flatMap(([p, v]) => flattenArgs(v, p));
    return path ? [{ path, value: Array.isArray(value) ? '[]' : '{}' }] : [];
  }
  return [{ path, value: value === '' ? '(empty)' : String(value) }];
};

// One tool can do many things ("action": "update" or "delete"), so these values are part of what was allowed.
const DECIDES = /action|method|operation|command|ability|tool|type|status|state|mode|publish|delete|query|mutation|name$/i;

/** Two calls with the same kind differ only in content, such as which image and what text. */
export const kindOfCall = (tool: string, args: unknown): string => {
  const parts = flattenArgs(args).map(({ path, value }) => {
    const shape = path.replace(/\[\d+\]/g, '[]');
    const key = shape.split('.').pop()!;
    return DECIDES.test(key) || value === 'true' || value === 'false' ? `${shape}=${value}` : shape;
  });
  return [tool, ...[...new Set(parts)].sort()].join('|');
};

/** Every address the AI has been shown, so it can only open images it was given. */
export const createSeenText = () => {
  let seen = '';
  const plain = (s: string) => s.replace(/\\\//g, '/').replace(/&amp;|\\u0026/g, '&');
  return {
    add: (text: string) => { seen += `\n${plain(text)}`; },
    has: (url: string) => {
      const u = plain(url);
      // The whole address must have been shown, not just the start of a longer one.
      for (let i = seen.indexOf(u); i !== -1; i = seen.indexOf(u, i + 1)) {
        const next = seen[i + u.length];
        if (next === undefined || /[\s"'<>\\),\]}]/.test(next)) return true;
      }
      return false;
    },
  };
};
