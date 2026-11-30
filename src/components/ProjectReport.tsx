import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ClipboardList, Download, ExternalLink, X } from 'lucide-react';
import { FileNode, EDITABLE_FILE_RE, isMarkdownFile } from '../lib/fileSystem';
import { auditContent, ImageIssue, IssueKind } from '../lib/audit';
import { cn } from '../lib/utils';

interface FileResult {
  node: FileNode;
  total: number;
  withAlt: number;
  issues: ImageIssue[];
  error?: string;
}

interface ProjectReportProps {
  tree: FileNode[];
  /** Content of files open in the editor (includes unsaved changes). */
  getOpenContent: (path: string) => string | undefined;
  onOpenImage: (node: FileNode, imageIndex: number) => void;
  onClose: () => void;
}

const KIND_LABEL: Record<IssueKind, string> = { missing: 'Missing', suspicious: 'Needs review', decorative: 'Decorative' };
const KIND_STYLE: Record<IssueKind, string> = {
  missing: 'bg-red-50 text-red-700 border-red-200 dark:bg-red-500/10 dark:text-red-300 dark:border-red-500/30',
  suspicious: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-500/10 dark:text-amber-300 dark:border-amber-500/30',
  decorative: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-700/40 dark:text-slate-300 dark:border-slate-600',
};

const flattenPages = (nodes: FileNode[], out: FileNode[] = []) => {
  for (const n of nodes) {
    if (n.kind === 'directory') flattenPages(n.children ?? [], out);
    else if (EDITABLE_FILE_RE.test(n.name)) out.push(n);
  }
  return out;
};

const csvCell = (v: string | number | null) => `"${String(v ?? '').replace(/"/g, '""')}"`;

