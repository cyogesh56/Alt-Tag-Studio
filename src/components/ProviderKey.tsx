import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { CheckCircle2, ExternalLink, Eye, EyeOff, Loader2, TriangleAlert } from 'lucide-react';
import { AIProviderId, testApiKey } from '../lib/ai';
import { PROVIDERS } from '../lib/providers';
import { IconButton, inputClass } from '../ui/controls';
import { cn } from '../lib/utils';

export type KeyState = { state: 'idle' } | { state: 'checking' } | { state: 'ok'; models: string[] } | { state: 'error'; error: string };

/** Key field that saves as you type and checks the key once you stop. */
export const ProviderKey: React.FC<{ provider: AIProviderId; value: string; onChange: (v: string) => void; onState?: (s: KeyState) => void; autoFocus?: boolean }> = ({ provider, value, onChange, onState, autoFocus }) => {
  const [shown, setShown] = useState(false);
  const [state, setState] = useState<KeyState>({ state: 'idle' });
  const run = useRef(0);
  const touched = useRef(false);
  const info = PROVIDERS[provider];
  const id = `key-${provider}`;

  const update = (s: KeyState) => {
    setState(s);
    onState?.(s);
  };

  const check = async () => {
    const token = ++run.current;
    update({ state: 'checking' });
    const r = await testApiKey(provider, value.trim());
    if (token !== run.current) return;
    update('error' in r ? { state: 'error', error: r.error } : { state: 'ok', models: r.models });
  };

  useEffect(() => {
    if (!touched.current) return;
    run.current++; // drop any check still running for the old value
    update({ state: 'idle' });
    if (value.trim().length < 16) return;
    const t = setTimeout(check, 600);
    return () => clearTimeout(t);
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <label htmlFor={id} className="text-sm font-medium">{info.company} API key</label>
        <a href={info.apiLink} target="_blank" rel="noreferrer" className="inline-flex h-6 items-center gap-1 rounded text-sm text-accent-ink underline-offset-4 hover:underline">
          Get a key <ExternalLink size={12} aria-hidden="true" /><span className="sr-only"> from {info.apiHost}, opens in your browser</span>
        </a>
      </div>
      <div className="relative">
        <input
          id={id}
          type={shown ? 'text' : 'password'}
          autoFocus={autoFocus}
          autoComplete="off"
          spellCheck={false}
          value={value}
          placeholder={info.keyHint}
          aria-describedby={`${id}-state`}
          aria-invalid={state.state === 'error' || undefined}
          onChange={(e) => { touched.current = true; onChange(e.target.value); }}
          className={cn(inputClass, 'h-10 pr-12 font-mono', state.state === 'ok' && 'shadow-[inset_0_0_0_1px_var(--ok)]', state.state === 'error' && 'shadow-[inset_0_0_0_1px_var(--danger)]')}
        />
        <IconButton label={shown ? 'Hide key' : 'Show key'} onClick={() => setShown(!shown)} className="absolute right-1 top-1">
          {shown ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
        </IconButton>
      </div>
      <div id={`${id}-state`} role="status" className="min-h-5 text-sm">
        <AnimatePresence mode="wait" initial={false}>
          <motion.p key={state.state} initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.14 }} className="flex items-center gap-2">
            {state.state === 'checking' && <><Loader2 size={16} className="animate-spin" aria-hidden="true" /> Checking…</>}
            {state.state === 'ok' && <span className="flex items-center gap-2 text-ok"><CheckCircle2 size={16} aria-hidden="true" /> Connected and saved</span>}
            {state.state === 'error' && <span className="flex items-start gap-2 text-danger"><TriangleAlert size={16} className="mt-0.5" aria-hidden="true" /> {state.error}</span>}
            {state.state === 'idle' && value.trim() && <span className="flex items-center gap-2 text-muted">Saved <button type="button" onClick={check} className="h-6 rounded text-accent-ink underline-offset-4 hover:underline">Check key</button></span>}
          </motion.p>
        </AnimatePresence>
      </div>
    </div>
  );
};
