import React, { useEffect, useRef, useState } from 'react';
import { Check, CircleAlert, ChevronDown, Globe, Loader2, Plug, Plus, Square, Terminal, Trash2, X } from 'lucide-react';
import { AIProviderId, AltTextPrefs, prepareImage, QuotaError } from '../lib/ai';
import { AgentCall, AgentResult, runAgent } from '../lib/agent';
import { createSeenText, flattenArgs, kindOfCall } from '../lib/approval';
import { NewService, Service, ServiceTool, siteImageFile } from '../lib/connections';
import { PROVIDERS } from '../lib/providers';
import { Button, Field, IconButton, inputClass } from '../ui/controls';
import { Sheet, useFeedback } from '../ui/overlays';
import { cn } from '../lib/utils';

const DEFAULT_TASK = 'Find images without alt text and write it for them.';

// ---- Adding a service ----------------------------------------------------------

type Preset = 'webflow' | 'wordpress' | 'online' | 'local';
const PRESETS: { id: Preset; label: string; hint: string; icon: typeof Globe }[] = [
  { id: 'webflow', label: 'Webflow', hint: 'Sign in with your browser', icon: Globe },
  { id: 'wordpress', label: 'WordPress', hint: 'Needs the MCP Adapter plugin', icon: Globe },
  { id: 'online', label: 'Other online service', hint: 'Any MCP server address', icon: Plug },
  { id: 'local', label: 'Program on this computer', hint: 'Any MCP server command', icon: Terminal },
];

