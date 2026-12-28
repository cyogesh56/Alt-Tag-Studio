import React, { useRef, useState } from 'react';
import { Tabs } from '@base-ui/react/tabs';
import { Autocomplete } from '@base-ui/react/autocomplete';
import { Keyboard, Monitor, Moon, PenLine, Plug, SlidersHorizontal, Sparkles, Sun } from 'lucide-react';
import { AIProviderId, AltTextPrefs, MODELS, PROVIDER_ORDER } from '../lib/ai';
import { PROVIDERS } from '../lib/providers';
import { hasConnections } from '../lib/connections';
import { ThemeMode } from '../lib/platform';
import { Button, Field, inputClass, Segmented, Select, Switch } from '../ui/controls';
import { Sheet, useFeedback } from '../ui/overlays';
import { ProviderIcon } from './Composer';
import { ConnectionSettings } from './ConnectionSettings';
import { KeyState, ProviderKey } from './ProviderKey';
import { ShortcutList } from './ShortcutSheet';
import { cn } from '../lib/utils';

export type SettingsTab = 'general' | 'providers' | 'style' | 'connections' | 'shortcuts';

const LANGUAGES = ['English', 'Spanish', 'French', 'German', 'Italian', 'Portuguese', 'Dutch', 'Hindi', 'Japanese', 'Korean', 'Chinese (Simplified)', 'Arabic'];
const TABS = [
  { id: 'general', label: 'General', icon: SlidersHorizontal },
  { id: 'providers', label: 'AI providers', icon: Sparkles },
  { id: 'style', label: 'Writing style', icon: PenLine },
  { id: 'connections', label: 'Connections', icon: Plug },
  { id: 'shortcuts', label: 'Shortcuts', icon: Keyboard },
] as const;

const Row: React.FC<{ id: string; title: string; hint?: string; children: React.ReactNode }> = ({ id, title, hint, children }) => (
  <div className="flex min-h-16 items-center justify-between gap-6 border-b border-line py-3 last:border-0">
    <div className="min-w-0">
      <p id={id} className="text-sm font-medium">{title}</p>
      {hint && <p id={`${id}-hint`} className="text-xs text-muted">{hint}</p>}
    </div>
    {children}
  </div>
);

export interface SettingsProps {
  open: boolean;
  tab: SettingsTab;
  onTab: (t: SettingsTab) => void;
  onClose: () => void;
  theme: ThemeMode;
  setTheme: (t: ThemeMode) => void;
  hasSystemAccent: boolean;
  systemAccent: boolean;
  setSystemAccent: (v: boolean) => void;
  autoSave: boolean;
  setAutoSave: (v: boolean) => void;
  autoSwitch: boolean;
  setAutoSwitch: (v: boolean) => void;
  memory: Record<string, string>;
  setMemory: (m: Record<string, string>) => void;
  apiKeys: Record<string, string>;
  setKey: (p: AIProviderId, v: string) => void;
  defaultProvider: AIProviderId;
  setDefaultProvider: (p: AIProviderId) => void;
  models: Partial<Record<AIProviderId, string>>;
  setModel: (p: AIProviderId, m: string) => void;
  prefs: AltTextPrefs;
  setPrefs: (p: AltTextPrefs) => void;
  onServices: () => void;
}

