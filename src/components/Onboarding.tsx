import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { ArrowLeft, ArrowRight, Check, Clock, FileCode2, FolderOpen, Globe, KeyRound, Laptop, Lock, MousePointer2, RotateCcw } from 'lucide-react';
import { AIProviderId, PROVIDER_ORDER } from '../lib/ai';
import { PROVIDERS } from '../lib/providers';
import { FileNode, RecentProject } from '../lib/fileSystem';
import { PageAudit } from '../lib/useProjectScan';
import { Button } from '../ui/controls';
import { ProviderIcon } from './Composer';
import { KeyState, ProviderKey } from './ProviderKey';
import { Thumb } from './Thumb';
import { cn } from '../lib/utils';

const EASE = [0.2, 0, 0, 1] as const;

/** The picture used throughout onboarding, drawn from the app icon. */
const Lake: React.FC<{ className?: string }> = ({ className }) => (
  <svg viewBox="0 0 320 200" aria-hidden="true" preserveAspectRatio="xMidYMid slice" className={className}>
    <rect width="320" height="200" fill="#8cc9f5" />
    <circle cx="232" cy="56" r="24" fill="#ffc928" />
    <path d="M0 132 84 40l44 52 28-24 92 72H0Z" fill="#3f8f6b" />
    <path d="M84 40l44 52-12 48H52Z" fill="#8dc63f" />
    <path d="M156 68l92 72H128Z" fill="#63a94a" />
    <path d="M0 136h320v64H0Z" fill="#3d9bdc" />
    <path d="M40 156h72M152 168h96M80 182h48" stroke="#fff" strokeOpacity="0.6" strokeWidth="3" strokeLinecap="round" />
    <path d="M0 200v-32c24-20 56-16 72 4s24 20 32 28ZM320 200v-40c-28-20-60-12-76 8s-20 20-32 32Z" fill="#1f5b45" />
  </svg>
);

// ---- Step 1: what it does ---------------------------------------------------

const ALT = 'A green mountain beside a calm blue lake';

/** Image is read → description appears → description lands in the code. Plays twice, then rests. */
const Demo: React.FC = () => {
  const calm = useReducedMotion();
  const [phase, setPhase] = useState(calm ? 3 : 0);
  const [round, setRound] = useState(0);
  const playing = !calm && round < 2;
  useEffect(() => {
    if (!playing) return;
    const wait = [500, 1500, 2300, 2400][phase];
    const t = setTimeout(() => {
      if (phase < 3) setPhase(phase + 1);
      else if (round < 1) { setPhase(0); setRound(round + 1); }
      else setRound(2);
    }, wait);
    return () => clearTimeout(t);
  }, [phase, round, playing]);
  const words = ALT.split(' ');

  return (
    <div className="relative w-full max-w-md">
      <div className="rounded-2xl bg-surface p-4 shadow-dialog" role="img" aria-label={`Example: a photo is read, described as “${ALT}”, and the description is added to the page's code.`}>
        <div className={cn('relative overflow-hidden rounded-xl', phase === 1 && 'scan')}>
          <Lake className="block aspect-[8/5] w-full" />
        </div>
        <p className="mt-4 min-h-12 text-base">
          {words.map((w, i) => (
            <motion.span key={`${round}-${i}`} initial={false} animate={phase >= 2 ? { opacity: 1, y: 0 } : { opacity: 0, y: 6 }} transition={{ duration: 0.24, delay: phase === 2 ? i * 0.12 : 0, ease: EASE }} className="inline-block whitespace-pre">
              {w}{' '}
            </motion.span>
          ))}
        </p>
      </div>
      <motion.div initial={false} animate={phase >= 3 ? { opacity: 1, y: 0, scale: 1 } : { opacity: 0.35, y: 12, scale: 0.98 }} transition={{ type: 'spring', stiffness: 260, damping: 24 }} aria-hidden="true" className="relative -mt-2 ml-8 rounded-xl bg-raised px-4 py-3 font-mono text-xs leading-5 shadow-pop">
        <span className="text-[var(--code-tag)]">&lt;img</span> <span className="text-[var(--code-attr)]">src</span>=<span className="text-[var(--code-string)]">"lake.jpg"</span>
        <motion.span initial={false} animate={{ opacity: phase >= 3 ? 1 : 0 }} transition={{ delay: phase >= 3 ? 0.2 : 0 }}>
          {' '}<span className="text-[var(--code-attr)]">alt</span>=<span className="rounded bg-ok-soft text-[var(--code-string)]">"{ALT}"</span>
        </motion.span>
        <span className="text-[var(--code-tag)]">&gt;</span>
      </motion.div>
      {!calm && !playing && (
        <Button variant="ghost" className="absolute -bottom-12 left-0" onClick={() => { setPhase(0); setRound(0); }}><RotateCcw size={16} aria-hidden="true" /> Replay</Button>
      )}
    </div>
  );
};

