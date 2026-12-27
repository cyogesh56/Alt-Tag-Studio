import { get, set } from 'idb-keyval';

export interface FileNode {
  name: string;
  kind: 'file' | 'directory';
  path: string;
  handle: any; // FileSystemFileHandle | FileSystemDirectoryHandle
  children?: FileNode[];
}

export const EDITABLE_FILE_RE = /\.(html?|md|markdown)$/i;
export const isMarkdownFile = (name: string) => /\.(md|markdown)$/i.test(name);

// Folders that never hold source pages and can be huge.
const SKIPPED_DIRS = new Set([
  'node_modules', '.git', '.svn', '.hg', '.next', '.nuxt', '.svelte-kit', '.cache',
  '.turbo', '.parcel-cache', '.vercel', '.netlify', 'dist', 'coverage', 'vendor', 'bower_components',
]);

export const saveProjectHandle = async (handle: any) => {
  await set('projectDirHandle', handle);
};

export const getProjectHandle = async (): Promise<any | null> => {
  return await get('projectDirHandle');
};

/**
 * A stable id for a project folder, so saved statuses and alt-text memory
 * from one project never show up in another project.
 */
export const getProjectId = async (handle: any): Promise<string> => {
  const known: { id: string; handle: any }[] = (await get('projectIds')) || [];
  for (const entry of known) {
    try {
      if (await entry.handle.isSameEntry(handle)) return entry.id;
    } catch {
      // Stale handle: skip it.
    }
  }
  const id = crypto.randomUUID();
  await set('projectIds', [...known, { id, handle }]);
  return id;
};

export interface RecentProject {
  id: string;
  name: string;
  handle: any;
  openedAt: number;
}

export const getRecentProjects = async (): Promise<RecentProject[]> => (await get('recentProjects')) || [];

export const rememberProject = async (id: string, handle: any): Promise<RecentProject[]> => {
  const others = (await getRecentProjects()).filter((r) => r.id !== id);
  const next = [{ id, name: handle.name, handle, openedAt: Date.now() }, ...others].slice(0, 6);
  await set('recentProjects', next);
  return next;
};

/** Every editable page in the tree, in display order. */
export const flattenPages = (nodes: FileNode[], out: FileNode[] = []) => {
  for (const n of nodes) {
    if (n.kind === 'directory') flattenPages(n.children ?? [], out);
    else if (EDITABLE_FILE_RE.test(n.name)) out.push(n);
  }
  return out;
};

export const verifyPermission = async (fileHandle: any, readWrite: boolean = false) => {
  const options = { mode: readWrite ? 'readwrite' : 'read' };
  if ((await fileHandle.queryPermission(options)) === 'granted') {
    return true;
  }
  try {
    if ((await fileHandle.requestPermission(options)) === 'granted') {
      return true;
    }
  } catch (e) {
    return false;
  }
  return false;
};

export const buildFileTree = async (dirHandle: any, currentPath = ''): Promise<FileNode[]> => {
  const nodes: FileNode[] = [];
  for await (const entry of dirHandle.values()) {
    const nodePath = currentPath ? `${currentPath}/${entry.name}` : entry.name;

    if (entry.kind === 'file') {
      nodes.push({ name: entry.name, kind: 'file', path: nodePath, handle: entry });
    } else if (entry.kind === 'directory' && !SKIPPED_DIRS.has(entry.name)) {
      const children = await buildFileTree(entry, nodePath);
      nodes.push({ name: entry.name, kind: 'directory', path: nodePath, handle: entry, children });
    }
  }

  nodes.sort((a, b) => {
    if (a.kind === b.kind) return a.name.localeCompare(b.name);
    return a.kind === 'directory' ? -1 : 1;
  });

  return nodes;
};

export type ResolvedImage =
  | { status: 'found'; file: File; key: string }
  | { status: 'remote'; key: string }
  | { status: 'missing'; key: string | null };

const safeDecode = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

/** Join `relative` onto `baseSegments`, resolving "." and "..". Returns null if it climbs above the root. */
const joinSegments = (baseSegments: string[], relative: string): string[] | null => {
  const out = [...baseSegments];
  for (const raw of relative.split('/')) {
    const part = safeDecode(raw);
    if (part === '' || part === '.') continue;
    if (part === '..') {
      if (out.length === 0) return null;
      out.pop();
    } else {
      out.push(part);
    }
  }
  return out;
};

const getFileAt = async (rootHandle: any, segments: string[]): Promise<File | null> => {
  if (segments.length === 0) return null;
  try {
    let dir = rootHandle;
    for (const part of segments.slice(0, -1)) dir = await dir.getDirectoryHandle(part);
    const fileHandle = await dir.getFileHandle(segments[segments.length - 1]);
    return await fileHandle.getFile();
  } catch {
    return null;
  }
};

const dataUriToFile = (uri: string): File | null => {
  const m = uri.match(/^data:([^;,]+)?((?:;[^;,]*)*?)(;base64)?,(.*)$/is);
  if (!m) return null;
  const mime = m[1] || 'application/octet-stream';
  try {
    let bytes: Uint8Array;
    if (m[3]) {
      const bin = atob(m[4].replace(/\s/g, ''));
      bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    } else {
      bytes = new TextEncoder().encode(safeDecode(m[4]));
    }
    return new File([bytes], 'inline-image', { type: mime });
  } catch {
    return null;
  }
};

/**
 * Find the image an `src` points to.
 * Relative paths are resolved from the page's own folder first (as a browser would),
 * then from the project root. Root-relative paths ("/img/a.png") resolve from the project root.
 * `key` is a project-relative identifier used for alt-text memory.
 */
export const resolveImagePath = async (rootHandle: any, pagePath: string, src: string): Promise<ResolvedImage> => {
  const trimmed = src.trim();
  if (/^data:/i.test(trimmed)) {
    const file = dataUriToFile(trimmed);
    return file ? { status: 'found', file, key: '' } : { status: 'missing', key: null };
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed) || trimmed.startsWith('//')) {
    return { status: 'remote', key: trimmed };
  }

  const clean = trimmed.split(/[?#]/)[0];
  if (!clean) return { status: 'missing', key: null };

  const pageDir = pagePath.split('/').slice(0, -1);
  const candidates: string[][] = [];
  if (clean.startsWith('/')) {
    const fromRoot = joinSegments([], clean);
    if (fromRoot) candidates.push(fromRoot);
  } else {
    const fromPage = joinSegments(pageDir, clean);
    if (fromPage) candidates.push(fromPage);
    const fromRoot = joinSegments([], clean);
    if (fromRoot && (!fromPage || fromRoot.join('/') !== fromPage.join('/'))) candidates.push(fromRoot);
  }

  for (const segments of candidates) {
    const file = await getFileAt(rootHandle, segments);
    if (file) return { status: 'found', file, key: segments.join('/') };
  }
  return { status: 'missing', key: candidates[0]?.join('/') ?? null };
};
