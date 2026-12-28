// Checks every page of the project in the background, so progress and the report are always ready.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { auditContent, ImageAudit } from './audit';
import { FileNode, flattenPages } from './fileSystem';
import { formatOf } from './formats';

export interface PageAudit extends ImageAudit {
  error?: boolean;
}

export function useProjectScan(tree: FileNode[]) {
  const pages = useMemo(() => flattenPages(tree), [tree]);
  const [audits, setAudits] = useState<Record<string, PageAudit>>({});
  const [scanned, setScanned] = useState(0);
  // Pages open in an editor report their own state, which includes unsaved edits.
  const liveRef = useRef(new Set<string>());

  useEffect(() => {
    let cancelled = false;
    setScanned(0);
    const known = new Set(pages.map((p) => p.path));
    // Earlier results stay until each page has been read again, so the lists don't flicker.
    setAudits((prev) => Object.fromEntries(Object.entries(prev).filter(([p]) => known.has(p))));
    (async () => {
      let batch: Record<string, PageAudit> = {};
      let last = performance.now();
      let done = 0;
      const flush = () => {
        const ready = batch;
        batch = {};
        const count = done;
        setAudits((prev) => {
          const next = { ...prev };
          for (const [p, a] of Object.entries(ready)) if (!liveRef.current.has(p)) next[p] = a;
          return next;
        });
        setScanned(count);
      };
      for (const page of pages) {
        try {
          const text = await (await page.handle.getFile()).text();
          batch[page.path] = auditContent(text, formatOf(page.name));
        } catch {
          batch[page.path] = { total: 0, withAlt: 0, issues: [], error: true };
        }
        if (cancelled) return;
        done++;
        if (performance.now() - last > 120) {
          flush();
          last = performance.now();
        }
      }
      if (!cancelled) flush();
    })();
    return () => { cancelled = true; };
  }, [pages]);

  const report = useCallback((path: string, audit: ImageAudit) => {
    liveRef.current.add(path);
    setAudits((prev) => ({ ...prev, [path]: audit }));
  }, []);
  /** Re-read a page from disk after its editor closed. */
  const release = useCallback(async (page: { path: string; handle: any }) => {
    liveRef.current.delete(page.path);
    try {
      const text = await (await page.handle.getFile()).text();
      setAudits((prev) => ({ ...prev, [page.path]: auditContent(text, formatOf(page.path)) }));
    } catch { /* keep the last known state */ }
  }, []);
  const reset = useCallback(() => {
    liveRef.current.clear();
    setAudits({});
  }, []);

  return { pages, audits, scanned, isScanning: scanned < pages.length, report, release, reset };
}