const AddService: React.FC<{ open: boolean; onClose: () => void; onAdded: (id: string) => void }> = ({ open, onClose, onAdded }) => {
  const [preset, setPreset] = useState<Preset>('webflow');
  const [form, setForm] = useState({ name: '', url: '', username: '', token: '', command: '', env: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    setPreset('webflow');
    setForm({ name: '', url: '', username: '', token: '', command: '', env: '' });
    setError('');
  }, [open]);
  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => { setForm((f) => ({ ...f, [key]: e.target.value })); setError(''); };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    let service: NewService;
    if (preset === 'webflow') service = { name: 'Webflow', url: 'https://mcp.webflow.com/mcp' };
    else if (preset === 'wordpress') {
      const site = form.url.trim().replace(/\/+$/, '');
      if (!site || !form.username.trim() || !form.token.trim()) return setError('Fill in all three fields.');
      const full = /^https?:\/\//i.test(site) ? site : `https://${site}`;
      service = { name: `WordPress (${full.replace(/^https?:\/\//i, '')})`, url: `${full}/wp-json/mcp/mcp-adapter-default-server`, username: form.username, token: form.token };
    } else if (preset === 'online') service = { name: form.name, url: form.url, token: form.token };
    else service = { name: form.name, command: form.command, env: form.env };
    setBusy(true);
    try {
      const id = await window.connections!.addService(service);
      if (id) {
        onAdded(id);
        onClose();
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const input = (key: keyof typeof form, label: string, extra: React.InputHTMLAttributes<HTMLInputElement> = {}, hint?: string) => (
    <Field label={label} htmlFor={`service-${key}`} hint={hint}>
      <input id={`service-${key}`} value={form[key]} onChange={set(key)} autoComplete="off" spellCheck={false} className={cn(inputClass, 'h-10')} {...extra} />
    </Field>
  );
  return (
    <Sheet open={open} onClose={onClose} title="Connect a service" className="max-w-xl">
      <form onSubmit={submit} className="flex min-h-0 flex-col gap-6 overflow-y-auto p-6">
        <div role="group" aria-label="Kind of service" className="grid gap-2 sm:grid-cols-2">
          {PRESETS.map((p) => (
            <button key={p.id} type="button" aria-pressed={preset === p.id} data-selected-mark={preset === p.id || undefined} onClick={() => { setPreset(p.id); setError(''); }} className={cn('flex items-center gap-3 rounded-xl p-3 text-left transition-[box-shadow,background-color] duration-200', preset === p.id ? 'bg-accent-soft shadow-[inset_0_0_0_2px_var(--accent-ink)]' : 'shadow-[inset_0_0_0_1px_var(--line-control)] hover:bg-hover')}>
              <p.icon size={20} aria-hidden="true" />
              <span><span className="block text-sm font-medium">{p.label}</span><span className="block text-xs text-muted">{p.hint}</span></span>
            </button>
          ))}
        </div>
        {preset === 'webflow' && <p className="text-sm text-muted">Your browser will open so you can choose which Webflow sites to share.</p>}
        {preset === 'wordpress' && (
          <>
            {input('url', 'Website address', { placeholder: 'https://example.com', inputMode: 'url' })}
            {input('username', 'WordPress username')}
            {input('token', 'Application password', { type: 'password' }, 'Create one in WordPress under Users > Profile > Application Passwords. This is not your login password.')}
          </>
        )}
        {preset === 'online' && (
          <>
            {input('name', 'Name', { maxLength: 60 })}
            {input('url', 'Server address', { placeholder: 'https://example.com/mcp', inputMode: 'url' })}
            {input('token', 'Access token (optional)', { type: 'password' }, 'Leave empty to sign in with your browser if the service asks for it.')}
          </>
        )}
        {preset === 'local' && (
          <>
            {input('name', 'Name', { maxLength: 60 })}
            {input('command', 'Command', { placeholder: 'npx -y some-mcp-server', className: cn(inputClass, 'h-10 font-mono') })}
            <Field label="Settings (optional)" htmlFor="service-env" hint="One NAME=value per line. Stored encrypted.">
              <textarea id="service-env" rows={3} value={form.env} onChange={set('env')} spellCheck={false} className={cn(inputClass, 'resize-none py-2 font-mono')} />
            </Field>
          </>
        )}
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button size="md" onClick={onClose}>Cancel</Button>
          <Button size="md" type="submit" variant="primary" busy={busy} disabled={busy}>Connect</Button>
        </div>
      </form>
    </Sheet>
  );
};

// ---- Working with a service ------------------------------------------------------

type Step =
  | { id: string; kind: 'text'; text: string }
  | { id: string; kind: 'error'; text: string }
  | { id: string; kind: 'call'; title: string; args: unknown; state: 'waiting' | 'running' | 'done' | 'failed' | 'skipped'; changes: boolean; result?: string };

const VIEW_IMAGE = {
  name: 'view_image',
  description: 'Look at an image on the web. Only works with image addresses returned by the other tools.',
  inputSchema: { type: 'object', properties: { url: { type: 'string', description: 'The image address, exactly as another tool returned it.' } }, required: ['url'] },
};

const CallStep: React.FC<{ step: Extract<Step, { kind: 'call' }>; onDecide: (d: 'allow' | 'all' | 'skip') => void }> = ({ step, onDecide }) => {
  const [open, setOpen] = useState(false);
  const waiting = step.state === 'waiting';
  const args = flattenArgs(step.args);
  const label = { waiting: 'Needs your approval', running: 'Working', done: step.changes ? 'Changed' : 'Done', failed: 'Failed', skipped: 'Skipped' }[step.state];
  return (
    <li className={cn('rounded-xl', waiting ? 'bg-accent-soft p-4' : 'border border-line')}>
      <button type="button" disabled={waiting} aria-expanded={waiting || open} onClick={() => setOpen(!open)} className={cn('flex w-full items-center gap-3 rounded-xl text-left text-sm', !waiting && 'px-4 py-2 transition-colors duration-150 hover:bg-hover')}>
        {step.state === 'running' ? <Loader2 size={16} className="animate-spin text-muted" aria-hidden="true" /> : step.state === 'failed' ? <CircleAlert size={16} className="text-danger" aria-hidden="true" /> : step.state === 'done' ? <Check size={16} className="text-ok" aria-hidden="true" /> : <Plug size={16} className="text-muted" aria-hidden="true" />}
        <span className="min-w-0 truncate font-medium">{step.title}</span>
        <span className="ml-auto text-xs text-muted">{label}</span>
        {!waiting && <ChevronDown size={16} aria-hidden="true" className={cn('text-muted transition-transform duration-200', open && 'rotate-180')} />}
      </button>
      {(waiting || open) && (
        <div className={cn(waiting ? 'mt-3' : 'px-4 pb-4 pt-2')}>
          <dl className="max-h-64 overflow-y-auto text-sm" tabIndex={0} aria-label="Details">
            {args.map((a) => (
              <div key={a.path} className="grid gap-x-4 py-1 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
                <dt className="break-words font-mono text-xs leading-5 text-muted">{a.path}</dt>
                <dd className="whitespace-pre-wrap break-words">{a.value}</dd>
              </div>
            ))}
            {!args.length && <p className="text-muted">No details.</p>}
          </dl>
          {step.result && <pre tabIndex={0} aria-label="Answer" className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-sunken p-3 font-mono text-xs">{step.result}</pre>}
        </div>
      )}
      {waiting && (
        <div className="mt-4 flex flex-wrap gap-2">
          <Button variant="primary" onClick={() => onDecide('allow')}>Allow</Button>
          <Button onClick={() => onDecide('all')}>Allow all like this</Button>
          <Button variant="ghost" onClick={() => onDecide('skip')}>Skip</Button>
        </div>
      )}
    </li>
  );
};

interface ServicesViewProps {
  /** Stays mounted while hidden, so a running task carries on. */
  visible: boolean;
  provider: AIProviderId | null;
  apiKeys: Record<string, string>;
  models: Partial<Record<AIProviderId, string>>;
  prefs: AltTextPrefs;
  onConnectAi: () => void;
  onShow: () => void;
  onClose: () => void;
}

const DEFAULT_ERROR = 'Something went wrong.';

export const ServicesView: React.FC<ServicesViewProps> = ({ visible, provider, apiKeys, models, prefs, onConnectAi, onShow, onClose }) => {
  const { toast, ask } = useFeedback();
  const [services, setServices] = useState<Service[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [tools, setTools] = useState<Record<string, ServiceTool[]>>({});
  const [connecting, setConnecting] = useState<string | null>(null);
  const [problem, setProblem] = useState<{ id: string; text: string } | null>(null);
  const [adding, setAdding] = useState(false);
  const [task, setTask] = useState(DEFAULT_TASK);
  const [steps, setSteps] = useState<Step[]>([]);
  const [stepsOf, setStepsOf] = useState<string | null>(null);
  const [running, setRunning] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  const decide = useRef<((d: 'allow' | 'all' | 'skip') => void) | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const visibleRef = useRef(visible);
  visibleRef.current = visible;

  const bridge = window.connections!;
  const reload = async () => {
    const list = await bridge.listServices().catch(() => []);
    setServices(list);
    setSelected((s) => (list.some((x) => x.id === s) ? s : list[0]?.id ?? null));
  };
  useEffect(() => {
    if (!visible) return;
    reload();
    headingRef.current?.focus();
  }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { endRef.current?.scrollIntoView({ block: 'nearest' }); }, [steps]);
  useEffect(() => () => abort.current?.abort(), []);

  const service = services.find((s) => s.id === selected);
  const ready = service && tools[service.id];

  const connect = async (id: string) => {
    setSelected(id);
    setProblem(null);
    setConnecting(id);
    try {
      const found = await bridge.connectService(id);
      setTools((t) => ({ ...t, [id]: found }));
      return found;
    } catch (e: any) {
      if (e.message !== 'Stopped.') setProblem({ id, text: e.message || DEFAULT_ERROR });
      return null;
    } finally {
      setConnecting(null);
      reload();
    }
  };
  const remove = async (s: Service) => {
    if ((await ask({ title: `Remove ${s.name}?`, body: 'Its sign-in is deleted from this computer. Nothing changes on the service itself.', choices: [{ id: 'remove', label: 'Remove', danger: true }] })) !== 'remove') return;
    if (running === s.id) abort.current?.abort();
    await bridge.removeService(s.id).catch((e) => toast(e.message, 'error'));
    setTools(({ [s.id]: _gone, ...rest }) => rest);
    reload();
  };

  const start = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!service || running) return;
    if (!provider) return onConnectAi();
    if (!task.trim()) return;
    const control = new AbortController();
    abort.current = control;
    setRunning(service.id);
    setSteps([]);
    setStepsOf(service.id);
    const add = (s: Step) => setSteps((all) => [...all, s]);
    const change = (id: string, next: Partial<Extract<Step, { kind: 'call' }>>) => setSteps((all) => all.map((s) => (s.id === id ? ({ ...s, ...next } as Step) : s)));
    try {
      const available = await connect(service.id);
      if (!available) return;
      const seen = createSeenText();
      seen.add(task);
      const allowed = new Set<string>();
      const own = available.filter((t) => t.name !== VIEW_IMAGE.name);

      const execute = async (call: AgentCall): Promise<AgentResult> => {
        const id = crypto.randomUUID();
        if (call.name === VIEW_IMAGE.name) {
          const url = String(call.args.url ?? '');
          add({ id, kind: 'call', title: 'Look at an image', args: call.args, state: 'running', changes: false });
          try {
            if (!seen.has(url)) throw new Error('Only image addresses returned by the other tools can be opened.');
            const image = await prepareImage(await siteImageFile(url, false));
            change(id, { state: 'done' });
            return { text: 'Here is the image.', images: [image] };
          } catch (err: any) {
            change(id, { state: 'failed', result: err.message });
            throw err;
          }
        }
        const tool = own.find((t) => t.name === call.name)!;
        const kind = kindOfCall(call.name, call.args);
        const needsYes = !tool.readOnly && !allowed.has(kind);
        add({ id, kind: 'call', title: tool.title, args: call.args, state: needsYes ? 'waiting' : 'running', changes: !tool.readOnly });
        if (needsYes) {
          if (!visibleRef.current) toast(`${service.name} needs your approval.`, 'info', { label: 'Review', run: onShow });
          const answer = await new Promise<'allow' | 'all' | 'skip'>((resolve) => {
            decide.current = resolve;
            control.signal.addEventListener('abort', () => resolve('skip'), { once: true });
          });
          decide.current = null;
          if (answer === 'skip') {
            change(id, { state: 'skipped' });
            return { isError: true, text: 'The user declined this change.' };
          }
          if (answer === 'all') allowed.add(kind);
          change(id, { state: 'running' });
        }
        const cancel = () => bridge.cancelCall(id);
        control.signal.addEventListener('abort', cancel, { once: true });
        try {
          const r = await bridge.callService(id, service.id, call.name, call.args);
          const parts: any[] = r.content ?? [];
          let text = parts.flatMap((p) => (p.type === 'text' ? [p.text] : p.type === 'resource' && p.resource?.text ? [p.resource.text] : p.type === 'resource_link' ? [p.uri] : [])).join('\n');
          if (!text && r.structuredContent) text = JSON.stringify(r.structuredContent);
          const images = (await Promise.all(parts.filter((p) => p.type === 'image').slice(0, 10).map(async (p) => {
            try {
              const bytes = Uint8Array.from(atob(p.data), (c) => c.charCodeAt(0));
              return await prepareImage(new File([bytes], 'image', { type: p.mimeType }));
            } catch {
              return null;
            }
          }))).filter((i) => i !== null);
          seen.add(text);
          change(id, { state: r.isError ? 'failed' : 'done', result: text.slice(0, 20_000) });
          return { text, images, isError: r.isError === true };
        } catch (err: any) {
          change(id, { state: 'failed', result: err.message });
          throw err;
        } finally {
          control.signal.removeEventListener('abort', cancel);
        }
      };

      await runAgent({
        provider, apiKey: apiKeys[provider], model: models[provider], task: task.trim(), service: service.name, prefs, execute, signal: control.signal,
        tools: [...own.map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema })), VIEW_IMAGE],
        onText: (text) => add({ id: crypto.randomUUID(), kind: 'text', text }),
      });
      if (!visibleRef.current) toast(`${service.name}: finished.`, 'success', { label: 'Show', run: onShow });
    } catch (err: any) {
      add({ id: crypto.randomUUID(), kind: 'error', text: control.signal.aborted ? 'Stopped. Changes already made were kept.' : err instanceof QuotaError ? `${PROVIDERS[provider].name} has run out of quota or is rate limited. Changes already made were kept.` : err?.message || DEFAULT_ERROR });
    } finally {
      setRunning(null);
      abort.current = null;
    }
  };

  return (
    <section aria-labelledby="services-title" className="flex h-full flex-col bg-surface">
      <header className="flex h-16 shrink-0 items-center gap-4 border-b border-line px-6">
        <h1 ref={headingRef} tabIndex={-1} id="services-title" className="whitespace-nowrap text-lg font-semibold outline-none">Connected services</h1>
        <div className="ml-auto flex items-center gap-2">
          {services.length > 0 && <Button onClick={() => setAdding(true)}><Plus size={16} aria-hidden="true" /> Connect a service</Button>}
          <IconButton label="Close connected services" onClick={onClose}><X size={20} aria-hidden="true" /></IconButton>
        </div>
      </header>
      {!services.length ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 p-8 text-center">
          <Plug size={40} className="text-muted" aria-hidden="true" />
          <p className="text-base font-medium">Write alt text where your website lives</p>
          <p className="max-w-md text-sm text-muted">Connect Webflow, WordPress or any other MCP service. Your AI finds the images and writes the text, and you approve each change.</p>
          <Button className="mt-4" size="md" variant="primary" onClick={() => setAdding(true)}><Plus size={16} aria-hidden="true" /> Connect a service</Button>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          <ul aria-label="Services" className="flex shrink-0 flex-col gap-1 overflow-y-auto border-line p-3 max-md:max-h-40 max-md:border-b md:w-64 md:border-r">
            {services.map((s) => (
              <li key={s.id}>
                <button type="button" disabled={!!running && running !== s.id} aria-current={s.id === selected || undefined} data-selected-mark={s.id === selected || undefined} onClick={() => setSelected(s.id)} className={cn('flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left transition-colors duration-150 disabled:opacity-45', s.id === selected ? 'bg-pressed' : 'hover:bg-hover')}>
                  {s.kind === 'local' ? <Terminal size={16} aria-hidden="true" /> : <Globe size={16} aria-hidden="true" />}
                  <span className="min-w-0"><span className="block truncate text-sm font-medium">{s.name}</span><span className={cn('block text-xs', s.connected ? 'text-ok' : 'text-muted')}>{s.connected ? 'Connected' : 'Not connected'}</span></span>
                </button>
              </li>
            ))}
          </ul>
          {service && (
            <div className="min-h-0 flex-1 overflow-y-auto">
              <div className="mx-auto flex max-w-3xl flex-col gap-6 px-6 py-8">
                <div className="flex items-start gap-4">
                  <div className="min-w-0">
                    <h2 className="text-base font-semibold">{service.name}</h2>
                    <p className="truncate font-mono text-xs text-muted" title={service.detail}>{service.detail}</p>
                  </div>
                  <div className="ml-auto flex items-center gap-1">
                    {connecting === service.id
                      ? <Button onClick={() => { bridge.disconnectService(service.id); }}><Loader2 size={16} className="animate-spin" aria-hidden="true" /> Cancel</Button>
                      : !service.connected && <Button onClick={() => connect(service.id)}>Connect</Button>}
                    <IconButton label={`Remove ${service.name}`} onClick={() => remove(service)}><Trash2 size={16} aria-hidden="true" /></IconButton>
                  </div>
                </div>
                {connecting === service.id && service.kind === 'online' && <p role="status" className="text-sm text-muted">Connecting. If your browser opened, finish signing in there.</p>}
                {problem?.id === service.id && <p role="alert" className="whitespace-pre-wrap break-words rounded-xl bg-danger-soft p-4 text-sm text-danger">{problem.text}</p>}
                <form onSubmit={start} className="flex flex-col gap-3">
                  <label htmlFor="service-task" className="text-sm font-medium">What should your AI do?</label>
                  <textarea id="service-task" rows={3} value={task} onChange={(e) => setTask(e.target.value)} disabled={!!running} className={cn(inputClass, 'resize-none py-2')} />
                  <div className="flex flex-wrap items-center gap-3">
                    {running
                      ? <Button size="md" onClick={() => abort.current?.abort()}><Square size={16} aria-hidden="true" /> Stop</Button>
                      : <Button size="md" type="submit" variant="primary" disabled={!!connecting}>{provider ? 'Start' : 'Connect an AI provider'}</Button>}
                    <p className="min-w-0 flex-1 text-xs text-muted">
                      {provider && `Uses ${PROVIDERS[provider].name}, which sees what ${service.name} returns. `}You approve every change.{ready ? ` ${ready.length} tool${ready.length === 1 ? '' : 's'} available.` : ''}
                    </p>
                  </div>
                </form>
                <ol aria-label="Progress" aria-live="polite" className="flex flex-col gap-2">
                  {stepsOf === service.id && steps.map((s) => s.kind === 'call'
                    ? <CallStep key={s.id} step={s} onDecide={(d) => decide.current?.(d)} />
                    : <li key={s.id} className={cn('whitespace-pre-wrap break-words px-4 py-2 text-sm', s.kind === 'error' && 'rounded-xl bg-danger-soft text-danger')}>{s.text}</li>)}
                  {running === service.id && !steps.some((s) => s.kind === 'call' && s.state !== 'done' && s.state !== 'failed' && s.state !== 'skipped') && <li className="flex items-center gap-3 px-4 py-2 text-sm text-muted"><Loader2 size={16} className="animate-spin" aria-hidden="true" /> Thinking…</li>}
                </ol>
                <div ref={endRef} />
              </div>
            </div>
          )}
        </div>
      )}
      <AddService open={adding} onClose={() => setAdding(false)} onAdded={(id) => { reload().then(() => connect(id)); }} />
    </section>
  );
};
