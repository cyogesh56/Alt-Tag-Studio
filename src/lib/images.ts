// Finding images in a page's source and writing alt text back safely.
import { parseComponentImages, readableMarkup } from './components';
import type { PageFormat } from './formats';

export interface ImageRef {
  id: string;
  kind: 'html' | 'md' | 'code';
  startIndex: number;
  endIndex: number;
  fullTag: string;
  originalSrc: string | null;
  /** Current alt text (decoded). `null` when there is no alt at all; `''` for decorative images. */
  alt: string | null;
  /** Set when code decides the alt text, e.g. `product.name`. `alt` then holds it in braces. */
  altExpr?: string;
  /** Set when code decides which image is shown, so there is no file to look at. */
  srcExpr?: string;
  /** Where the last attribute ends inside `fullTag` (component files only). */
  lastAttrEnd?: number;
  /** Position of the existing alt attribute inside `fullTag` (not Markdown). */
  altAttr?: { start: number; end: number };
  /** Raw text inside the Markdown `( … )`, kept unchanged on rewrite. */
  mdTarget?: string;
}

interface Attr {
  name: string;
  value: string | null;
  start: number;
  end: number;
}

const ENTITY_MAP: Record<string, string> = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ' };

export const decodeEntities = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, code: string) => {
    if (code[0] === '#') {
      const n = code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m;
    }
    return ENTITY_MAP[code.toLowerCase()] ?? m;
  });

const escapeAttribute = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const escapeMarkdownAlt = (s: string) => s.replace(/\\/g, '\\\\').replace(/\[/g, '\\[').replace(/\]/g, '\\]');

/** Collapse line breaks and runs of whitespace so alt text stays on one line. */
export const normalizeAltText = (s: string) => s.replace(/\s+/g, ' ').trim();

