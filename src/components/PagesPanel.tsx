import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight, ChevronsUpDown, ClipboardList, Clock, FolderOpen, Globe, Plug, RefreshCw, Search, Settings, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { FileNode, flattenPages, RecentProject } from '../lib/fileSystem';
import { hasConnections } from '../lib/connections';
import { PageAudit } from '../lib/useProjectScan';
import { IconButton, Tip } from '../ui/controls';
import { Menu } from '../ui/overlays';
import { ProgressRing } from '../ui/status';
import { cn } from '../lib/utils';
import type { FileStatus } from './Editor';

interface PagesPanelProps {
  projectName: string;
  tree: FileNode[];
  /** Every page, including component files that are hidden because they have no images. */
  allPages: FileNode[];
  audits: Record<string, PageAudit>;
  collapsed: boolean;
  activePath: string | null;
  statusOf: (path: string) => FileStatus | undefined;
  unsaved: Record<string, boolean>;
  recents: RecentProject[];
  isRefreshing: boolean;
  view: 'report' | 'website' | 'services' | null;
  issueCount: number;
  onOpenPage: (node: FileNode) => void;
  onOpenProject: () => void;
  onOpenRecent: (r: RecentProject) => void;
  onRefresh: () => void;
  onView: (v: 'report' | 'website' | 'services') => void;
  onSettings: () => void;
}

const share = (a?: PageAudit) => (a && a.total ? a.withAlt / a.total : 0);
const describe = (a: PageAudit | undefined, status?: FileStatus, unsaved?: boolean) =>
  [
    a ? (a.error ? 'could not be read' : a.total ? `${a.withAlt} of ${a.total} images have alt text` : 'no images') : 'checking',
    status === 'completed' ? 'marked completed' : status === 'pending' ? 'marked pending' : '',
    unsaved ? 'unsaved changes' : '',
  ].filter(Boolean).join(', ');

/** Keep folders that contain a match. */
const filterTree = (nodes: FileNode[], q: string): FileNode[] =>
  nodes.flatMap((n) => {
    if (n.kind === 'file') return flattenPages([n]).length && n.path.toLowerCase().includes(q) ? [n] : [];
    const children = filterTree(n.children ?? [], q);
    return children.length ? [{ ...n, children }] : [];
  });

