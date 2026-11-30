// Project-wide alt-text checks.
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

const lineAt = (content: string, index: number) => {
  let line = 1;
  for (let i = 0; i < index; i++) if (content.charCodeAt(i) === 10) line++;
  return line;
};

export function auditContent(content: string, isMarkdown: boolean): ImageAudit {
  const images: ImageRef[] = parseImages(content, isMarkdown);
  const issues: ImageIssue[] = [];
  images.forEach((img, index) => {
    const base = { index, line: lineAt(content, img.startIndex), src: img.originalSrc, alt: img.alt };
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
