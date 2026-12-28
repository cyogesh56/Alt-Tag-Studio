// Finding images in React (JSX/TSX), Vue and Astro files.
import { parse, parseExpression } from '@babel/parser';
import { MAX_COMPONENT_CHARS, PageFormat } from './formats';
import type { ImageRef } from './images';

interface Attr {
  name: string;
  /** Position in the file. */
  start: number;
  end: number;
  /** The text, when it is written in the file. `undefined` when code decides it. */
  text?: string | null;
  /** The code, when there is any. */
  expr?: string;
  node?: any;
}
interface Tag {
  name: string;
  start: number;
  end: number;
  attrs: Attr[];
}

/** Capitalised names are components; they only count as images when they have a src. */
const IMAGE_COMPONENTS = ['Image', 'Img', 'Picture', 'NuxtImg', 'NuxtPicture', 'nuxt-img', 'nuxt-picture'];
const MIGHT_HAVE_IMAGE = /<(?:img|Image|Img|Picture|NuxtImg|NuxtPicture|nuxt-img|nuxt-picture)[\s/>]/;
const isImageTag = (t: Tag) => t.name === 'img' || (IMAGE_COMPONENTS.includes(t.name) && t.attrs.some((a) => a.name === 'src'));

const ENTITIES: Record<string, string> = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ' };
const decode = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, c: string) => {
  if (c[0] !== '#') return ENTITIES[c.toLowerCase()] ?? m;
  const n = /^#x/i.test(c) ? parseInt(c.slice(2), 16) : parseInt(c.slice(1), 10);
  return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m;
});

const blank = (s: string) => s.replace(/[^\n]/g, ' ');

// ---- Reading values out of code ---------------------------------------------

const PLUGINS: any[][] = [['jsx', 'typescript', 'decorators-legacy'], ['jsx', 'flow']];
const parseCode = (code: string): any | null => {
  for (const plugins of PLUGINS) {
    try {
      return parse(code, { sourceType: 'unambiguous', errorRecovery: true, allowReturnOutsideFunction: true, allowAwaitOutsideFunction: true, plugins });
    } catch { /* try the next dialect */ }
  }
  return null;
};
const parseValue = (code: string): any | null => {
  try {
    return parseExpression(code, { plugins: ['jsx', 'typescript'] });
  } catch {
    return null;
  }
};

const unwrap = (n: any): any =>
  n && ['JSXExpressionContainer', 'TSAsExpression', 'TSNonNullExpression', 'TSSatisfiesExpression', 'ParenthesizedExpression'].includes(n.type) ? unwrap(n.expression) : n;

/** The text of an expression, `null` for null/undefined, or `undefined` when it depends on other code. */
const literal = (node: any): string | null | undefined => {
  const n = unwrap(node);
  if (!n) return undefined;
  if (n.type === 'StringLiteral') return n.value;
  if (n.type === 'TemplateLiteral' && n.expressions.length === 0) return n.quasis[0].value.cooked ?? undefined;
  if (n.type === 'NullLiteral' || (n.type === 'Identifier' && n.name === 'undefined')) return null;
  return undefined;
};

type Assets = Map<string, string>;
/** The file an expression points to: an import, require() or new URL(). */
const assetOf = (node: any, assets: Assets): string | undefined => {
  const n = unwrap(node);
  if (!n) return undefined;
  const text = literal(n);
  if (typeof text === 'string') return text;
  if (n.type === 'Identifier') return assets.get(n.name);
  if (n.type === 'MemberExpression' && !n.computed && ['src', 'default', 'href'].includes(n.property.name)) return assetOf(n.object, assets);
  if (n.type === 'CallExpression' && n.callee.name === 'require') return literal(n.arguments[0]) ?? undefined;
  if (n.type === 'NewExpression' && n.callee.name === 'URL' && n.arguments.length === 2) return literal(n.arguments[0]) ?? undefined;
  return undefined;
};

/** Names at the top of a file that stand for an image file. */
const collectAssets = (ast: any): Assets => {
  const assets: Assets = new Map();
  for (const node of ast?.program?.body ?? []) {
    if (node.type === 'ImportDeclaration') {
      if (!/\.(jpe?g|png|gif|webp|svg|avif|bmp|ico)(\?.*)?$/i.test(node.source.value)) continue;
      for (const s of node.specifiers) if (s.type !== 'ImportSpecifier') assets.set(s.local.name, node.source.value);
    } else if (node.type === 'VariableDeclaration') {
      for (const d of node.declarations) {
        const path = d.id.type === 'Identifier' ? assetOf(d.init, assets) : undefined;
        if (path) assets.set(d.id.name, path);
      }
    }
  }
  return assets;
};

// ---- React ------------------------------------------------------------------

const visit = (node: any, fn: (n: any) => void) => {
  if (!node || typeof node.type !== 'string') return;
  fn(node);
  for (const key in node) {
    if (key === 'loc' || key === 'leadingComments' || key === 'trailingComments' || key === 'innerComments' || key === 'extra') continue;
    const v = node[key];
    if (Array.isArray(v)) for (const c of v) visit(c, fn);
    else if (v && typeof v === 'object') visit(v, fn);
  }
};

