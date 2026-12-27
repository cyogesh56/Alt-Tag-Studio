import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FileText, Search } from 'lucide-react';
import { FileNode } from '../lib/fileSystem';
import { Kbd } from '../ui/controls';
import { Sheet } from '../ui/overlays';
import { cn } from '../lib/utils';

export interface Command {
  id: string;
  label: string;
  icon: React.ReactNode;
  keys?: string;
  run: () => void;
}

interface PaletteProps {
  open: boolean;
  onClose: () => void;
  commands: Command[];
  pages: FileNode[];
  onOpenPage: (n: FileNode) => void;
}

/** Every word must appear; matches at the start of the name rank first. */
const rank = (text: string, name: string, words: string[]) => {
  const t = text.toLowerCase();
  if (!words.every((w) => t.includes(w))) return -1;
  return words[0] && name.toLowerCase().startsWith(words[0]) ? 2 : 1;
};

export const CommandPalette: React.FC<PaletteProps> = ({ open, onClose, commands, pages, onOpenPage }) => {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (open) {
      setQuery('');
      setActive(0);
    }
  }, [open]);

  const groups = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const pageItems = pages
      .map((n) => ({ n, r: rank(n.path, n.name, words) }))
      .filter((x) => x.r > 0)
      .sort((a, b) => b.r - a.r)
      .slice(0, words.length ? 20 : 5)
      .map(({ n }) => ({ id: `p:${n.path}`, label: n.name, detail: n.path === n.name ? '' : n.path, icon: <FileText size={16} aria-hidden="true" />, keys: undefined as string | undefined, run: () => onOpenPage(n) }));
    const commandItems = commands.filter((c) => rank(c.label, c.label, words) > 0).map((c) => ({ ...c, detail: '' }));
    return [['Pages', pageItems], ['Actions', commandItems]].filter(([, items]) => items.length) as [string, typeof pageItems][];
  }, [query, pages, commands, onOpenPage]);
  const flat = groups.flatMap(([, items]) => items);
  const at = Math.min(active, flat.length - 1);

  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [at, query]);

  const choose = (i: number) => {
    const item = flat[i];
    if (!item) return;
    onClose();
    // Let the dialog hand focus back first, so the command decides where focus goes.
    setTimeout(item.run, 0);
  };

  let n = -1;
  return (
    <Sheet open={open} onClose={onClose} title="Search pages and commands" hideTitle className="mb-auto mt-[12vh] max-w-xl" initialFocus={inputRef}>
      <div className="flex h-14 shrink-0 items-center gap-3 border-b border-line px-4">
        <Search size={20} className="text-muted" aria-hidden="true" />
        <input
          ref={inputRef}
          role="combobox"
          aria-expanded="true"
          aria-controls="palette-list"
          aria-activedescendant={flat[at] ? `palette-${at}` : undefined}
          aria-label="Search pages and commands"
          value={query}
          onChange={(e) => { setQuery(e.target.value); setActive(0); }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              setActive((at + (e.key === 'ArrowDown' ? 1 : -1) + flat.length) % Math.max(1, flat.length));
            } else if (e.key === 'Enter') {
              e.preventDefault();
              choose(at);
            }
          }}
          placeholder="Search pages and commands"
          className="h-full flex-1 bg-transparent text-base outline-none"
        />
      </div>
      <div id="palette-list" ref={listRef} role="listbox" aria-label="Results" className="max-h-96 overflow-y-auto p-2">
        {groups.map(([title, items]) => (
          <div key={title} role="group" aria-label={title} className="pb-2 last:pb-0">
            <p aria-hidden="true" className="px-2 py-1 text-xs text-muted">{title}</p>
            {items.map((item) => {
              const i = ++n;
              return (
                <div key={item.id} id={`palette-${i}`} role="option" aria-selected={i === at} onMouseMove={() => i !== at && setActive(i)} onClick={() => choose(i)} className={cn('flex h-10 items-center gap-3 rounded-lg px-2 text-sm', i === at && 'bg-hover')}>
                  {item.icon}
                  <span className="whitespace-nowrap">{item.label}</span>
                  <span className="truncate text-xs text-muted">{item.detail}</span>
                  {item.keys && <Kbd keys={item.keys} className="ml-auto text-muted" />}
                </div>
              );
            })}
          </div>
        ))}
        {flat.length === 0 && <p role="status" className="px-2 py-6 text-center text-sm text-muted">Nothing matches “{query}”.</p>}
      </div>
    </Sheet>
  );
};
