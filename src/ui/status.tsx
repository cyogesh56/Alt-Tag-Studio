// Status is always shown with a shape as well as a color.
import React from 'react';
import { Check, CircleDashed, EyeOff, Sparkles, TriangleAlert } from 'lucide-react';
import { motion } from 'motion/react';
import { ImageStatus, STATUS_LABEL } from '../lib/status';
import { cn } from '../lib/utils';

const ICON = { missing: CircleDashed, draft: Sparkles, review: TriangleAlert, decorative: EyeOff, done: Check };
export const STATUS_TONE: Record<ImageStatus, string> = {
  missing: 'bg-danger-soft text-danger',
  draft: 'bg-accent-soft text-accent-ink',
  review: 'bg-warn-soft text-warn',
  decorative: 'bg-sunken text-ink',
  done: 'bg-ok-soft text-ok',
};

export const StatusIcon: React.FC<{ status: ImageStatus; size?: number; className?: string }> = ({ status, size = 16, className }) => {
  const Icon = ICON[status];
  return <Icon size={size} aria-hidden="true" className={className} />;
};

export const StatusPill: React.FC<{ status: ImageStatus; className?: string; children?: React.ReactNode }> = ({ status, className, children }) => (
  <span className={cn('inline-flex h-6 items-center gap-1 whitespace-nowrap rounded-full px-2 text-xs font-medium', STATUS_TONE[status], className)}>
    <StatusIcon status={status} size={12} />
    {children ?? STATUS_LABEL[status]}
  </span>
);

/** Small corner badge for thumbnails. */
export const StatusBadge: React.FC<{ status: ImageStatus }> = ({ status }) => (
  <motion.span
    key={status}
    initial={{ scale: 0.4, opacity: 0 }}
    animate={{ scale: 1, opacity: 1 }}
    transition={{ type: 'spring', stiffness: 600, damping: 24 }}
    className={cn('absolute bottom-1 right-1 flex size-4 items-center justify-center rounded-full shadow-[0_0_0_1px_var(--surface)]', STATUS_TONE[status])}
  >
    <StatusIcon status={status} size={12} />
  </motion.span>
);

/** Share of images that have alt text. Turns into a check when complete. */
export const ProgressRing: React.FC<{ value: number; size?: number; className?: string }> = ({ value, size = 16, className }) => {
  const r = size / 2 - 1.5;
  const c = 2 * Math.PI * r;
  const full = value >= 1;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true" className={cn('shrink-0', className)}>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--line-control)" strokeOpacity={0.5} strokeWidth={1.5} />
      <circle
        cx={size / 2} cy={size / 2} r={r} fill="none" stroke={full ? 'var(--ok)' : 'var(--accent-ink)'} strokeWidth={1.5} strokeLinecap="round"
        strokeDasharray={c} strokeDashoffset={c * (1 - Math.min(1, value))} opacity={value > 0 ? 1 : 0}
        transform={`rotate(-90 ${size / 2} ${size / 2})`} style={{ transition: 'stroke-dashoffset 400ms var(--ease-out), stroke 200ms' }}
      />
      {full && <path d={`M${size * 0.32} ${size * 0.52} l${size * 0.13} ${size * 0.13} l${size * 0.24} -${size * 0.27}`} fill="none" stroke="var(--ok)" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />}
    </svg>
  );
};
