import React, { memo, useEffect, useState } from 'react';
import { Maximize2, Sparkles } from 'lucide-react';
import { ImageRef } from '../lib/images';
import { ImageStatus, STATUS_LABEL } from '../lib/status';
import { Button, IconButton } from '../ui/controls';
import { StatusPill } from '../ui/status';
import { fileNameOf } from './Filmstrip';
import { Thumb, ThumbSource } from './Thumb';
import { cn } from '../lib/utils';

interface CardProps extends ThumbSource {
  img: ImageRef;
  i: number;
  status: ImageStatus;
  /** Draft text, or the alt text in the file. */
  text: string;
  canGenerate: boolean;
  onOpen: (i: number) => void;
  onSave: (i: number, alt: string) => void;
  onGenerate: (i: number) => Promise<void>;
}

const Card = memo(({ img, i, status, text, canGenerate, onOpen, onSave, onGenerate, ...source }: CardProps) => {
  const [value, setValue] = useState(text);
  const [busy, setBusy] = useState(false);
  useEffect(() => setValue(text), [text]);
  const changed = status === 'draft' || value !== text;
  const name = fileNameOf(img.originalSrc);
  const save = () => value.trim() && onSave(i, value.trim());
  return (
    <li className="flex flex-col overflow-hidden rounded-xl bg-surface shadow-[inset_0_0_0_1px_var(--line)]" style={{ contentVisibility: 'auto', containIntrinsicSize: '0 296px' }}>
      <div className="relative p-px">
        <Thumb {...source} src={img.originalSrc} fit="contain" className={cn('h-32 rounded-t-xl', busy && 'scan relative')} />
        <StatusPill status={status} className="absolute left-2 top-2" />
        <IconButton label={`Open image ${i + 1}`} side="left" onClick={() => onOpen(i)} className="absolute right-2 top-2 bg-raised text-ink hover:bg-raised"><Maximize2 size={16} aria-hidden="true" /></IconButton>
      </div>
      <div className="flex flex-1 flex-col gap-2 p-3">
        <p className="truncate text-xs text-muted">{i + 1}. {name}</p>
        <textarea
          aria-label={`Alt text for image ${i + 1}, ${name}`}
          value={value}
          rows={3}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); e.stopPropagation(); save(); } }}
          placeholder="No alt text"
          className="w-full flex-1 resize-none rounded-lg bg-canvas p-2 text-sm outline-none focus:shadow-[inset_0_0_0_2px_var(--accent-ink)]"
        />
        <div className="flex justify-between gap-2">
          <Button variant="ghost" busy={busy} disabled={!canGenerate || busy} aria-label={`${text ? 'Rewrite' : 'Generate'} alt text for image ${i + 1}`} onClick={async () => { setBusy(true); try { await onGenerate(i); } finally { setBusy(false); } }}>
            {!busy && <Sparkles size={16} aria-hidden="true" />} {text ? 'Rewrite' : 'Generate'}
          </Button>
          <Button variant={changed && value.trim() ? 'primary' : 'secondary'} disabled={!value.trim() || !changed} aria-label={`Save alt text for image ${i + 1}`} onClick={save}>Save</Button>
        </div>
      </div>
    </li>
  );
});
Card.displayName = 'ImageCard';

type Filter = 'all' | ImageStatus;

interface ImageGridProps extends ThumbSource {
  images: ImageRef[];
  statuses: ImageStatus[];
  textOf: (i: number) => string;
  canGenerate: boolean;
  onOpen: (i: number) => void;
  onSave: (i: number, alt: string) => void;
  onGenerate: (i: number) => Promise<void>;
}

/** Every image on the page at once, for reviewing drafts side by side. */
export const ImageGrid: React.FC<ImageGridProps> = ({ images, statuses, textOf, ...rest }) => {
  const [filter, setFilter] = useState<Filter>('all');
  const counts = (['missing', 'draft', 'review', 'decorative', 'done'] as ImageStatus[]).map((s) => [s, statuses.filter((x) => x === s).length] as const).filter(([, n]) => n > 0);
  const active = filter === 'all' || counts.some(([s]) => s === filter) ? filter : 'all';
  const shown = images.map((img, i) => ({ img, i })).filter(({ i }) => active === 'all' || statuses[i] === active);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div role="group" aria-label="Show" className="flex flex-wrap gap-2 pb-4">
        {([['all', images.length], ...counts] as [Filter, number][]).map(([f, n]) => (
          <Button key={f} aria-pressed={active === f} variant={active === f ? 'soft' : 'ghost'} onClick={() => setFilter(f)}>
            {f === 'all' ? 'All' : STATUS_LABEL[f]} <span className="font-normal tabular-nums">{n}</span>
          </Button>
        ))}
      </div>
      <ul className="-m-2 grid min-h-0 flex-1 auto-rows-min grid-cols-[repeat(auto-fill,minmax(224px,1fr))] gap-4 overflow-y-auto p-2">
        {shown.map(({ img, i }) => (
          <Card key={i} img={img} i={i} status={statuses[i]} text={textOf(i)} {...rest} />
        ))}
      </ul>
    </div>
  );
};