export const SettingsPanel: React.FC<SettingsProps> = (p) => {
  const { toast } = useFeedback();
  const [selected, setSelected] = useState<AIProviderId>(p.defaultProvider);
  const [found, setFound] = useState<Partial<Record<AIProviderId, string[]>>>({});
  const tabRef = useRef<HTMLButtonElement>(null);
  const connected = PROVIDER_ORDER.filter((id) => p.apiKeys[id]?.trim());
  const memoryCount = Object.keys(p.memory).length;

  return (
    <Sheet open={p.open} onClose={p.onClose} title="Settings" className="h-[640px] max-w-3xl" initialFocus={tabRef}>
      <Tabs.Root value={p.tab} onValueChange={(v) => p.onTab(v as SettingsTab)} orientation="vertical" className="flex min-h-0 flex-1 flex-col sm:flex-row">
        <Tabs.List className="flex shrink-0 gap-1 overflow-x-auto border-line p-3 max-sm:border-b sm:w-48 sm:flex-col sm:border-r">
          {TABS.filter((t) => t.id !== 'connections' || hasConnections()).map((t) => (
            <Tabs.Tab key={t.id} ref={t.id === p.tab ? tabRef : undefined} value={t.id} className="flex h-8 shrink-0 items-center gap-2 rounded-lg px-2 text-sm text-muted transition-colors duration-150 hover:bg-hover data-[active]:bg-pressed data-[active]:font-medium data-[active]:text-ink">
              <t.icon size={16} aria-hidden="true" /> {t.label}
            </Tabs.Tab>
          ))}
        </Tabs.List>

        <Tabs.Panel value="general" className="min-h-0 flex-1 overflow-y-auto px-6 py-3 outline-offset-[-2px]">
          <Row id="set-theme" title="Appearance">
            <Segmented label="Appearance" value={p.theme} onChange={p.setTheme} options={[
              { value: 'system', label: 'System', icon: <Monitor size={16} aria-hidden="true" /> },
              { value: 'light', label: 'Light', icon: <Sun size={16} aria-hidden="true" /> },
              { value: 'dark', label: 'Dark', icon: <Moon size={16} aria-hidden="true" /> },
            ]} />
          </Row>
          {p.hasSystemAccent && (
            <Row id="set-accent" title="Use system accent color" hint="Adjusted slightly when needed so text stays readable.">
              <Switch checked={p.systemAccent} onChange={p.setSystemAccent} labelledBy="set-accent" describedBy="set-accent-hint" />
            </Row>
          )}
          <Row id="set-autosave" title="Auto-save" hint="Writes changed pages to disk every 5 minutes.">
            <Switch checked={p.autoSave} onChange={p.setAutoSave} labelledBy="set-autosave" describedBy="set-autosave-hint" />
          </Row>
          <Row id="set-memory" title="Alt text memory" hint={memoryCount ? `${memoryCount} image${memoryCount === 1 ? '' : 's'} remembered, reused when the same image appears again.` : 'Nothing remembered yet.'}>
            <Button variant="danger" disabled={!memoryCount} onClick={() => {
              const before = p.memory;
              p.setMemory({});
              toast('Alt text memory cleared.', 'success', { label: 'Undo', run: () => p.setMemory(before) });
            }}>Clear</Button>
          </Row>
        </Tabs.Panel>

        <Tabs.Panel value="providers" className="min-h-0 flex-1 overflow-y-auto p-6 outline-offset-[-2px]">
          <div role="group" aria-label="Providers" className="grid grid-cols-3 gap-2">
            {PROVIDER_ORDER.map((id) => (
              <button key={id} type="button" aria-pressed={selected === id} data-selected-mark={selected === id || undefined} onClick={() => setSelected(id)} className={cn('flex flex-col items-center gap-2 rounded-xl p-4 text-sm font-medium transition-[box-shadow,background-color] duration-200', selected === id ? 'bg-accent-soft shadow-[inset_0_0_0_2px_var(--accent-ink)]' : 'shadow-[inset_0_0_0_1px_var(--line-control)] hover:bg-hover')}>
                <ProviderIcon id={id} size={24} />
                {PROVIDERS[id].name}
                <span className={cn('text-xs font-normal', connected.includes(id) ? 'text-ok' : 'text-muted')}>{connected.includes(id) ? 'Key saved' : 'No key'}</span>
              </button>
            ))}
          </div>
          <div className="mt-6 flex flex-col gap-4">
            <ProviderKey key={selected} provider={selected} value={p.apiKeys[selected] ?? ''} onChange={(v) => p.setKey(selected, v)} onState={(s: KeyState) => { if (s.state === 'ok') setFound((f) => ({ ...f, [selected]: s.models })); }} />
            <Field label="Model" htmlFor={`model-${selected}`} hint={`Leave empty for ${MODELS[selected]}. The model must accept images.`}>
              <Autocomplete.Root items={found[selected] ?? []} value={p.models[selected] ?? ''} onValueChange={(v) => p.setModel(selected, v)}>
                <Autocomplete.Input id={`model-${selected}`} placeholder={MODELS[selected]} spellCheck={false} className={cn(inputClass, 'h-10 font-mono')} />
                {(found[selected]?.length ?? 0) > 0 && (
                  <Autocomplete.Portal>
                    <Autocomplete.Positioner sideOffset={4} className="z-50">
                      <Autocomplete.Popup className="pop max-h-64 w-[var(--anchor-width)] overflow-y-auto rounded-xl bg-raised p-1 shadow-pop">
                        <Autocomplete.List>
                          {(m: string) => <Autocomplete.Item key={m} value={m} className="flex h-8 cursor-default items-center rounded-lg px-2 font-mono text-sm outline-none data-[highlighted]:bg-hover">{m}</Autocomplete.Item>}
                        </Autocomplete.List>
                      </Autocomplete.Popup>
                    </Autocomplete.Positioner>
                  </Autocomplete.Portal>
                )}
              </Autocomplete.Root>
            </Field>
          </div>
          <div className="mt-2">
            {connected.length > 1 && (
              <Row id="set-default" title="Use first">
                <Select label="Use first" value={p.defaultProvider} onChange={(v) => p.setDefaultProvider(v as AIProviderId)} options={connected.map((id) => ({ value: id, label: PROVIDERS[id].name, icon: <ProviderIcon id={id} /> }))} className="w-40" />
              </Row>
            )}
            <Row id="set-switch" title="Switch when a quota runs out" hint={connected.length < 2 ? 'Add a second key to turn this on.' : 'Continues with your next provider.'}>
              <Switch checked={p.autoSwitch && connected.length > 1} disabled={connected.length < 2} onChange={p.setAutoSwitch} labelledBy="set-switch" describedBy="set-switch-hint" />
            </Row>
          </div>
        </Tabs.Panel>

        <Tabs.Panel value="style" className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto p-6 outline-offset-[-2px]">
          <div className="grid gap-6 sm:grid-cols-2">
            <Field label="Length">
              <Select label="Length" className="w-full" value={p.prefs.length} onChange={(v) => p.setPrefs({ ...p.prefs, length: v as AltTextPrefs['length'] })} options={[{ value: 'short', label: 'Short', hint: 'One sentence, up to 125 characters' }, { value: 'detailed', label: 'Detailed', hint: 'Up to 250 characters' }]} />
            </Field>
            <Field label="Language">
              <Select label="Language" className="w-full" value={p.prefs.language} onChange={(v) => p.setPrefs({ ...p.prefs, language: v })} options={[{ value: 'page', label: 'Match the page' }, ...LANGUAGES.map((l) => ({ value: l, label: l }))]} />
            </Field>
          </div>
          <Field label="House style" htmlFor="house-style" hint={`${p.prefs.instructions.length} / 500`}>
            <textarea id="house-style" rows={4} maxLength={500} value={p.prefs.instructions} onChange={(e) => p.setPrefs({ ...p.prefs, instructions: e.target.value })} placeholder="Refer to the company as Acme. Use British spelling." className={cn(inputClass, 'resize-none py-2')} />
          </Field>
          <Row id="set-context" title="Use page context" hint="Also sends the page title, heading, caption, link and about 600 characters of nearby text.">
            <Switch checked={p.prefs.useContext} onChange={(v) => p.setPrefs({ ...p.prefs, useContext: v })} labelledBy="set-context" describedBy="set-context-hint" />
          </Row>
        </Tabs.Panel>

        {hasConnections() && <Tabs.Panel value="connections" className="min-h-0 flex-1 overflow-y-auto p-6 outline-offset-[-2px]"><ConnectionSettings onServices={p.onServices} /></Tabs.Panel>}

        <Tabs.Panel value="shortcuts" className="min-h-0 flex-1 overflow-y-auto p-6 outline-offset-[-2px]"><ShortcutList /></Tabs.Panel>
      </Tabs.Root>
    </Sheet>
  );
};
