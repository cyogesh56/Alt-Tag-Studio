// Turns the pages of a live website into the same results as a project folder.
import { auditContent, ImageAudit } from './audit';
import { ImageRef, parseImages } from './images';

export interface SitePageAudit {
  url: string;
  /** "/about" — how the page is shown in lists. */
  path: string;
  html: string;
  images: ImageRef[];
  audit: ImageAudit;
}

// <noscript> holds spare copies of images and tracking pixels that visitors never see.
const visible = (html: string) => html.replace(/<noscript\b[\s\S]*?<\/noscript\s*>/gi, (m) => m.replace(/[^\n]/g, ' '));

export function auditSite(pages: { url: string; html: string }[]): SitePageAudit[] {
  const seen = new Map<string, { images: number; issue?: { alsoOn?: number } }>();
  return pages.map(({ url, html }) => {
    const text = visible(html);
    const base = /<base\b[^>]*\bhref\s*=\s*["']?([^"'\s>]+)/i.exec(text)?.[1];
    const absolute = (src: string | null) => {
      if (!src) return null;
      try {
        return new URL(src, new URL(base ?? url, url)).href;
      } catch {
        return src;
      }
    };
    const images = parseImages(text).map((i) => ({ ...i, originalSrc: absolute(i.originalSrc) }));
    const full = auditContent(text, 'html', images);
    // A logo in the header is one thing to fix, not one per page.
    const onPage = new Set<string>();
    const isNew = images.map((img) => {
      const key = `${img.originalSrc}|${img.alt}`;
      if (!img.originalSrc) return true;
      const earlier = seen.get(key);
      if (!earlier) {
        seen.set(key, { images: 1 });
        onPage.add(key);
        return true;
      }
      if (onPage.has(key)) return true;
      onPage.add(key);
      if (earlier.issue) earlier.issue.alsoOn = (earlier.issue.alsoOn ?? 0) + 1;
      return false;
    });
    const issues = full.issues.filter((i) => isNew[i.index]);
    for (const i of issues) {
      const entry = seen.get(`${i.src}|${i.alt}`);
      if (entry && !entry.issue) entry.issue = i;
    }
    const kept = images.filter((_, i) => isNew[i]);
    const { pathname } = new URL(url);
    let path = pathname;
    try { path = decodeURI(pathname); } catch { /* keep it encoded */ }
    return { url, path, html: text, images, audit: { total: kept.length, withAlt: kept.filter((i) => i.alt !== null).length, issues } };
  });
}