export const PagesPanel: React.FC<PagesPanelProps> = (props) => {
  const { projectName, tree, allPages, audits, collapsed, activePath, statusOf, unsaved, recents, isRefreshing, view, issueCount, onOpenPage, onOpenProject, onOpenRecent, onRefresh, onView, onSettings } = props;
  const [query, setQuery] = useState('');
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const listRef = useRef<HTMLElement>(null);
  const q = query.trim().toLowerCase();
  const visible = useMemo(() => filterTree(tree, q), [tree, q]);
  const pages = useMemo(() => flattenPages(tree), [tree]);

  // Large projects start with folders closed so the list stays readable.
  useEffect(() => {
    const dirs = allPages.length > 60 ? allPages.flatMap((p) => p.path.split('/').slice(0, -1).map((_, i, parts) => parts.slice(0, i + 1).join('/'))) : [];
    setClosed(new Set(dirs));
  }, [projectName]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = (path: string, open?: boolean) =>
    setClosed((prev) => {
      const next = new Set(prev);
      if (open ?? next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });

  // Arrow keys move through the list; left/right fold and unfold folders.
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.altKey || e.metaKey || e.ctrlKey) return;
    const rows = [...(listRef.current?.querySelectorAll<HTMLElement>('[data-row]') ?? [])];
    const at = rows.indexOf(document.activeElement as HTMLElement);
    if (at === -1) return;
    const go = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: rows.length - 1 }[e.key];
    if (go !== undefined) {
      e.preventDefault();
      rows[go]?.focus();
      return;
    }
    const dir = rows[at].dataset.dir;
    if (dir && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      e.preventDefault();
      toggle(dir, e.key === 'ArrowRight');
    }
  };

  const renderNodes = (nodes: FileNode[], level: number): React.ReactNode =>
    nodes.map((n) => {
      const pad = { paddingLeft: 8 + level * 16 };
      if (n.kind === 'directory') {
        const open = !!q || !closed.has(n.path);
        return (
          <li key={n.path}>
            <button type="button" data-row data-dir={n.path} aria-expanded={open} onClick={() => toggle(n.path)} style={pad} className="flex h-8 w-full items-center gap-2 rounded-lg pr-2 text-left text-sm text-muted transition-colors duration-150 hover:bg-hover hover:text-ink">
              <ChevronRight size={16} aria-hidden="true" className={cn('transition-transform duration-200 ease-out', open && 'rotate-90')} />
              <span className="truncate">{n.name}</span>
            </button>
            <AnimatePresence initial={false}>
              {open && (
                <motion.ul initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.18, ease: [0.2, 0, 0, 1] }} className="overflow-hidden">
                  {renderNodes(n.children ?? [], level + 1)}
                </motion.ul>
              )}
            </AnimatePresence>
          </li>
        );
      }
      const audit = audits[n.path];
      const status = statusOf(n.path);
      const on = activePath === n.path;
      const left = audit ? audit.total - audit.withAlt : 0;
      return (
        <li key={n.path}>
          <button
            type="button"
            data-row
            data-selected-mark={on || undefined}
            aria-current={on ? 'page' : undefined}
            onClick={() => onOpenPage(n)}
            style={pad}
            className={cn('flex h-8 w-full items-center gap-2 rounded-lg pr-2 text-left text-sm transition-colors duration-150', on ? 'bg-pressed font-medium' : 'hover:bg-hover')}
          >
            <ProgressRing value={status === 'completed' ? 1 : share(audit)} className={cn(audit && !audit.total && status !== 'completed' && 'opacity-40')} />
            <span className="truncate">{n.name}</span>
            {status === 'pending' && <Clock size={12} aria-hidden="true" className="text-warn" />}
            <span className="sr-only">, {describe(audit, status, unsaved[n.path])}</span>
            <span aria-hidden="true" className="ml-auto flex items-center gap-2 pl-2 text-xs font-normal text-muted tabular-nums">
              {unsaved[n.path] && <span className="size-2 rounded-full bg-accent-ink" />}
              {left > 0 && left}
            </span>
          </button>
        </li>
      );
    });

  const footer = [
    { label: 'Project report', keys: 'mod+i', icon: ClipboardList, run: () => onView('report'), on: view === 'report', count: issueCount },
    ...(hasConnections() ? [
      { label: 'Check a website', keys: 'mod+shift+c', icon: Globe, run: () => onView('website'), on: view === 'website', count: 0 },
      { label: 'Connected services', keys: undefined, icon: Plug, run: () => onView('services'), on: view === 'services', count: 0 },
    ] : []),
    { label: 'Settings', keys: 'mod+,', icon: Settings, run: onSettings, on: false, count: 0 },
  ];
  const projectMenu = [
    { label: 'Open another folder', icon: <FolderOpen size={16} aria-hidden="true" />, keys: 'mod+o', onSelect: onOpenProject },
    { label: 'Refresh file list', icon: <RefreshCw size={16} aria-hidden="true" />, onSelect: onRefresh, disabled: isRefreshing },
    ...(recents.length > 1 ? [{ type: 'separator' as const }, ...recents.filter((r) => r.name !== projectName).map((r) => ({ label: r.name, icon: <Clock size={16} aria-hidden="true" />, onSelect: () => onOpenRecent(r) }))] : []),
  ];

  if (collapsed) {
    return (
      <div className="flex h-full w-14 flex-col items-center gap-2 pb-3">
        <Menu side="right" align="start" items={projectMenu} trigger={<IconButton label={`Project: ${projectName}`} side="right"><FolderOpen size={20} aria-hidden="true" /></IconButton>} />
        <nav aria-label="Pages" className="flex min-h-0 w-full flex-1 flex-col items-center gap-1 overflow-y-auto py-1">
          {pages.map((n) => (
            <Tip key={n.path} side="right" label={n.path}>
              <button type="button" aria-label={`${n.name}, ${describe(audits[n.path], statusOf(n.path), unsaved[n.path])}`} aria-current={activePath === n.path ? 'page' : undefined} onClick={() => onOpenPage(n)} className={cn('relative flex size-10 shrink-0 items-center justify-center rounded-lg text-xs uppercase transition-colors duration-150', activePath === n.path ? 'bg-pressed font-semibold' : 'text-muted hover:bg-hover')}>
                <ProgressRing size={28} value={statusOf(n.path) === 'completed' ? 0.999 : Math.min(0.999, share(audits[n.path]))} className="absolute" />
                {n.name[0]}
              </button>
            </Tip>
          ))}
        </nav>
        {footer.map((f) => (
          <IconButton key={f.label} label={f.label} keys={f.keys} side="right" active={f.on} onClick={f.run} className="size-10"><f.icon size={20} aria-hidden="true" /></IconButton>
        ))}
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col px-2 pb-2">
      <Menu
        align="start"
        items={projectMenu}
        trigger={
          <button type="button" aria-label={`Project: ${projectName}. Switch project`} className="flex h-10 w-full shrink-0 items-center gap-2 rounded-lg px-2 text-left text-sm font-semibold transition-colors duration-150 hover:bg-hover">
            <span className="truncate">{projectName}</span>
            <ChevronsUpDown size={16} aria-hidden="true" className="ml-auto text-muted" />
          </button>
        }
      />
      <div className="relative my-2 shrink-0">
        <Search size={16} aria-hidden="true" className="absolute left-2 top-2 text-muted" />
        <input type="text" aria-label="Filter pages" placeholder="Filter pages" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') setQuery(''); }} className="h-8 w-full rounded-lg bg-hover pl-8 pr-8 text-sm outline-none focus:shadow-[inset_0_0_0_2px_var(--accent-ink)]" />
        {query && <IconButton label="Clear filter" onClick={() => setQuery('')} className="absolute right-0 top-0"><X size={16} aria-hidden="true" /></IconButton>}
      </div>
      <nav ref={listRef} aria-label="Pages" onKeyDown={onKeyDown} className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1 py-1">
        {visible.length > 0 ? <ul>{renderNodes(visible, 0)}</ul> : (
          <p className="px-2 py-2 text-sm text-muted">{q ? 'No pages match.' : 'No pages with images in this folder.'}</p>
        )}
      </nav>
      <div className="mt-2 flex shrink-0 flex-col gap-1 border-t border-line pt-2">
        {footer.map((f) => (
          <button key={f.label} type="button" onClick={f.run} aria-pressed={f.label === 'Settings' ? undefined : f.on} className={cn('flex h-8 items-center gap-2 rounded-lg px-2 text-left text-sm transition-colors duration-150 hover:bg-hover', f.on && 'bg-pressed font-medium')}>
            <f.icon size={16} aria-hidden="true" />
            {f.label}
            {f.count > 0 && <span className="ml-auto text-xs font-normal text-muted tabular-nums">{f.count}<span className="sr-only"> to fix</span></span>}
          </button>
        ))}
      </div>
    </div>
  );
};
