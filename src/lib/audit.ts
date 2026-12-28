// Project-wide alt-text checks.
import type { PageFormat } from './formats';
import { parseImages, ImageRef } from './images';

export type IssueKind = 'missing' | 'suspicious' | 'decorative';

export interface ImageIssue {
  /** Position of the image among all images in the file (matches the editor's "Image N"). */
  index: number;
  line: number;
  src: string | null;
  alt: string | null;
  kind: IssueKind;
  reason: string;
  /** On a live website: how many other pages show the same image the same way. */
  alsoOn?: number;
}

export interface ImageAudit {
  total: number;
  withAlt: number;
  issues: ImageIssue[];
}

const GENERIC_ALT = new Set([
  'image', 'img', 'photo', 'picture', 'pic', 'graphic', 'icon', 'logo', 'banner', 'figure', 'screenshot',
  'untitled', 'placeholder', 'alt', 'alt text', 'image description', 'thumbnail', 'spacer', 'blank', 'null', 'undefined',
]);
const FILE_EXT = /\.(jpe?g|png|gif|webp|svg|avif|bmp|tiff?|ico)\b/i;
const REDUNDANT_START = /^(an?\s+)?(image|picture|photo(graph)?|graphic|pic)\s+(of|showing|shows)\b/i;

/** Why an existing, non-empty alt text looks wrong, or null if it looks fine. */
export function suspiciousReason(alt: string, src: string | null): string | null {
  const text = alt.trim();
  const lower = text.toLowerCase();
  const fileName = src ? src.split(/[?#]/)[0].split('/').pop()?.toLowerCase() ?? '' : '';
  const baseName = fileName.replace(/\.[a-z0-9]+$/, '');
  if (GENERIC_ALT.has(lower.replace(/[.!]$/, ''))) return 'Generic word instead of a description';
  if (FILE_EXT.test(text) || (fileName && (lower === fileName || lower === baseName))) return 'Looks like a file name';
  if (/^[\w-]+$/.test(text) && /[_-]/.test(text) && /\d/.test(text)) return 'Looks like a file name';
  if (REDUNDANT_START.test(text)) return 'Starts with "image of" (screen readers already say "image")';
  if (text.length > 150) return `Long (${text.length} characters); consider a caption or longer description elsewhere`;
  return null;
}

export function auditContent(content: string, format: PageFormat, images: ImageRef[] = parseImages(content, format)): ImageAudit {
  const issues: ImageIssue[] = [];
  // Images are in document order, so lines are counted once for the whole file.
  let line = 1;
  let pos = 0;
  images.forEach((img, index) => {
    for (; pos < img.startIndex; pos++) if (content.charCodeAt(pos) === 10) line++;
    const base = { index, line, src: img.originalSrc, alt: img.alt };
    if (img.altExpr) return; // code provides it; there is no text here to judge
    if (img.alt === null) {
      issues.push({ ...base, kind: 'missing', reason: 'No alt text' });
    } else if (img.alt.trim() === '') {
      issues.push({ ...base, kind: 'decorative', reason: 'Marked decorative (empty alt); check it adds no information' });
    } else {
      const reason = suspiciousReason(img.alt, img.originalSrc);
      if (reason) issues.push({ ...base, kind: 'suspicious', reason });
    }
  });
  return { total: images.length, withAlt: images.filter((i) => i.alt !== null).length, issues };
}
