import React, { useMemo } from 'react';
import { ChevronRight, ChevronDown, FileCode, Folder as FolderIcon, Image as ImageIcon, RefreshCw, Filter } from 'lucide-react';
import { FileNode, EDITABLE_FILE_RE } from '../lib/fileSystem';
import { cn } from '../lib/utils';

interface FileExplorerProps {
  tree: FileNode[];
  onToggleDir: (path: string) => void;
  onFileClick: (node: FileNode) => void;
  activePath: string | null;
  completedFiles?: Record<string, 'completed' | 'pending'>;
  /** Project id prefix for status keys; statuses are hidden until it is known. */
  statusPrefix?: string | null;
  unsavedFiles?: Record<string, boolean>;
  onRefresh: () => void;
  isRefreshing?: boolean;
  pagesOnly: boolean;
  onTogglePagesOnly: () => void;
}

/** Drop files that can't be edited, and folders left empty by that. */
const filterPages = (nodes: FileNode[]): FileNode[] =>
  nodes.flatMap((n) => {
    if (n.kind === 'file') return EDITABLE_FILE_RE.test(n.name) ? [n] : [];
    const children = filterPages(n.children ?? []);
    return children.length ? [{ ...n, children }] : [];
  });

const ICON_BUTTON =
  'p-1.5 rounded-md text-slate-500 hover:bg-slate-200 hover:text-slate-800 dark:hover:bg-slate-800 dark:hover:text-slate-100 transition-colors focus:ring-2 focus:ring-indigo-500 outline-none';

export const FileExplorer: React.FC<FileExplorerProps> = ({
  tree, onToggleDir, onFileClick, activePath, completedFiles = {}, statusPrefix = null, unsavedFiles = {},
  onRefresh, isRefreshing = false, pagesOnly, onTogglePagesOnly,
}) => {
  const visibleTree = useMemo(() => (pagesOnly ? filterPages(tree) : tree), [tree, pagesOnly]);

  const renderTree = (nodes: FileNode[], level = 0): React.ReactNode =>
    nodes.map((node) => {
      if (node.kind === 'directory') {
        return (
          <li key={node.path}>
            <button
              type="button"
              aria-expanded={!!node.isOpen}
              className="w-full flex items-center gap-1.5 py-1 px-2 text-left hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 text-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-500"
              style={{ paddingLeft: `${level * 12 + 8}px` }}
              onClick={() => onToggleDir(node.path)}
            >
              {node.isOpen ? <ChevronDown className="w-3.5 h-3.5 opacity-70 shrink-0" aria-hidden="true" /> : <ChevronRight className="w-3.5 h-3.5 opacity-70 shrink-0" aria-hidden="true" />}
              <FolderIcon className="w-4 h-4 text-indigo-400 shrink-0" aria-hidden="true" />
              <span className="truncate select-none">{node.name}</span>
            </button>
            {node.isOpen && node.children && <ul>{renderTree(node.children, level + 1)}</ul>}
          </li>
        );
      }

      const isSupportedFile = EDITABLE_FILE_RE.test(node.name);
      const isImage = /\.(jpe?g|png|gif|svg|webp|avif)$/i.test(node.name);
      const status = statusPrefix ? completedFiles[statusPrefix + node.path] : undefined;
      let statusColor = 'text-slate-400 dark:text-slate-500';
      if (isSupportedFile) {
        if (status === 'completed') statusColor = 'text-emerald-500 dark:text-emerald-400';
        else if (status === 'pending') statusColor = 'text-orange-500 dark:text-orange-400';
      }
      const isUnsaved = isSupportedFile && unsavedFiles[node.path];
      const statusLabel = status === 'completed' ? ', completed' : status === 'pending' ? ', pending update' : '';
      const row = (
        <>
          <div className={cn('w-1.5 h-1.5 rounded-full flex-shrink-0', isUnsaved ? 'bg-blue-500' : 'bg-transparent')} aria-hidden="true" />
          {isSupportedFile ? (
            <FileCode className={cn('w-4 h-4 flex-shrink-0', statusColor)} aria-hidden="true" />
          ) : isImage ? (
            <ImageIcon className="w-4 h-4 text-amber-500 flex-shrink-0" aria-hidden="true" />
          ) : (
            <div className="w-4 h-4 opacity-0 flex-shrink-0" aria-hidden="true" />
          )}
          <span className="truncate">{node.name}</span>
        </>
      );
      const rowClass = cn(
        'w-full flex items-center gap-1.5 py-1 px-2 text-sm text-left transition-colors select-none',
        activePath === node.path
          ? 'bg-indigo-50 dark:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300'
          : 'text-slate-600 dark:text-slate-400',
      );

      return (
        <li key={node.path}>
          {isSupportedFile ? (
            <button
              type="button"
              aria-label={`${node.name}${statusLabel}${isUnsaved ? ', unsaved changes' : ''}`}
              aria-current={activePath === node.path ? 'page' : undefined}
              className={cn(rowClass, 'hover:bg-slate-100 dark:hover:bg-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-500')}
              style={{ paddingLeft: `${level * 12 + 18}px` }}
              onClick={() => onFileClick(node)}
            >
              {row}
            </button>
          ) : (
            // Images and other files are shown for context but can't be opened.
            <div className={cn(rowClass, 'opacity-80 cursor-default')} style={{ paddingLeft: `${level * 12 + 18}px` }}>
              {row}
            </div>
          )}
        </li>
      );
    });

  return (
    <>
      <div className="h-12 flex items-center justify-between pl-4 pr-2 border-b border-slate-200 dark:border-slate-800 shrink-0">
        <span className="font-bold text-xs tracking-wider text-slate-500 uppercase">Explorer</span>
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={onTogglePagesOnly}
            aria-pressed={pagesOnly}
            title={pagesOnly ? 'Showing only HTML and Markdown files' : 'Show only HTML and Markdown files'}
            aria-label="Show only pages"
            className={cn(ICON_BUTTON, pagesOnly && 'text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-500/10')}
          >
            <Filter className="w-4 h-4" aria-hidden="true" />
          </button>
          <button type="button" onClick={onRefresh} disabled={isRefreshing} title="Reload files from disk" aria-label="Refresh file list" className={cn(ICON_BUTTON, 'disabled:opacity-50')}>
            <RefreshCw className={cn('w-4 h-4', isRefreshing && 'animate-spin')} aria-hidden="true" />
          </button>
        </div>
      </div>
      <nav aria-label="Project files" className="flex-1 overflow-y-auto py-2">
        {visibleTree.length > 0 ? (
          <ul>{renderTree(visibleTree)}</ul>
        ) : (
          <p className="px-4 py-2 text-xs text-slate-500">{pagesOnly ? 'No HTML or Markdown files in this folder.' : 'This folder is empty.'}</p>
        )}
      </nav>
    </>
  );
};
