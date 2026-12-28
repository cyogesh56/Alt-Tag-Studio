import React from 'react';
import { Popover } from '@base-ui/react/popover';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowRight, EyeOff, History, KeyRound, ScanText, Sparkles, TriangleAlert } from 'lucide-react';
import { AIProviderId, AltTextPrefs } from '../lib/ai';
import { suspiciousReason } from '../lib/audit';
import { ImageContext } from '../lib/images';
import { PROVIDERS } from '../lib/providers';
import { Button, IconButton, Select } from '../ui/controls';
import { cn } from '../lib/utils';

export const ProviderIcon: React.FC<{ id: AIProviderId; size?: number }> = ({ id, size = 16 }) => (
  <img src={PROVIDERS[id].iconSrc} alt="" width={size} height={size} className={cn('shrink-0', id === 'anthropic' && 'dark:invert')} />
);

interface ComposerProps {
  id: string;
  draft: string;
  onDraft: (v: string) => void;
  src: string | null;
  origin: 'ai' | 'memory' | null;
  isDecorative: boolean;
  isGenerating: boolean;
  canGenerate: boolean;
  isBatchRunning: boolean;
  providers: AIProviderId[];
  provider: string;
  onProvider: (id: string) => void;
  prefs: AltTextPrefs;
  context?: ImageContext;
  onGenerate: () => void;
  onSave: () => void;
  onDecorative: () => void;
  onConnect: () => void;
}

export const Composer: React.FC<ComposerProps> = ({
  id, draft, onDraft, src, origin, isDecorative, isGenerating, canGenerate, isBatchRunning, providers, provider, onProvider,
  prefs, context, onGenerate, onSave, onDecorative, onConnect,
}) => {
  const limit = prefs.length === 'detailed' ? 250 : 125;
  const over = draft.length > limit;
  const warning = draft.trim() ? suspiciousReason(draft, src) : null;
  const hasText = !!draft.trim();
  const note = warning
    ? { tone: 'text-warn', icon: <TriangleAlert size={16} aria-hidden="true" />, text: warning }
    : origin === 'ai'
      ? { tone: 'text-accent-ink', icon: <Sparkles size={16} aria-hidden="true" />, text: 'AI draft. Not in the file until you save.' }
      : origin === 'memory'
        ? { tone: 'text-accent-ink', icon: <History size={16} aria-hidden="true" />, text: 'Used for this image before. Check it fits here.' }
        : isDecorative && !hasText
          ? { tone: 'text-muted', icon: <EyeOff size={16} aria-hidden="true" />, text: 'Decorative. Screen readers skip it.' }
          : null;
  const contextRows = context
    ? ([['Page', context.pageTitle], ['Heading', context.heading], ['Caption', context.caption], ['Links to', context.linkHref], ['Link text', context.linkText], ['Nearby', context.nearbyText]] as const).filter(([, v]) => v)
    : [];

  return (
    <div className="shrink-0 rounded-2xl bg-surface shadow-[inset_0_0_0_1px_var(--line-control)] transition-shadow duration-150 focus-within:shadow-[inset_0_0_0_2px_var(--accent-ink)]">
      <div className="flex min-h-8 items-center justify-between gap-4 px-4 pt-3">
        <label htmlFor={id} className="text-sm font-medium">Alt text</label>
        <AnimatePresence mode="wait" initial={false}>
          {note && (
            <motion.p key={note.text} role="status" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.14 }} className={cn('flex min-w-0 items-center gap-2 text-xs', note.tone)}>
              {note.icon}
              <span>{note.text}</span>
            </motion.p>
          )}
        </AnimatePresence>
      </div>
      <textarea
        id={id}
        value={draft}
        rows={3}
        aria-describedby={`${id}-count`}
        onChange={(e) => onDraft(e.target.value)}
        placeholder="Describe what the image shows and why it's here"
        className="block w-full resize-none bg-transparent px-4 py-2 text-base outline-none"
      />
      <div className="flex flex-wrap items-center gap-2 px-2 pb-2">
        {providers.length > 0 ? (
          <Select
            quiet
            label="AI provider"
            value={provider}
            onChange={onProvider}
            options={providers.map((p) => ({ value: p, label: PROVIDERS[p].name, icon: <ProviderIcon id={p} /> }))}
          />
        ) : (
          <Button variant="soft" onClick={onConnect}><KeyRound size={16} aria-hidden="true" /> Connect AI</Button>
        )}
        <Popover.Root>
          <Popover.Trigger render={<IconButton label="What the AI sees" side="top"><ScanText size={16} aria-hidden="true" /></IconButton>} />
          <Popover.Portal>
            <Popover.Positioner side="top" align="start" sideOffset={8} className="z-50">
              <Popover.Popup className="pop w-96 max-w-[calc(100vw-32px)] rounded-xl bg-raised p-4 text-sm shadow-pop outline-none">
                <Popover.Title className="font-medium">Sent to the AI with the image</Popover.Title>
                {prefs.useContext && contextRows.length > 0 ? (
                  <dl className="mt-2 grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-xs">
                    {contextRows.map(([k, v]) => (
                      <React.Fragment key={k}>
                        <dt className="text-muted">{k}</dt>
                        <dd className="line-clamp-3 break-words">{v}</dd>
                      </React.Fragment>
                    ))}
                  </dl>
                ) : (
                  <p className="mt-2 text-xs text-muted">{prefs.useContext ? 'Only your writing style. This page has no text near the image.' : 'Only your writing style. Page context is off in Settings.'}</p>
                )}
              </Popover.Popup>
            </Popover.Positioner>
          </Popover.Portal>
        </Popover.Root>
        <Button variant="ghost" onClick={onDecorative} disabled={isGenerating}><EyeOff size={16} aria-hidden="true" /> Decorative</Button>
        <span id={`${id}-count`} className={cn('ml-auto px-2 text-xs tabular-nums', over ? 'font-medium text-warn' : 'text-muted')}>
          {draft.length} / {limit}<span className="sr-only"> characters{over ? ', longer than recommended' : ''}</span>
        </span>
        {/* Both actions keep their place; the likely next one is filled. */}
        <Button variant={hasText || providers.length === 0 ? 'secondary' : 'primary'} size="md" keys="mod+g" onClick={onGenerate} busy={isGenerating} disabled={!canGenerate || isGenerating || isBatchRunning}>
          {!isGenerating && <Sparkles size={16} aria-hidden="true" />}
          {isGenerating ? 'Writing…' : hasText ? 'Rewrite' : 'Generate'}
        </Button>
        <Button variant={hasText ? 'primary' : 'secondary'} size="md" keys="mod+enter" onClick={onSave} disabled={!hasText || isGenerating}>
          Save & next <ArrowRight size={16} aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
};