/** Blank out regions where an `<img>` is not real markup, keeping every index in place. */
const maskNonMarkup = (content: string, isMarkdown: boolean) => {
  const blank = (m: string) => m.replace(/[^\n]/g, ' ');
  let masked = content
    .replace(/<!--[\s\S]*?(?:-->|$)/g, blank)
    .replace(/<script\b[\s\S]*?(?:<\/script\s*>|$)/gi, blank)
    .replace(/<style\b[\s\S]*?(?:<\/style\s*>|$)/gi, blank)
    .replace(/<template\b[\s\S]*?(?:<\/template\s*>|$)/gi, blank)
    .replace(/<textarea\b[\s\S]*?(?:<\/textarea\s*>|$)/gi, blank);
  if (isMarkdown) {
    masked = masked
      .replace(/^(```|~~~)[^\n]*\n[\s\S]*?(?:^\1[^\n]*$|(?![\s\S]))/gm, blank)
      .replace(/`[^`\n]+`/g, blank);
  }
  return masked;
};

/** Tokenise the attributes of a start tag. Offsets are relative to the tag. */
const parseAttributes = (tag: string): Attr[] => {
  const attrs: Attr[] = [];
  const nameEnd = tag.match(/^<[a-z0-9]+/i);
  let pos = nameEnd ? nameEnd[0].length : 0;
  const re = /\s*([^\s"'>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?|\s*\//y;
  while (pos < tag.length) {
    re.lastIndex = pos;
    const m = re.exec(tag);
    if (!m || m[0].length === 0) break;
    if (m[1]) {
      const leading = m[0].length - m[0].trimStart().length;
      const raw = m[2] ?? m[3] ?? m[4];
      attrs.push({
        name: m[1].toLowerCase(),
        value: raw === undefined ? null : decodeEntities(raw),
        start: pos + leading,
        end: pos + m[0].length,
      });
    }
    pos += m[0].length;
  }
  return attrs;
};

const firstSrcsetUrl = (srcset: string) => srcset.trim().split(/\s*,\s*/)[0]?.split(/\s+/)[0] || null;

export function parseImages(content: string, format: PageFormat = 'html'): ImageRef[] {
  const isMarkdown = format === 'md';
  if (format !== 'html' && !isMarkdown) {
    return parseComponentImages(content, format).sort((a, b) => a.startIndex - b.startIndex).map((img, i) => ({ ...img, id: `img_${i}` }));
  }
  const matches: ImageRef[] = [];
  let masked = maskNonMarkup(content, isMarkdown);

  if (isMarkdown) {
    const mdRegex = /!\[((?:\\.|\[[^\]\n]*\]|[^[\]\\\n])*)\]\(\s*(<[^>\n]*>|[^)\s]+)((?:\s+(?:"[^"]*"|'[^']*'|\([^)]*\)))?\s*)\)/g;
    let m: RegExpExecArray | null;
    while ((m = mdRegex.exec(masked)) !== null) {
      const fullTag = content.slice(m.index, m.index + m[0].length);
      const target = m[2].startsWith('<') ? m[2].slice(1, -1) : m[2];
      matches.push({
        id: '',
        kind: 'md',
        startIndex: m.index,
        endIndex: m.index + m[0].length,
        fullTag,
        originalSrc: target || null,
        // Markdown can't mark an image as decorative, so `![](…)` counts as missing alt.
        alt: m[1] ? m[1].replace(/\\(.)/g, '$1') : null,
        mdTarget: fullTag.slice(m[1].length + 4, -1),
      });
    }
    // Hide Markdown images from the HTML pass (an `<img/...>` target would look like a tag).
    for (const img of matches) {
      masked = masked.slice(0, img.startIndex) + ' '.repeat(img.endIndex - img.startIndex) + masked.slice(img.endIndex);
    }
  }

  // Quoted attribute values may contain ">", so they are matched as whole units.
  const imgRegex = /<img\b(?:"[^"]*"|'[^']*'|[^'">])*>/gi;
  let m: RegExpExecArray | null;
  while ((m = imgRegex.exec(masked)) !== null) {
    const fullTag = content.slice(m.index, m.index + m[0].length);
    const attrs = parseAttributes(fullTag);
    const get = (name: string) => attrs.find((a) => a.name === name);
    const altAttr = get('alt');
    const srcset = get('srcset')?.value;
    const lazy = get('data-src')?.value;
    const own = get('src')?.value;
    // Pages that load images late put a tiny embedded placeholder in src.
    const src = (lazy && own?.startsWith('data:') ? lazy : own) || lazy || (srcset ? firstSrcsetUrl(srcset) : null);
    matches.push({
      id: '',
      kind: 'html',
      startIndex: m.index,
      endIndex: m.index + fullTag.length,
      fullTag,
      originalSrc: src ? src.trim() : null,
      alt: altAttr ? altAttr.value ?? '' : null,
      altAttr: altAttr ? { start: altAttr.start, end: altAttr.end } : undefined,
    });
  }

  matches.sort((a, b) => a.startIndex - b.startIndex);
  return matches.map((img, i) => ({ ...img, id: `img_${i}` }));
}

/** Return `content` with `img`'s alt text replaced. `newAlt` is treated as plain text and fully escaped. */
export function writeAltText(content: string, img: ImageRef, newAlt: string): string {
  const alt = normalizeAltText(newAlt);
  // Saving without changing it leaves the code in charge.
  if (img.altExpr && alt === img.alt) return content;
  let newTag: string;

  if (img.kind === 'md') {
    newTag = `![${escapeMarkdownAlt(alt)}](${img.mdTarget ?? img.originalSrc ?? ''})`;
  } else {
    const attr = `alt="${escapeAttribute(alt)}"`;
    if (img.altAttr) {
      newTag = img.fullTag.slice(0, img.altAttr.start) + attr + img.fullTag.slice(img.altAttr.end);
    } else if (img.lastAttrEnd) {
      // Follow the file's own layout: one attribute per line, or all on one line.
      const at = img.lastAttrEnd;
      const line = img.fullTag.slice(0, at).match(/\n([ \t]*)[^\n]*$/);
      newTag = `${img.fullTag.slice(0, at)}${line ? `\n${line[1]}` : ' '}${attr}${img.fullTag.slice(at)}`;
    } else {
      newTag = img.fullTag.replace(/\s*(\/?)>$/, (_m, slash: string) => ` ${attr}${slash ? ' /' : ''}>`);
    }
  }
  return content.slice(0, img.startIndex) + newTag + content.slice(img.endIndex);
}

// ---- Context around an image (used to write better alt text) ---------------

export interface ImageContext {
  pageTitle?: string;
  pageLanguage?: string;
  heading?: string;
  caption?: string;
  /** Set when the image sits inside a link: its alt text should say where the link goes. */
  linkHref?: string;
  linkText?: string;
  nearbyText?: string;
  fileName?: string;
}

const stripTags = (html: string) =>
  normalizeAltText(
    decodeEntities(
      html
        .replace(/<(script|style|template)\b[\s\S]*?<\/\1\s*>/gi, ' ')
        .replace(/<!--[\s\S]*?-->/g, ' ')
        .replace(/<[^>]*>/g, ' '),
    ),
  );

const stripMarkdown = (md: string) =>
  normalizeAltText(
    md
      .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/\]\([^)]*\)/g, ' ')
      .replace(/[[\]#*_`>|-]+/g, ' '),
  );

const clip = (s: string, max: number, fromEnd = false) => {
  if (s.length <= max) return s;
  return fromEnd ? '…' + s.slice(s.length - max).replace(/^\S*\s/, '') : s.slice(0, max).replace(/\s\S*$/, '') + '…';
};

/** Gather what a sighted reader would see around the image. All values are plain text. */
export function getImageContext(source: string, img: ImageRef, format: PageFormat): ImageContext {
  const isMarkdown = format === 'md';
  const content = format === 'html' || isMarkdown ? source : readableMarkup(source, format);
  const before = content.slice(0, img.startIndex);
  const after = content.slice(img.endIndex);
  const ctx: ImageContext = {};
  if (img.originalSrc) ctx.fileName = img.originalSrc.split(/[?#]/)[0].split('/').pop() || undefined;

  if (isMarkdown) {
    const title = content.match(/^#\s+(.+)$/m);
    if (title) ctx.pageTitle = stripMarkdown(title[1]);
    const headings = [...before.matchAll(/^#{1,6}\s+(.+)$/gm)];
    if (headings.length) ctx.heading = stripMarkdown(headings[headings.length - 1][1]);
    const link = before.match(/\[\s*$/) && after.match(/^\s*\]\(([^)\s]+)/);
    if (link) ctx.linkHref = link[1];
    const textBefore = clip(stripMarkdown(before.slice(-1200)), 300, true);
    const textAfter = clip(stripMarkdown(after.slice(0, 1200)), 300);
    ctx.nearbyText = textBefore || textAfter ? `${textBefore} [image] ${textAfter}`.trim() : undefined;
  } else {
    const title = content.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    if (title) ctx.pageTitle = stripTags(title[1]) || undefined;
    const lang = content.match(/<html\b[^>]*\blang\s*=\s*["']?([a-zA-Z-]+)/i);
    if (lang) ctx.pageLanguage = lang[1];

    const headings = [...before.matchAll(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1\s*>/gi)];
    if (headings.length) ctx.heading = stripTags(headings[headings.length - 1][2]) || undefined;

    // Inside a <figure>? Use its <figcaption>.
    const figOpen = before.toLowerCase().lastIndexOf('<figure');
    if (figOpen !== -1 && before.toLowerCase().indexOf('</figure', figOpen) === -1) {
      const figEnd = after.toLowerCase().indexOf('</figure');
      const figure = content.slice(figOpen, figEnd === -1 ? undefined : img.endIndex + figEnd);
      const cap = figure.match(/<figcaption\b[^>]*>([\s\S]*?)<\/figcaption\s*>/i);
      if (cap) ctx.caption = stripTags(cap[1]) || undefined;
    }

    // Inside an <a>? Note where it goes and any visible link text.
    // (the first <a> after the last </a>; searched this way so pages with many links stay fast)
    const closes = [...before.matchAll(/<\/a\s*>/gi)];
    const lastClose = closes[closes.length - 1];
    const openFrom = lastClose ? lastClose.index + lastClose[0].length : 0;
    const openAt = before.slice(openFrom).search(/<a\b[^>]*>/i);
    const aOpen = openAt === -1 ? -1 : openFrom + openAt;
    if (aOpen !== -1) {
      const openTag = before.slice(aOpen).match(/^<a\b[^>]*>/i)?.[0] ?? '';
      const href = openTag.match(/(?:\s|:)(?:href|to)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
      if (href) ctx.linkHref = decodeEntities(href[1] ?? href[2] ?? href[3] ?? '') || undefined;
      const aClose = after.search(/<\/a\s*>/i);
      const inner = before.slice(aOpen + openTag.length) + ' ' + (aClose === -1 ? '' : after.slice(0, aClose));
      ctx.linkText = stripTags(inner) || undefined;
    }

    const textBefore = clip(stripTags(before.slice(-2000)), 300, true);
    const textAfter = clip(stripTags(after.slice(0, 2000)), 300);
    ctx.nearbyText = textBefore || textAfter ? `${textBefore} [image] ${textAfter}`.trim() : undefined;
  }
  return ctx;
}