const jsxTag = (content: string, el: any): Tag => ({
  name: content.slice(el.name.start, el.name.end),
  start: el.start,
  end: el.end,
  attrs: el.attributes.map((a: any): Attr => {
    const base = { start: a.start, end: a.end };
    if (a.type === 'JSXSpreadAttribute') return { ...base, name: '...', expr: content.slice(a.start + 1, a.end - 1).trim() };
    const name = content.slice(a.name.start, a.name.end);
    if (!a.value) return { ...base, name, text: '' };
    if (a.value.type === 'JSXExpressionContainer') return { ...base, name, text: literal(a.value), expr: content.slice(a.value.start + 1, a.value.end - 1).trim(), node: a.value };
    return { ...base, name, text: a.value.value };
  }),
});

// ---- Vue and Astro ------------------------------------------------------------

/** Index just after the bracket that closes the one at `i`, skipping strings and comments. */
const skipBraces = (s: string, i: number): number => {
  let depth = 0;
  for (; i < s.length; i++) {
    const c = s[i];
    if (c === '"' || c === "'") {
      const from = i;
      for (i++; i < s.length && s[i] !== c && s[i] !== '\n'; i++) if (s[i] === '\\') i++;
      if (s[i] !== c) i = from; // an apostrophe in text, not a string
    } else if (c === '`') {
      for (i++; i < s.length && s[i] !== '`'; i++) {
        if (s[i] === '\\') i++;
        else if (s[i] === '$' && s[i + 1] === '{') i = skipBraces(s, i + 1) - 1;
      }
    } else if (c === '/' && s[i + 1] === '*') {
      const end = s.indexOf('*/', i + 2);
      if (end === -1) return s.length;
      i = end + 1;
    } else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return i + 1;
  }
  return s.length;
};

const scanTags = (s: string): Tag[] => {
  const tags: Tag[] = [];
  const open = /<(img|Image|Img|Picture|NuxtImg|NuxtPicture|nuxt-img|nuxt-picture)(?=[\s/>])/g;
  let m: RegExpExecArray | null;
  while ((m = open.exec(s))) {
    const tag: Tag = { name: m[1], start: m.index, end: -1, attrs: [] };
    let i = open.lastIndex;
    while (i < s.length) {
      if (/\s/.test(s[i])) i++;
      else if (s[i] === '>') { tag.end = i + 1; break; }
      else if (s[i] === '/') i++;
      else if (s[i] === '{') {
        const start = i;
        i = skipBraces(s, i);
        const expr = s.slice(start + 1, i - 1).trim();
        if (expr.startsWith('...')) tag.attrs.push({ name: '...', start, end: i, expr });
        else if (/^[\w$]+$/.test(expr)) tag.attrs.push({ name: expr, start, end: i, expr }); // {alt} is short for alt={alt}
      } else {
        const start = i;
        while (i < s.length && !/[\s=>/]/.test(s[i])) i++;
        if (i === start) { i++; continue; }
        const attr: Attr = { name: s.slice(start, i), start, end: i, text: '' };
        const eq = /^\s*=\s*/.exec(s.slice(i, i + 200));
        if (eq) {
          i += eq[0].length;
          const c = s[i];
          if (c === '"' || c === "'") {
            const end = s.indexOf(c, i + 1);
            const stop = end === -1 ? s.length : end;
            attr.text = decode(s.slice(i + 1, stop));
            i = stop + 1;
          } else if (c === '{') {
            const from = i;
            i = skipBraces(s, i);
            attr.expr = s.slice(from + 1, i - 1).trim();
            attr.text = undefined;
          } else if (c === '`') {
            const from = i;
            for (i++; i < s.length && s[i] !== '`'; i++) if (s[i] === '\\') i++;
            i++;
            attr.expr = s.slice(from, i);
            attr.text = undefined;
          } else {
            const from = i;
            while (i < s.length && !/[\s>]/.test(s[i])) i++;
            attr.text = decode(s.slice(from, i));
          }
        }
        attr.end = Math.min(i, s.length);
        tag.attrs.push(attr);
      }
    }
    if (tag.end === -1) break;
    tags.push(tag);
    open.lastIndex = tag.end;
  }
  return tags;
};

/** Vue writes code as :alt="expression"; turn it into the shared shape. */
const fromVue = (a: Attr): Attr => {
  const bound = /^(?::|v-bind:)([\w-]+)/.exec(a.name);
  if (bound) return { ...a, name: bound[1], expr: a.text || bound[1], text: undefined };
  if (a.name === 'v-bind') return { ...a, name: '...', expr: `...${a.text}`, text: undefined };
  return a;
};

