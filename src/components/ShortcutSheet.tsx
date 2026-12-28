import React from 'react';
import { keyParts } from '../lib/platform';
import { Sheet } from '../ui/overlays';

const GROUPS: [string, [string, string][]][] = [
  ['Writing', [['Generate', 'mod+g'], ['Save & next', 'mod+enter'], ['Undo', 'mod+z'], ['Redo', 'mod+shift+z']]],
  ['Moving around', [['Previous image', 'alt+up'], ['Next image', 'alt+down'], ['Search pages and commands', 'mod+k'], ['Project report', 'mod+i'], ['Check a website', 'mod+shift+c']]],
  ['Files', [['Open folder', 'mod+o'], ['Save page', 'mod+s'], ['Save all pages', 'mod+shift+s']]],
  ['Window', [['Show or hide pages', 'mod+b'], ['Show or hide code', 'mod+j'], ['Settings', 'mod+,'], ['This list', 'mod+/']]],
];

export const ShortcutList: React.FC = () => (
  <div className="grid gap-x-12 gap-y-6 sm:grid-cols-2">
    {GROUPS.map(([title, rows]) => (
      <section key={title}>
        <h3 className="mb-2 text-sm font-semibold">{title}</h3>
        <dl>
          {rows.map(([label, keys]) => (
            <div key={label} className="flex h-8 items-center justify-between gap-4 text-sm">
              <dt>{label}</dt>
              <dd className="flex gap-1">
                {keyParts(keys).map((k, i) => <kbd key={i} className="flex h-6 min-w-6 items-center justify-center rounded bg-sunken px-1 font-sans text-xs">{k}</kbd>)}
              </dd>
            </div>
          ))}
        </dl>
      </section>
    ))}
  </div>
);

export const ShortcutSheet: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => (
  <Sheet open={open} onClose={onClose} title="Keyboard shortcuts" className="max-w-2xl">
    <div className="overflow-y-auto p-6"><ShortcutList /></div>
  </Sheet>
);
