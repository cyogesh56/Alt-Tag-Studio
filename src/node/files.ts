// Lets the shared page and image code read a normal folder on disk.
import fs from 'node:fs/promises';
import path from 'node:path';
import { auditContent, ImageAudit } from '../lib/audit';
import { formatOf, MAX_COMPONENT_CHARS } from '../lib/formats';
import { buildFileTree, flattenPages } from '../lib/pages';

const TYPES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', avif: 'image/avif', bmp: 'image/bmp', ico: 'image/x-icon' };

/** The real location of `target`, or an error when it (or a link in its path) leads outside `root`. */
export const insideFolder = async (root: string, target: string): Promise<string> => {
  const [realRoot, real] = await Promise.all([fs.realpath(root), fs.realpath(path.resolve(root, target))]);
  const rel = path.relative(realRoot, real);
  if (rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) throw new Error('That path is outside the folder.');
  return real;
};

const fileHandle = (root: string, full: string) => ({
  kind: 'file',
  name: path.basename(full),
  getFile: async () => {
    const real = await insideFolder(root, full);
    return new File([new Uint8Array(await fs.readFile(real))], path.basename(full), { type: TYPES[path.extname(full).slice(1).toLowerCase()] ?? '' });
  },
});

/** A folder that behaves like the browser's directory handle, limited to reading. */
export const folderHandle = (root: string, dir = root): any => ({
  kind: 'directory',
  name: path.basename(dir),
  async *values() {
    for (const e of await fs.readdir(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      // Links are skipped, so a project can't lead the check around in circles or out of the folder.
      if (e.isDirectory()) yield folderHandle(root, full);
      else if (e.isFile()) yield fileHandle(root, full);
    }
  },
  async getDirectoryHandle(name: string) {
    const full = path.join(dir, name);
    if (!(await fs.stat(full)).isDirectory()) throw new Error('Not a folder');
    return folderHandle(root, full);
  },
  async getFileHandle(name: string) {
    const full = path.join(dir, name);
    if (!(await fs.stat(full)).isFile()) throw new Error('Not a file');
    return fileHandle(root, full);
  },
});

export interface CheckedPage {
  path: string;
  audit: ImageAudit;
  error?: string;
}

export const readPage = async (root: string, page: string) => {
  const real = await insideFolder(root, page);
  return fs.readFile(real, 'utf8');
};

/** Check every page in a folder. Paths in the result use "/" and are relative to `root`. */
export async function checkFolder(root: string, keep: (path: string) => boolean = () => true): Promise<CheckedPage[]> {
  const pages = flattenPages(await buildFileTree(folderHandle(root))).filter((p) => keep(p.path));
  const out: CheckedPage[] = [];
  for (const p of pages) {
    try {
      const full = path.join(root, p.path);
      const format = formatOf(p.name);
      if (!['html', 'md'].includes(format) && (await fs.stat(full)).size > MAX_COMPONENT_CHARS * 2) continue;
      const audit = auditContent(await readPage(root, p.path), format);
      if (audit.total) out.push({ path: p.path, audit });
    } catch (e: any) {
      out.push({ path: p.path, audit: { total: 0, withAlt: 0, issues: [] }, error: e?.message ?? 'Could not be read' });
    }
  }
  return out;
}

export interface Totals {
  pages: number;
  images: number;
  missing: number;
  suspicious: number;
  decorative: number;
}
export const totalsOf = (pages: CheckedPage[]): Totals => {
  const t: Totals = { pages: pages.length, images: 0, missing: 0, suspicious: 0, decorative: 0 };
  for (const p of pages) {
    t.images += p.audit.total;
    for (const i of p.audit.issues) t[i.kind]++;
  }
  return t;
};
