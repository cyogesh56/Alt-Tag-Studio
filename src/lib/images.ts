// Finding images in HTML / Markdown source and writing alt text back safely.

export interface ImageRef {
  id: string;
  kind: 'html' | 'md';
  startIndex: number;
  endIndex: number;
  fullTag: string;
  originalSrc: string | null;
  /** Current alt text (decoded). `null` when there is no alt at all; `''` for decorative images. */
  alt: string | null;
  /** Position of the existing alt attribute inside `fullTag` (HTML only). */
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

export function parseImages(content: string, isMarkdown = false): ImageRef[] {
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
    const src = get('src')?.value || get('data-src')?.value || (srcset ? firstSrcsetUrl(srcset) : null);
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
  let newTag: string;

  if (img.kind === 'md') {
    newTag = `![${escapeMarkdownAlt(alt)}](${img.mdTarget ?? img.originalSrc ?? ''})`;
  } else {
    const attr = `alt="${escapeAttribute(alt)}"`;
    if (img.altAttr) {
      newTag = img.fullTag.slice(0, img.altAttr.start) + attr + img.fullTag.slice(img.altAttr.end);
    } else {
      newTag = img.fullTag.replace(/\s*(\/?)>$/, (_m, slash: string) => ` ${attr}${slash ? ' /' : ''}>`);
    }
  }
  return content.slice(0, img.startIndex) + newTag + content.slice(img.endIndex);
}
