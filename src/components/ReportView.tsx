import React, { memo, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowUpRight, CircleCheck, Copy, Download, GitPullRequest, Sparkles, X } from 'lucide-react';
import { ImageIssue, IssueKind } from '../lib/audit';
import { FileNode } from '../lib/fileSystem';
import { PageAudit } from '../lib/useProjectScan';
import { ImageStatus } from '../lib/status';
import { Button, IconButton, inputClass } from '../ui/controls';
import { StatusPill } from '../ui/status';
import { fileNameOf } from './Filmstrip';
import { Thumb, ThumbSource } from './Thumb';
import { cn } from '../lib/utils';

const KIND: Record<IssueKind, { status: ImageStatus; label: string }> = {
  missing: { status: 'missing', label: 'Missing' },
  suspicious: { status: 'review', label: 'Needs review' },
  decorative: { status: 'decorative', label: 'Decorative' },
};
const PAGE_SIZE = 150;
const csvCell = (v: string | number | null) => {
  const text = String(v ?? '');
  // A leading = + - @ would run as a formula in spreadsheet apps.
  return `"${(/^[=+\-@\t]/.test(text) ? `'${text}` : text).replace(/"/g, '""')}"`;
};

interface RowProps extends Omit<ThumbSource, 'pagePath'> {
  page: FileNode;
  issue: ImageIssue;
  /** A live website can't be edited from here, so its alt text is copied instead of saved. */
  mode: 'project' | 'website';
  canGenerate: boolean;
  onOpen: (page: FileNode, index: number) => void;
  onFix: (page: FileNode, index: number, alt: string) => Promise<void>;
  onSuggest: (page: FileNode, index: number) => Promise<string | null>;
}

const Row = memo(({ page, issue, mode, canGenerate, onOpen, onFix, onSuggest, root, projectId }: RowProps) => {
  const [value, setValue] = useState(issue.alt ?? '');
  const [busy, setBusy] = useState(false);
  const name = fileNameOf(issue.src);
  const changed = !!value.trim() && value.trim() !== (issue.alt ?? '');
  const web = mode === 'website';
  const ready = web ? !!value.trim() : changed;
  const save = () => ready && onFix(page, issue.index, value.trim());
  return (
    <motion.li layout="position" exit={{ opacity: 0, x: 24 }} transition={{ duration: 0.2, ease: [0.2, 0, 0, 1] }} className="flex flex-wrap items-center gap-4 border-t border-line py-3">
      <Thumb root={root} projectId={projectId} pagePath={page.path} src={issue.src} className="size-14 shrink-0 rounded-lg" />
      <div className="w-44 min-w-0">
        <p className="truncate text-sm" title={issue.src ?? undefined}>{name}</p>
        <p className="text-xs text-muted">{!web ? `Line ${issue.line}` : issue.alsoOn ? `Also on ${issue.alsoOn} more page${issue.alsoOn === 1 ? '' : 's'}` : ''}</p>
      </div>
      <StatusPill status={KIND[issue.kind].status} className="w-32">{KIND[issue.kind].label}</StatusPill>
      <div className="flex min-w-64 flex-1 flex-col gap-1">
        <input
          type="text"
          aria-label={`Alt text for ${name}, ${web ? '' : `line ${issue.line} of `}${page.name}`}
          aria-describedby={issue.kind === 'suspicious' ? `why-${page.path}-${issue.index}` : undefined}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') save(); }}
          placeholder={issue.kind === 'decorative' ? 'Skipped by screen readers' : 'Describe this image'}
          className={cn(inputClass, 'h-10')}
        />
        {issue.kind === 'suspicious' && <p id={`why-${page.path}-${issue.index}`} className="text-xs text-muted">{issue.reason}</p>}
      </div>
      <div className="flex items-center gap-1">
        <IconButton label={canGenerate ? 'Generate' : 'Connect an AI provider to generate'} side="top" disabled={busy} onClick={async () => { setBusy(true); const t = await onSuggest(page, issue.index); if (t) setValue(t); setBusy(false); }}>
          <Sparkles size={16} aria-hidden="true" className={cn(busy && 'animate-pulse')} />
        </IconButton>
        <IconButton label={web ? 'Open page in your browser' : 'Open in workspace'} side="top" onClick={() => onOpen(page, issue.index)}><ArrowUpRight size={16} aria-hidden="true" /></IconButton>
        <Button variant={ready && changed ? 'primary' : 'secondary'} disabled={!ready || busy} onClick={save}>{web ? <><Copy size={16} aria-hidden="true" /> Copy</> : 'Save'}</Button>
      </div>
    </motion.li>
  );
});
Row.displayName = 'ReportRow';

