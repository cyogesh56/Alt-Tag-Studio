import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Globe, Search, Square, X } from 'lucide-react';
import { siteImageFile } from '../lib/connections';
import { FileNode } from '../lib/fileSystem';
import { getImageContext, ImageContext } from '../lib/images';
import { auditSite, SitePageAudit } from '../lib/website';
import { Button, IconButton, inputClass, Select } from '../ui/controls';
import { useFeedback } from '../ui/overlays';
import { ReportBody, saveCsv } from './ReportView';
import { cn } from '../lib/utils';

const LIMITS = [1, 10, 50, 200].map((n) => ({ value: String(n), label: n === 1 ? 'This page' : `Up to ${n} pages` }));

interface WebsiteViewProps {
  canGenerate: boolean;
  /** Ask the AI about an image. Shows its own errors. */
  describe: (file: File, context: ImageContext) => Promise<string | null>;
  onClose: () => void;
}

export const WebsiteView: React.FC<WebsiteViewProps> = ({ canGenerate, describe, onClose }) => {
  const { toast } = useFeedback();
  const [address, setAddress] = useState('');
  const [limit, setLimit] = useState('10');
  const [progress, setProgress] = useState<{ done: number; found: number } | null>(null);
  const [error, setError] = useState('');
  const [site, setSite] = useState<{ id: string; host: string; pages: SitePageAudit[]; more: number; failed: { url: string; reason: string }[] } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const run = useRef(0);
  useEffect(() => { inputRef.current?.focus(); }, []);
  useEffect(() => window.connections?.onSiteProgress(setProgress), []);

  const check = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!address.trim()) return inputRef.current?.focus();
    const mine = ++run.current;
    setError('');
    setProgress({ done: 0, found: 1 });
    try {
      const r = await window.connections!.checkSite(address, Number(limit));
      if (mine !== run.current) return;
      setSite({ id: crypto.randomUUID(), host: new URL(r.pages[0].url).host, pages: auditSite(r.pages), more: r.more, failed: r.failed });
    } catch (err: any) {
      if (mine === run.current && err.message !== 'Stopped.') setError(err.message);
    } finally {
      if (mine === run.current) setProgress(null);
    }
  };

  // The report expects a project, so the website is dressed as one.
  const pages = useMemo(() => (site?.pages ?? []).map((p): FileNode => ({ name: p.path, kind: 'file', path: p.path, handle: p })), [site]);
  const audits = useMemo(() => Object.fromEntries((site?.pages ?? []).map((p) => [p.path, p.audit])), [site]);
  const root = useMemo(() => ({ loadImage: (url: string) => siteImageFile(url) }), [site]);

  const suggest = async (page: FileNode, index: number) => {
    const p: SitePageAudit = page.handle;
    const img = p.images[index];
    if (!img.originalSrc) return null;
    let file: File;
    try {
      file = img.originalSrc.startsWith('data:') ? new File([await (await fetch(img.originalSrc)).blob()], 'image') : await siteImageFile(img.originalSrc);
    } catch {
      toast('The image could not be loaded from the website.', 'error');
      return null;
    }
    return describe(file, getImageContext(p.html, img, 'html'));
  };

  const checking = progress !== null;
  return (
    <section aria-labelledby="website-title" className="flex h-full flex-col bg-surface">
      <header className="flex h-16 shrink-0 items-center gap-4 border-b border-line px-6">
        <h1 id="website-title" className="text-lg font-semibold">Check a website</h1>
        <p role="status" className="truncate text-sm text-muted">
          {checking ? `Checking ${Math.min(progress.done + 1, progress.found)} of ${progress.found} page${progress.found === 1 ? '' : 's'}` : site ? `${site.pages.length} page${site.pages.length === 1 ? '' : 's'} on ${site.host}` : ''}
        </p>
        <div className="ml-auto flex items-center gap-2">
          {site && <Button disabled={checking} onClick={() => saveCsv(pages, audits, `${site.host.replace(/[^\w.-]/g, '-')}-alt-text.csv`)}>Export CSV</Button>}
          <IconButton label="Close website check" onClick={onClose}><X size={20} aria-hidden="true" /></IconButton>
        </div>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-5xl px-6 py-8">
          <form onSubmit={check} className="flex flex-wrap items-start gap-2">
            <div className="relative min-w-64 flex-1">
              <Globe size={16} aria-hidden="true" className="absolute left-3 top-3 text-muted" />
              <input
                ref={inputRef} type="text" inputMode="url" autoComplete="off" spellCheck={false} value={address} placeholder="example.com"
                aria-label="Website address" aria-invalid={!!error || undefined} aria-describedby={error ? 'website-error' : undefined}
                onChange={(e) => { setAddress(e.target.value); setError(''); }} className={cn(inputClass, 'h-10 pl-10', error && 'shadow-[inset_0_0_0_1px_var(--danger)]')}
              />
              {error && <p id="website-error" role="alert" className="mt-2 text-sm text-danger">{error}</p>}
            </div>
            <Select label="How much to check" value={limit} onChange={setLimit} options={LIMITS} className="w-40" />
            {checking
              ? <Button size="md" onClick={() => { run.current++; setProgress(null); window.connections?.stopSite(); }}><Square size={16} aria-hidden="true" /> Stop</Button>
              : <Button size="md" type="submit" variant="primary"><Search size={16} aria-hidden="true" /> Check</Button>}
          </form>
          <div aria-hidden="true" className="mt-4 h-0.5 overflow-hidden rounded-full">
            {checking && <div className="h-full origin-left bg-accent transition-transform duration-300 ease-out" style={{ transform: `scaleX(${Math.max(0.04, progress.done / progress.found)})` }} />}
          </div>
          {site ? (
            <div className={cn('mt-8 transition-opacity duration-200', checking && 'pointer-events-none opacity-45')} inert={checking}>
              {(site.more > 0 || site.failed.length > 0) && (
                <p className="mb-8 text-sm text-muted">
                  {[site.more > 0 && `${site.more} more page${site.more === 1 ? ' was' : 's were'} found but not opened.`, site.failed.length > 0 && `${site.failed.length} could not be opened: ${site.failed.slice(0, 3).map((f) => new URL(f.url).pathname).join(', ')}${site.failed.length > 3 ? '…' : ''}`].filter(Boolean).join(' ')}
                </p>
              )}
              <ReportBody key={site.id} mode="website" pages={pages} audits={audits} isScanning={false} root={root} projectId={site.id} canGenerate={canGenerate}
                onOpen={(p) => window.open(p.handle.url)}
                onFix={async (_p, _i, alt) => {
                  await navigator.clipboard.writeText(alt);
                  toast('Alt text copied. Paste it where you edit your website.', 'success');
                }}
                onSuggest={suggest} />
            </div>
          ) : !checking && (
            <div className="flex flex-col items-center gap-2 py-24 text-center">
              <Globe size={40} className="text-muted" aria-hidden="true" />
              <p className="text-base font-medium">See which images need alt text on any live website</p>
              <p className="text-sm text-muted">It is checked as a signed-out visitor. Nothing on the website is changed.</p>
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
