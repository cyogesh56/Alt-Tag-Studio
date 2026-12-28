import React, { useRef } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ChevronLeft, ChevronRight, Globe, ImageOff } from 'lucide-react';
import { IconButton } from '../ui/controls';

interface StageProps {
  url: string;
  error: string;
  src: string | null;
  alt: string;
  index: number;
  total: number;
  isGenerating: boolean;
  onPrev: () => void;
  onNext: () => void;
}

const SLIDE = {
  enter: (dir: number) => ({ opacity: 0, x: dir * 40 }),
  center: { opacity: 1, x: 0 },
  exit: (dir: number) => ({ opacity: 0, x: dir * -40 }),
};

/** The large image. Slides in the direction you're moving. */
export const Stage: React.FC<StageProps> = ({ url, error, src, alt, index, total, isGenerating, onPrev, onNext }) => {
  const last = useRef({ index, dir: 1 });
  if (last.current.index !== index) last.current = { index, dir: index > last.current.index ? 1 : -1 };
  const { dir } = last.current;
  const isRemote = /online/.test(error);

  return (
    <div className="relative min-h-32 flex-1 overflow-hidden rounded-2xl bg-sunken">
      <AnimatePresence initial={false} custom={dir}>
        <motion.div
          key={url || `${index}-${error}`}
          custom={dir}
          variants={SLIDE}
          initial="enter"
          animate="center"
          exit="exit"
          transition={{ duration: 0.24, ease: [0.2, 0, 0, 1] }}
          className="absolute inset-0 flex items-center justify-center px-16 py-6"
        >
          {url ? (
            <img src={url} alt={alt || `Preview of ${src ?? 'image'}`} className="checker max-h-full max-w-full rounded-lg object-contain" />
          ) : (
            <div className="flex max-w-sm flex-col items-center gap-2 text-center">
              {error && (isRemote ? <Globe size={32} className="text-muted" aria-hidden="true" /> : <ImageOff size={32} className="text-muted" aria-hidden="true" />)}
              <p className="text-sm">{error || 'Loading image…'}</p>
              <p className="break-all font-mono text-xs text-muted">{src && src.length > 120 ? `${src.slice(0, 120)}…` : src}</p>
            </div>
          )}
        </motion.div>
      </AnimatePresence>
      {isGenerating && url && <div aria-hidden="true" className="scan pointer-events-none absolute inset-0 overflow-hidden rounded-2xl" />}
      <div className="pointer-events-none absolute inset-0 flex items-center justify-between px-2">
        <IconButton label="Previous image" keys="alt+up" side="right" onClick={onPrev} disabled={index === 0} className="pointer-events-auto size-10 rounded-full bg-raised text-ink shadow-pop hover:bg-raised disabled:opacity-0">
          <ChevronLeft size={20} aria-hidden="true" />
        </IconButton>
        <IconButton label="Next image" keys="alt+down" side="left" onClick={onNext} disabled={index >= total - 1} className="pointer-events-auto size-10 rounded-full bg-raised text-ink shadow-pop hover:bg-raised disabled:opacity-0">
          <ChevronRight size={20} aria-hidden="true" />
        </IconButton>
      </div>
    </div>
  );
};
