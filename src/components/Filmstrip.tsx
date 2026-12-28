import React, { memo, useEffect, useRef } from 'react';
import { ImageRef } from '../lib/images';
import { ImageStatus, STATUS_LABEL } from '../lib/status';
import { StatusBadge } from '../ui/status';
import { Thumb, ThumbSource } from './Thumb';
import { cn } from '../lib/utils';

interface FilmstripProps extends ThumbSource {
  images: ImageRef[];
  statuses: ImageStatus[];
  currentIndex: number;
  onSelect: (index: number) => void;
}

export const fileNameOf = (src: string | null) => (src?.startsWith('data:') ? 'inline image' : src?.split(/[?#]/)[0].split('/').pop()) || 'image without a source';

const Item = memo(({ img, i, status, on, onSelect, ...source }: ThumbSource & { img: ImageRef; i: number; status: ImageStatus; on: boolean; onSelect: (i: number) => void }) => (
  <button
    type="button"
    tabIndex={on ? 0 : -1}
    aria-label={`Image ${i + 1}, ${fileNameOf(img.originalSrc)}, ${STATUS_LABEL[status]}`}
    aria-current={on || undefined}
    data-selected-mark={on || undefined}
    onClick={() => onSelect(i)}
    className={cn(
      'relative size-14 shrink-0 rounded-lg transition-[box-shadow,scale,opacity] duration-200 ease-out',
      on ? 'shadow-[0_0_0_2px_var(--surface),0_0_0_4px_var(--accent-ink)]' : 'hover:scale-105',
    )}
  >
    <Thumb {...source} src={img.originalSrc} className="size-14 rounded-lg" />
    <StatusBadge status={status} />
  </button>
));
Item.displayName = 'FilmstripItem';

export const Filmstrip: React.FC<FilmstripProps> = memo(({ images, statuses, currentIndex, onSelect, root, projectId, pagePath }) => {
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const list = listRef.current;
    const el = list?.children[currentIndex] as HTMLElement | undefined;
    if (!list || !el) return;
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    list.scrollTo({ left: el.offsetLeft - list.clientWidth / 2 + el.offsetWidth / 2, behavior: calm ? 'auto' : 'smooth' });
  }, [currentIndex, images.length]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.altKey || e.metaKey || e.ctrlKey) return;
    const next = { ArrowRight: currentIndex + 1, ArrowLeft: currentIndex - 1, Home: 0, End: images.length - 1 }[e.key];
    if (next === undefined || next < 0 || next >= images.length) return;
    e.preventDefault();
    onSelect(next);
    (listRef.current?.children[next] as HTMLElement | undefined)?.focus({ preventScroll: true });
  };

  return (
    <div ref={listRef} role="group" aria-label="Images on this page" onKeyDown={onKeyDown} className="relative flex shrink-0 gap-2 overflow-x-auto p-2">
      {images.map((img, i) => (
        <Item key={i} img={img} i={i} status={statuses[i]} on={i === currentIndex} onSelect={onSelect} root={root} projectId={projectId} pagePath={pagePath} />
      ))}
    </div>
  );
});
Filmstrip.displayName = 'Filmstrip';