// ---- Step 2: where things go -------------------------------------------------

const Flow: React.FC<{ provider: AIProviderId; connected: boolean }> = ({ provider, connected }) => {
  const info = PROVIDERS[provider];
  return (
    <div className="w-full max-w-md" role="img" aria-label={`Your pages, files and key stay on your computer. Each image and the text around it go to ${info.name} to be described.`}>
      <div className="flex items-stretch gap-0">
        <div className="flex-1 rounded-2xl bg-surface p-4 shadow-pop">
          <p className="flex items-center gap-2 text-sm font-medium"><Laptop size={16} aria-hidden="true" /> Stays here</p>
          <ul className="mt-4 flex flex-col gap-2 text-sm">
            {[[FileCode2, 'Pages'], [FolderOpen, 'Files'], [KeyRound, 'Your key']].map(([Icon, label]: any) => (
              <li key={label} className="flex h-10 items-center gap-2 rounded-lg bg-sunken px-3"><Icon size={16} aria-hidden="true" /> {label}<Lock size={12} aria-hidden="true" className="ml-auto text-ok" /></li>
            ))}
          </ul>
        </div>
        <div className="relative w-24 self-center">
          <div className="mx-1 border-t-2 border-dashed border-control" />
          <motion.div
            key={`${provider}-${connected}`}
            initial={{ left: '0%', opacity: 0 }}
            animate={{ left: ['0%', '58%', '58%', '0%'], opacity: [0, 1, 1, 0] }}
            transition={{ duration: 2, times: [0, 0.35, 0.75, 1], repeat: 1, ease: 'easeInOut' }}
            className="absolute -top-4"
          >
            <Lake className="h-8 w-10 rounded shadow-pop" />
          </motion.div>
        </div>
        <motion.div animate={{ scale: connected ? [1, 1.06, 1] : 1 }} transition={{ duration: 0.4 }} className={cn('flex w-32 flex-col items-center justify-center gap-2 rounded-2xl bg-surface p-4 text-center shadow-pop transition-shadow duration-300', connected && 'shadow-[0_0_0_2px_var(--ok)]')}>
          <ProviderIcon id={provider} size={40} />
          <span className="text-sm font-medium">{info.name}</span>
          <span className="text-xs text-muted">sees the image and nearby text</span>
        </motion.div>
      </div>
      {/* What to look for on the provider's site. */}
      <AnimatePresence initial={false}>
        {!connected && (
          <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 8 }} transition={{ duration: 0.2, ease: EASE }} className="mt-8 overflow-hidden rounded-2xl bg-surface shadow-pop">
            <div className="flex h-10 items-center gap-2 border-b border-line px-4">
              <span className="flex gap-1">{[0, 1, 2].map((i) => <span key={i} className="size-2 rounded-full bg-line" />)}</span>
              <span className="ml-2 flex h-6 flex-1 items-center gap-2 rounded bg-sunken px-2 text-xs"><Lock size={12} aria-hidden="true" /> {info.apiHost}</span>
            </div>
            <div className="flex items-center gap-3 p-4">
              <span className="flex flex-1 flex-col gap-2"><span className="h-2 w-24 rounded-full bg-sunken" /><span className="h-2 w-36 rounded-full bg-sunken" /></span>
              <span className="relative flex h-8 items-center gap-2 rounded-lg bg-accent px-3 text-sm font-medium text-on-accent">
                <KeyRound size={16} aria-hidden="true" /> Create key
                <motion.span className="absolute -bottom-3 -right-2 text-ink" initial={{ x: 16, y: 16 }} animate={{ x: 0, y: 0 }} transition={{ duration: 0.6, delay: 0.4, ease: EASE }}><MousePointer2 size={20} className="fill-surface" aria-hidden="true" /></motion.span>
              </span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

// ---- Step 3: open a project --------------------------------------------------

interface OpenStepProps {
  recents: RecentProject[];
  isDropping: boolean;
  onOpen: () => void;
  onOpenRecent: (r: RecentProject) => void;
  /** Missing where websites can't be opened, such as in a plain browser. */
  onWebsite?: () => void;
}
const OpenStep: React.FC<OpenStepProps> = ({ recents, isDropping, onOpen, onOpenRecent, onWebsite }) => (
  <div className="flex w-full flex-col gap-6">
    <button type="button" onClick={onOpen} className={cn('group flex h-56 w-full flex-col items-center justify-center gap-4 rounded-2xl border-2 border-dashed transition-[background-color,border-color,scale] duration-200 ease-out', isDropping ? 'scale-[1.02] border-accent-ink bg-accent-soft' : 'border-control bg-surface hover:border-accent-ink')}>
      <span className="relative h-16 w-24" aria-hidden="true">
        {[-14, 0, 14].map((r, i) => (
          <span key={r} className="absolute inset-x-4 top-1 origin-bottom transition-transform duration-300 ease-out group-hover:-translate-y-2" style={{ rotate: `${r}deg`, transitionDelay: `${i * 30}ms` }}>
            <Lake className="h-10 w-16 rounded shadow-[0_0_0_2px_var(--surface)]" />
          </span>
        ))}
        <FolderOpen size={64} className="absolute -bottom-3 left-4 fill-raised text-ink" style={{ strokeWidth: 0.9 }} />
      </span>
      <span className="text-base font-medium">{isDropping ? 'Drop to open' : 'Drop your website folder, or click to choose'}</span>
    </button>
    {onWebsite && <Button size="lg" onClick={onWebsite}><Globe size={20} aria-hidden="true" /> Check a live website</Button>}
    {recents.length > 0 && (
      <div>
        <h2 className="mb-2 text-sm font-medium">Recent</h2>
        <ul className="flex flex-col gap-1">
          {recents.map((r) => (
            <li key={r.id}><button type="button" onClick={() => onOpenRecent(r)} className="flex h-10 w-full items-center gap-3 rounded-lg px-3 text-left text-sm transition-colors duration-150 hover:bg-hover"><Clock size={16} className="text-muted" aria-hidden="true" /> {r.name}</button></li>
          ))}
        </ul>
      </div>
    )}
  </div>
);

/** Pictures found in the folder, dropping into place as the scan runs. */
const Found: React.FC<{ root: any; projectId: string; pages: FileNode[]; audits: Record<string, PageAudit> }> = ({ root, projectId, pages, audits }) => {
  const found = pages.flatMap((p) => (audits[p.path]?.issues ?? []).filter((i) => i.src && !/^(https?:)?\/\//.test(i.src)).map((i) => ({ src: i.src!, page: p.path })));
  const unique = [...new Map(found.map((f) => [f.src.split('/').pop(), f])).values()].slice(0, 12);
  if (!unique.length) return <Lake className="aspect-[8/5] w-full max-w-md rounded-2xl shadow-dialog" />;
  return (
    <div aria-hidden="true" className="grid w-full max-w-md grid-cols-4 gap-3">
      {unique.map((f, i) => (
        <motion.div key={f.page + f.src} initial={{ opacity: 0, y: -24, rotate: (i % 3) * 6 - 6 }} animate={{ opacity: 1, y: 0, rotate: 0 }} transition={{ type: 'spring', stiffness: 260, damping: 20, delay: i * 0.05 }}>
          <Thumb root={root} projectId={projectId} pagePath={f.page} src={f.src} className="aspect-square w-full rounded-xl shadow-pop" />
        </motion.div>
      ))}
    </div>
  );
};

// ---- Frame -------------------------------------------------------------------

interface OnboardingProps extends OpenStepProps {
  /** Returning users only see the "open a project" screen. */
  startOnly: boolean;
  provider: AIProviderId;
  onProvider: (p: AIProviderId) => void;
  apiKeys: Record<string, string>;
  onKey: (p: AIProviderId, v: string) => void;
  project: { handle: any; id: string; pages: FileNode[]; audits: Record<string, PageAudit>; isScanning: boolean } | null;
  onFinish: () => void;
}

const STEPS = ['See how it works', 'Connect your AI', 'Open your website'];

export const Onboarding: React.FC<OnboardingProps> = ({ startOnly, provider, onProvider, apiKeys, onKey, project, onFinish, ...open }) => {
  const [step, setStep] = useState(startOnly ? 2 : 0);
  const [dir, setDir] = useState(1);
  const [checked, setChecked] = useState<Partial<Record<AIProviderId, boolean>>>({});
  const headingRef = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);
  useEffect(() => {
    if (moved.current) headingRef.current?.focus();
  }, [step]);
  // Dropping a folder at any point goes straight to the last step.
  useEffect(() => { if (project) setStep(2); }, [project]);
  const go = (to: number) => {
    moved.current = true;
    setDir(to > step ? 1 : -1);
    setStep(to);
  };
  const hasKey = PROVIDER_ORDER.some((p) => apiKeys[p]?.trim());
  const images = project ? project.pages.reduce((n, p) => n + (project.audits[p.path]?.total ?? 0), 0) : 0;
  const missing = project ? project.pages.reduce((n, p) => n + (project.audits[p.path]?.issues.filter((i) => i.kind === 'missing').length ?? 0), 0) : 0;

  return (
    <main className="relative flex h-full flex-col bg-surface lg:flex-row">
      <div aria-hidden="true" className="drag absolute inset-x-0 top-0 h-12" />
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-8 pb-8 pt-16 lg:max-w-[560px] lg:px-16">
        {!startOnly && (
          <ol aria-label="Setup steps" className="flex gap-2">
            {STEPS.map((s, i) => (
              <li key={s} aria-current={i === step ? 'step' : undefined} className="flex-1">
                <span className="sr-only">{s}{i < step ? ', done' : ''}</span>
                <span aria-hidden="true" className="block h-1 overflow-hidden rounded-full bg-sunken"><span className="block h-full origin-left bg-accent transition-transform duration-500 ease-out" style={{ transform: `scaleX(${i <= step ? 1 : 0})` }} /></span>
              </li>
            ))}
          </ol>
        )}
        <AnimatePresence mode="wait" initial={false} custom={dir}>
          <motion.div key={project ? 'ready' : step} initial={{ opacity: 0, x: dir * 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: dir * -24 }} transition={{ duration: 0.2, ease: EASE }} className="my-auto flex w-full flex-col items-start gap-8 py-8">
            {project ? (
              <>
                <div>
                  <h1 ref={headingRef} tabIndex={-1} className="text-xl font-semibold tracking-tight outline-none">{project.isScanning ? 'Looking for images…' : `Found ${images} image${images === 1 ? '' : 's'}`}</h1>
                  <p role="status" className="mt-2 text-base text-muted">{project.isScanning ? project.handle.name : missing ? `${missing} need${missing === 1 ? 's' : ''} alt text.` : 'All of them already have alt text.'}</p>
                </div>
                <Button autoFocus variant="primary" size="lg" onClick={onFinish}>Start <ArrowRight size={20} aria-hidden="true" /></Button>
              </>
            ) : step === 0 ? (
              <>
                <img src="./logo.png" alt="" className="-m-3 size-24 rounded-2xl object-cover" style={{ clipPath: 'inset(18% 20% 21% 20% round 14px)', margin: '-16px -20px' }} />
                <div>
                  <h1 ref={headingRef} tabIndex={-1} className="text-xl font-semibold tracking-tight outline-none">Alt text for every image on your site</h1>
                  <p className="mt-2 text-base text-muted">AI writes it. You approve it. It goes straight into your pages.</p>
                </div>
                <Button variant="primary" size="lg" onClick={() => go(1)}>Get started <ArrowRight size={20} aria-hidden="true" /></Button>
              </>
            ) : step === 1 ? (
              <>
                <h1 ref={headingRef} tabIndex={-1} className="text-xl font-semibold tracking-tight outline-none">Connect your AI</h1>
                <div role="group" aria-label="Choose a provider" className="grid w-full grid-cols-3 gap-3">
                  {PROVIDER_ORDER.map((id) => {
                    const on = provider === id;
                    return (
                      <button key={id} type="button" aria-pressed={on} data-selected-mark={on || undefined} onClick={() => onProvider(id)} className={cn('relative flex h-32 flex-col items-center justify-center gap-3 rounded-2xl text-sm font-medium transition-[box-shadow,background-color,scale] duration-200 ease-out active:scale-[0.98]', on ? 'bg-accent-soft shadow-[inset_0_0_0_2px_var(--accent-ink)]' : 'shadow-[inset_0_0_0_1px_var(--line-control)] hover:bg-hover')}>
                        <ProviderIcon id={id} size={32} />
                        {PROVIDERS[id].name}
                        {checked[id] && <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 500, damping: 20 }} className="absolute right-2 top-2 flex size-6 items-center justify-center rounded-full bg-ok-soft text-ok"><Check size={16} aria-hidden="true" /><span className="sr-only">Connected</span></motion.span>}
                      </button>
                    );
                  })}
                </div>
                <div className="w-full"><ProviderKey key={provider} provider={provider} value={apiKeys[provider] ?? ''} onChange={(v) => onKey(provider, v)} onState={(s: KeyState) => setChecked((c) => ({ ...c, [provider]: s.state === 'ok' }))} /></div>
                <div className="flex w-full items-center gap-2">
                  <Button size="lg" variant="ghost" className="px-4" onClick={() => go(0)}><ArrowLeft size={20} aria-hidden="true" /> Back</Button>
                  {!hasKey && <Button size="lg" variant="ghost" className="ml-auto px-4 text-muted" onClick={() => go(2)}>Skip for now</Button>}
                  <Button size="lg" variant="primary" className={cn(hasKey && 'ml-auto')} disabled={!hasKey} onClick={() => go(2)}>Continue <ArrowRight size={20} aria-hidden="true" /></Button>
                </div>
              </>
            ) : (
              <>
                <h1 ref={headingRef} tabIndex={-1} className="text-xl font-semibold tracking-tight outline-none">Open your website</h1>
                <OpenStep {...open} />
                {!startOnly && <Button size="lg" variant="ghost" className="px-4" onClick={() => go(1)}><ArrowLeft size={20} aria-hidden="true" /> Back</Button>}
              </>
            )}
          </motion.div>
        </AnimatePresence>
      </div>
      <div className="hidden flex-1 items-center justify-center overflow-hidden bg-accent-soft p-12 lg:flex">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={project ? 'found' : step} initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.98 }} transition={{ duration: 0.24, ease: EASE }} className="flex w-full justify-center">
            {project ? <Found root={project.handle} projectId={project.id} pages={project.pages} audits={project.audits} /> : step === 1 ? <Flow provider={provider} connected={!!checked[provider]} /> : <Demo />}
          </motion.div>
        </AnimatePresence>
      </div>
    </main>
  );
};
