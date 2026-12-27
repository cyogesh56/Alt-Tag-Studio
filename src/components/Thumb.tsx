import React from 'react';
import { ImageOff } from 'lucide-react';
import { useThumb } from '../lib/thumbs';
import { cn } from '../lib/utils';

export interface ThumbSource {
  root: any;
  projectId: string;
  pagePath: string;
}

export const Thumb: React.FC<ThumbSource & { src: string | null; fit?: 'cover' | 'contain'; className?: string }> = ({ root, projectId, pagePath, src, fit = 'cover', className }) => {
  const { ref, url } = useThumb(root, projectId, pagePath, src);
  return (
    <div ref={ref} aria-hidden="true" className={cn('checker flex items-center justify-center overflow-hidden', className)}>
      {url ? (
        <img src={url} alt="" draggable={false} className={cn('h-full w-full', fit === 'cover' ? 'object-cover' : 'object-contain')} />
      ) : url === null ? (
        <ImageOff size={16} className="text-muted" />
      ) : null}
    </div>
  );
};