export const ProjectReport: React.FC<ProjectReportProps> = ({ tree, getOpenContent, onOpenImage, onClose }) => {
  const [results, setResults] = useState<FileResult[]>([]);
  const [scanned, setScanned] = useState(0);
  const [total, setTotal] = useState(0);
  const [kinds, setKinds] = useState<Record<IssueKind, boolean>>({ missing: true, suspicious: true, decorative: false });
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    let cancelled = false;
    const pages = flattenPages(tree);
    setTotal(pages.length);
    setScanned(0);
    setResults([]);
    (async () => {
      const out: FileResult[] = [];
      for (const node of pages) {
        if (cancelled) return;
        try {
          const content = getOpenContent(node.path) ?? (await (await node.handle.getFile()).text());
          out.push({ node, ...auditContent(content, isMarkdownFile(node.name)) });
        } catch {
          out.push({ node, total: 0, withAlt: 0, issues: [], error: 'Could not read this file' });
        }
        if (cancelled) return;
        setScanned(out.length);
        setResults([...out]);
      }
    })();
    return () => {
      cancelled = true;
    };
    // Scan once per opening; getOpenContent reads live editor state.
  }, [tree]); // eslint-disable-line react-hooks/exhaustive-deps

  const totals = useMemo(() => {
    const t = { images: 0, withAlt: 0, missing: 0, suspicious: 0, decorative: 0 };
    for (const r of results) {
      t.images += r.total;
      t.withAlt += r.withAlt;
      for (const i of r.issues) t[i.kind]++;
    }
    return t;
  }, [results]);

  const visible = results
    .map((r) => ({ ...r, shown: r.issues.filter((i) => kinds[i.kind]) }))
    .filter((r) => r.shown.length > 0 || r.error);

  const exportCsv = () => {
    const rows = [['File', 'Line', 'Image #', 'Image source', 'Current alt', 'Status', 'Reason']];
    for (const r of results) for (const i of r.issues) rows.push([r.node.path, String(i.line), String(i.index + 1), i.src ?? '', i.alt ?? '', KIND_LABEL[i.kind], i.reason]);
    const csv = rows.map((row) => row.map(csvCell).join(',')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = 'alt-text-report.csv';
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const done = scanned === total;
  const coverage = totals.images ? Math.round((totals.withAlt / totals.images) * 100) : 100;

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="report-title" className="fixed inset-0 bg-slate-900/50 backdrop-blur-md z-[100] flex items-center justify-center p-6 animate-fade-in">
      <div className="glass-panel rounded-2xl p-6 w-full max-w-4xl shadow-float flex flex-col max-h-[90vh]">
        <header className="flex justify-between items-start mb-4 gap-4">
          <div>
            <h2 id="report-title" className="text-xl font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2">
              <ClipboardList className="w-5 h-5" aria-hidden="true" /> Project report
            </h2>
            <p role="status" className="text-sm text-slate-500 dark:text-slate-400 mt-1">
              {done ? `Scanned ${total} page${total === 1 ? '' : 's'}. Open files include unsaved changes.` : `Scanning ${scanned} of ${total} pages…`}
            </p>
          </div>
          <div className="flex gap-2 shrink-0">
            <button onClick={exportCsv} disabled={!done || results.every((r) => r.issues.length === 0)} className="px-3 py-2 rounded-lg text-sm font-bold border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 flex items-center gap-2">
              <Download className="w-4 h-4" aria-hidden="true" /> Export CSV
            </button>
            <button ref={closeRef} onClick={onClose} aria-label="Close report" className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 focus:ring-2 focus:ring-indigo-500 outline-none">
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
        </header>

        <dl className="grid grid-cols-4 gap-3 mb-4">
          {[
            ['Images with alt', `${coverage}%`, `${totals.withAlt} of ${totals.images}`],
            ['Missing', totals.missing, 'no alt attribute'],
            ['Needs review', totals.suspicious, 'file names, generic words…'],
            ['Decorative', totals.decorative, 'empty alt'],
          ].map(([label, value, hint]) => (
            <div key={label as string} className="bg-slate-50 dark:bg-slate-800/50 rounded-xl border border-slate-200 dark:border-slate-700 p-3">
              <dt className="text-xs font-bold text-slate-500 uppercase tracking-wider">{label}</dt>
              <dd className="text-2xl font-bold text-slate-800 dark:text-slate-100">{value}</dd>
              <dd className="text-[11px] text-slate-500">{hint}</dd>
            </div>
          ))}
        </dl>

        <fieldset className="flex gap-2 mb-3">
          <legend className="sr-only">Show issues</legend>
          {(Object.keys(KIND_LABEL) as IssueKind[]).map((k) => (
            <label key={k} className={cn('px-3 py-1 rounded-full border text-xs font-bold cursor-pointer select-none', kinds[k] ? KIND_STYLE[k] : 'border-slate-200 dark:border-slate-700 text-slate-500')}>
              <input type="checkbox" className="sr-only" checked={kinds[k]} onChange={() => setKinds((v) => ({ ...v, [k]: !v[k] }))} />
              {KIND_LABEL[k]} ({totals[k]})
            </label>
          ))}
        </fieldset>

        <div className="flex-1 overflow-y-auto pr-1 custom-scrollbar" tabIndex={0} aria-label="Issues by file">
          {done && visible.length === 0 && (
            <p className="text-sm text-slate-500 py-8 text-center">{totals.images === 0 ? 'No images found in this project.' : 'Nothing to show for the selected filters.'}</p>
          )}
          {visible.map((r) => (
            <section key={r.node.path} className="mb-4">
              <h3 className="text-sm font-bold text-slate-700 dark:text-slate-200 font-mono mb-1">
                {r.node.path} <span className="font-sans font-normal text-xs text-slate-500">· {r.withAlt} of {r.total} images have alt</span>
              </h3>
              {r.error && <p className="text-xs text-red-600">{r.error}</p>}
              <table className="w-full text-xs table-fixed">
                <colgroup>
                  <col className="w-16" />
                  <col className="w-56" />
                  <col className="w-28" />
                  <col />
                  <col className="w-16" />
                </colgroup>
                <thead className="sr-only">
                  <tr><th>Line</th><th>Image</th><th>Status</th><th>Current alt and reason</th><th>Action</th></tr>
                </thead>
                <tbody>
                  {r.shown.map((i) => (
                    <tr key={i.index} className="border-t border-slate-200 dark:border-slate-800 align-top">
                      <td className="py-1.5 pr-2 text-slate-500 whitespace-nowrap">Line {i.line}</td>
                      <td className="py-1.5 pr-2 font-mono break-all max-w-[14rem] text-slate-700 dark:text-slate-300">{i.src ?? '(no src)'}</td>
                      <td className="py-1.5 pr-2"><span className={cn('px-2 py-0.5 rounded-full border font-bold whitespace-nowrap', KIND_STYLE[i.kind])}>{KIND_LABEL[i.kind]}</span></td>
                      <td className="py-1.5 pr-2 text-slate-600 dark:text-slate-300">
                        {i.alt ? <span className="italic">“{i.alt}”</span> : null}
                        <span className="block text-slate-500">{i.reason}</span>
                      </td>
                      <td className="py-1.5 text-right">
                        <button onClick={() => onOpenImage(r.node, i.index)} className="text-indigo-600 dark:text-indigo-400 font-bold hover:underline inline-flex items-center gap-1 whitespace-nowrap">
                          Open <ExternalLink className="w-3 h-3" aria-hidden="true" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
};
