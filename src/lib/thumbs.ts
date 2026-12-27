// Small previews for lists. Each image is decoded once, scaled down, and cached.
import { useEffect, useRef, useState } from 'react';
import { resolveImagePath } from './fileSystem';

const MAX_SIDE = 320;
const MAX_ENTRIES = 600;
const cache = new Map<string, Promise<string | null>>();

let running = 0;
const waiting: (() => void)[] = [];
const slot = async <T,>(job: () => Promise<T>): Promise<T> => {
  if (running >= 4) await new Promise<void>((r) => waiting.push(r));
  running++;
  try {
    return await job();
  } finally {
    running--;
    waiting.shift()?.();
  }
};

const render = async (root: any, pagePath: string, src: string): Promise<string | null> => {
  const r = await resolveImagePath(root, pagePath, src);
  if (r.status !== 'found') return null;
  try {
    const bitmap = await createImageBitmap(r.file);
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = new OffscreenCanvas(Math.max(1, Math.round(bitmap.width * scale)), Math.max(1, Math.round(bitmap.height * scale)));
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    return URL.createObjectURL(await canvas.convertToBlob({ type: 'image/webp', quality: 0.8 }));
  } catch {
    // SVGs can't be decoded this way; the browser can still show them directly.
    return URL.createObjectURL(r.file);
  }
};

export const getThumb = (root: any, projectId: string, pagePath: string, src: string) => {
  const folder = pagePath.split('/').slice(0, -1).join('/');
  const key = `${projectId}|${folder}|${src}`;
  let hit = cache.get(key);
  if (!hit) {
    hit = slot(() => render(root, pagePath, src)).catch(() => null);
    cache.set(key, hit);
    if (cache.size > MAX_ENTRIES) {
      const [oldest, value] = cache.entries().next().value!;
      cache.delete(oldest);
      value.then((url) => url && URL.revokeObjectURL(url));
    }
  }
  return hit;
};

/** Loads a thumbnail when its element comes near the viewport. `null` = not available. */
export function useThumb(root: any, projectId: string, pagePath: string, src: string | null) {
  const ref = useRef<HTMLDivElement>(null);
  const [url, setUrl] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    if (!src) {
      setUrl(null);
      return;
    }
    const el = ref.current;
    if (!el) return;
    let live = true;
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        io.disconnect();
        getThumb(root, projectId, pagePath, src).then((u) => live && setUrl(u));
      },
      { rootMargin: '240px' },
    );
    io.observe(el);
    return () => {
      live = false;
      io.disconnect();
    };
  }, [root, projectId, pagePath, src]);
  return { ref, url };
}