interface ReportBodyProps extends Omit<ThumbSource, 'pagePath'> {
  mode: 'project' | 'website';
  pages: FileNode[];
  audits: Record<string, PageAudit>;
  isScanning: boolean;
  canGenerate: boolean;
  onOpen: (page: FileNode, index: number) => void;
  onFix: (page: FileNode, index: number, alt: string) => Promise<void>;
  onSuggest: (page: FileNode, index: number) => Promise<string | null>;
}
interface ReportViewProps extends Omit<ReportBodyProps, 'mode'> {
  scanned: number;
  /** Files to check, including ones that turn out to have no images. */
  total: number;
  onClose: () => void;
  onGithub: () => void;
}

export const saveCsv = (pages: FileNode[], audits: Record<string, PageAudit>, fileName: string) => {
  const lines = [['Page', 'Line', 'Image', 'Status', 'Current alt', 'Reason'].map(csvCell).join(',')];
  for (const p of pages) for (const i of audits[p.path]?.issues ?? []) lines.push([p.path, i.line, i.src, KIND[i.kind].label, i.alt, i.reason].map(csvCell).join(','));
  const url = URL.createObjectURL(new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
};

export const ReportBody: React.FC<ReportBodyProps> = ({ pages, audits, isScanning, ...row }) => {
  const [shown, setShown] = useState<Record<IssueKind, boolean>>({ missing: true, suspicious: true, decorative: false });
  const [limit, setLimit] = useState(PAGE_SIZE);
  const totals = useMemo(() => {
    const t = { images: 0, withAlt: 0, missing: 0, suspicious: 0, decorative: 0 };
    for (const p of pages) {
      const a = audits[p.path];
      if (!a) continue;
      t.images += a.total;
      t.withAlt += a.withAlt;
      for (const i of a.issues) t[i.kind]++;
    }
    return t;
  }, [pages, audits]);
  const good = totals.withAlt - totals.suspicious;
  const score = totals.images ? Math.floor((good / totals.images) * 100) : 100;

  let left = limit;
  const groups = pages.flatMap((page) => {
    const issues = (audits[page.path]?.issues ?? []).filter((i) => shown[i.kind]);
    if (!issues.length || left <= 0) return [];
    const part = issues.slice(0, left);
    left -= part.length;
    return [{ page, issues: part, audit: audits[page.path] }];
  });
  const visibleTotal = (Object.keys(shown) as IssueKind[]).reduce((n, k) => n + (shown[k] ? totals[k] : 0), 0);

  // Each part of the bar is a share of all images, so it reads as one picture of the project.
  const bar = [
    { n: good - totals.decorative, tone: 'bg-ok', label: 'Described' },
    { n: totals.decorative, tone: 'bg-control', label: 'Decorative' },
    { n: totals.suspicious, tone: 'bg-warn', label: 'Needs review' },
    { n: totals.missing, tone: 'bg-danger', label: 'Missing' },
  ];

  return (
    <>
          <div className="flex flex-wrap items-end gap-x-6 gap-y-2">
            <p className="text-[56px] font-semibold leading-[56px] tracking-tight tabular-nums">{score}%</p>
            <p className="max-w-xs pb-1 text-sm text-muted">of {totals.images} image{totals.images === 1 ? '' : 's'} have alt text that looks right.</p>
          </div>
          <div aria-hidden="true" className="mt-6 flex h-3 gap-0.5 overflow-hidden rounded-full bg-sunken">
            {bar.map((b) => b.n > 0 && <motion.div key={b.label} initial={{ flexGrow: 0 }} animate={{ flexGrow: b.n }} transition={{ duration: 0.5, ease: [0.2, 0, 0, 1] }} className={b.tone} style={{ flexBasis: 0 }} />)}
          </div>
          <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-sm">
            {bar.map((b) => (
              <div key={b.label} className="flex items-center gap-2">
                <span aria-hidden="true" className={cn('size-2 rounded-full', b.tone)} />
                <dt className="text-muted">{b.label}</dt>
                <dd className="font-medium tabular-nums">{b.n}</dd>
              </div>
            ))}
          </dl>

          <div role="group" aria-label="Show issues" className="mt-10 flex flex-wrap gap-2">
            {(Object.keys(KIND) as IssueKind[]).map((k) => (
              <Button key={k} aria-pressed={shown[k]} variant={shown[k] ? 'soft' : 'secondary'} onClick={() => setShown((s) => ({ ...s, [k]: !s[k] }))}>
                {KIND[k].label} <span className="font-normal tabular-nums">{totals[k]}</span>
              </Button>
            ))}
          </div>

          {groups.map(({ page, issues, audit }) => (
            <section key={page.path} className="mt-8">
              <h2 className="flex items-baseline gap-2 pb-2">
                <span className="text-base font-semibold">{page.path}</span>
                <span className="text-xs font-normal text-muted">{audit.withAlt} of {audit.total} have alt text</span>
              </h2>
              <ul>
                <AnimatePresence initial={false}>
                  {issues.map((i) => <Row key={`${i.index}-${i.src}-${i.kind}`} page={page} issue={i} {...row} />)}
                </AnimatePresence>
              </ul>
            </section>
          ))}
          {visibleTotal > limit && <Button className="mt-6" onClick={() => setLimit(limit + PAGE_SIZE)}>Show {Math.min(PAGE_SIZE, visibleTotal - limit)} more</Button>}
          {!isScanning && groups.length === 0 && (
            <div className="flex flex-col items-center gap-2 py-16 text-center">
              <CircleCheck size={32} className="text-ok" aria-hidden="true" />
              <p className="text-base font-medium">{totals.images === 0 ? row.mode === 'website' ? 'No images found' : 'No images in this project' : 'Nothing to fix here'}</p>
              {totals.decorative > 0 && !shown.decorative && <p className="text-sm text-muted">Turn on Decorative to double-check skipped images.</p>}
            </div>
          )}
    </>
  );
};

export const ReportView: React.FC<ReportViewProps> = ({ scanned, total, onClose, onGithub, ...body }) => {
  const { pages, audits, isScanning } = body;
  const hasIssues = pages.some((p) => audits[p.path]?.issues.length);
  return (
    <section aria-labelledby="report-title" className="flex h-full flex-col bg-surface">
      <header className="flex h-16 shrink-0 items-center gap-4 border-b border-line px-6">
        <h1 id="report-title" className="whitespace-nowrap text-lg font-semibold">Project report</h1>
        <p role="status" className="truncate text-sm text-muted">{isScanning ? `Checking ${scanned} of ${total} pages` : `${pages.length} page${pages.length === 1 ? '' : 's'}`}</p>
        <div className="ml-auto flex items-center gap-2">
          <Button onClick={onGithub} disabled={isScanning}><GitPullRequest size={16} aria-hidden="true" /> GitHub check</Button>
          <Button onClick={() => saveCsv(pages, audits, 'alt-text-report.csv')} disabled={isScanning || !hasIssues}><Download size={16} aria-hidden="true" /> Export CSV</Button>
          <IconButton label="Close report" onClick={onClose}><X size={20} aria-hidden="true" /></IconButton>
        </div>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-5xl px-6 py-8"><ReportBody mode="project" {...body} /></div>
      </div>
    </section>
  );
};