const FRONTMATTER = /^\s*---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?=\r?\n|$)/;
const maskMarkup = (content: string, format: PageFormat) => {
  let s = content;
  if (format === 'astro') s = s.replace(FRONTMATTER, blank).replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, blank);
  return s
    .replace(/<!--[\s\S]*?(?:-->|$)/g, blank)
    .replace(/<script\b[\s\S]*?(?:<\/script\s*>|$)/gi, blank)
    .replace(/<style\b[\s\S]*?(?:<\/style\s*>|$)/gi, blank);
};

const scriptOf = (content: string, format: PageFormat) =>
  format === 'astro'
    ? FRONTMATTER.exec(content)?.[1] ?? ''
    : [...content.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script\s*>/gi)].map((m) => m[1]).join('\n');

// ---- Shared -------------------------------------------------------------------

const toImage = (content: string, tag: Tag, assets: Assets): ImageRef => {
  const last = (name: string) => tag.attrs.filter((a) => a.name === name).pop();
  const alt = last('alt');
  const src = last('src');
  const spread = last('...');
  const read = (a: Attr) => (a.expr === undefined ? a.text : literal(a.node ?? parseValue(a.expr)));

  const image: ImageRef = {
    id: '',
    kind: 'code',
    startIndex: tag.start,
    endIndex: tag.end,
    fullTag: content.slice(tag.start, tag.end),
    originalSrc: null,
    alt: null,
    lastAttrEnd: (tag.attrs[tag.attrs.length - 1]?.end ?? tag.start + 1 + tag.name.length) - tag.start,
  };
  if (alt) {
    image.altAttr = { start: alt.start - tag.start, end: alt.end - tag.start };
    const text = read(alt);
    if (text === undefined) image.altExpr = alt.expr;
    else image.alt = text;
  } else if (spread) {
    image.altExpr = spread.expr; // the alt text may be passed in from somewhere else
  }
  if (image.altExpr) image.alt = `{${image.altExpr.replace(/\s+/g, ' ')}}`;
  if (src) {
    const path = src.expr === undefined ? src.text : assetOf(src.node ?? parseValue(src.expr), assets);
    if (path) image.originalSrc = path.trim();
    else image.srcExpr = src.expr?.replace(/\s+/g, ' ');
  } else if (spread) {
    image.srcExpr = spread.expr;
  }
  return image;
};

export function parseComponentImages(content: string, format: PageFormat): ImageRef[] {
  if (content.length > MAX_COMPONENT_CHARS || !MIGHT_HAVE_IMAGE.test(content)) return [];
  if (format === 'jsx') {
    const ast = parseCode(content);
    if (ast) {
      const tags: Tag[] = [];
      visit(ast.program, (n) => { if (n.type === 'JSXOpeningElement') tags.push(jsxTag(content, n)); });
      const assets = collectAssets(ast);
      return tags.filter(isImageTag).map((t) => toImage(content, t, assets));
    }
  }
  const markup = format === 'jsx' ? content.replace(/\/\*[\s\S]*?\*\//g, blank).replace(/(^|\s)\/\/[^\n]*/g, blank) : maskMarkup(content, format);
  const tags = scanTags(markup).map((t) => (format === 'vue' ? { ...t, attrs: t.attrs.map(fromVue) } : t));
  const assets = format === 'jsx' ? new Map() : collectAssets(parseCode(scriptOf(content, format)));
  return tags.filter(isImageTag).map((t) => toImage(content, t, assets));
}

/** Links made by routers read like normal links. Lengths stay the same so positions still match. */
const plainLinks = (s: string) =>
  s.replace(/<(\/?)(Link|NavLink|RouterLink|router-link|NuxtLink|nuxt-link)(?=[\s>])/g, (m, slash: string) => `<${slash}a`.padEnd(m.length));

/** The file with its code blanked out, leaving only what a visitor could read. Same length as the file. */
export function readableMarkup(content: string, format: PageFormat): string {
  if (format !== 'jsx') {
    const s = maskMarkup(content, format);
    return plainLinks(format === 'vue' ? s.replace(/\{\{[\s\S]*?\}\}/g, blank) : s.replace(/\{[^{}]*\}/g, blank));
  }
  const ast = parseCode(content);
  if (!ast) return blank(content);
  const out = [...blank(content)];
  const copy = (from: number, to: number) => { for (let i = from; i < to; i++) out[i] = content[i]; };
  visit(ast.program, (n) => {
    if (n.type === 'JSXText') copy(n.start, n.end);
    else if (n.type === 'JSXExpressionContainer' && typeof literal(n) === 'string') copy(unwrap(n).start + 1, unwrap(n).end - 1);
    else if (n.type === 'JSXClosingElement') copy(n.start, n.end);
    else if (n.type === 'JSXOpeningElement') {
      copy(n.start, n.name.end);
      copy(n.selfClosing ? n.end - 2 : n.end - 1, n.end);
      for (const a of n.attributes) if (a.type === 'JSXAttribute' && a.value?.type === 'StringLiteral') copy(a.start, a.end);
    }
  });
  return plainLinks(out.join(''));
}
