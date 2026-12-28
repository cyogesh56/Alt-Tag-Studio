import React, { useEffect, useState } from 'react';
import { Copy, FolderPlus, X } from 'lucide-react';
import { AiAccess } from '../lib/connections';
import { Button, IconButton, Segmented, Switch } from '../ui/controls';
import { useFeedback } from '../ui/overlays';

type App = 'claude-code' | 'codex' | 'json';
const APPS: { value: App; label: string }[] = [{ value: 'claude-code', label: 'Claude Code' }, { value: 'codex', label: 'Codex' }, { value: 'json', label: 'Claude Desktop, Cursor' }];

const setupText = (app: App, { command, args, env }: AiAccess['setup']) => {
  if (app === 'json') return JSON.stringify({ mcpServers: { 'alt-tag-studio': { command, args, env } } }, null, 2);
  const isWindows = window.desktop?.platform === 'win32';
  const quote = (s: string) => (/^[\w./:=-]+$/.test(s) ? s : isWindows ? `"${s}"` : `'${s.replace(/'/g, `'\\''`)}'`);
  const vars = Object.entries(env).map(([k, v]) => `${app === 'codex' ? '--env' : '-e'} ${k}=${v}`).join(' ');
  return `${app === 'codex' ? `codex mcp add alt-tag-studio ${vars}` : `claude mcp add alt-tag-studio --scope user ${vars}`} -- ${[command, ...args].map(quote).join(' ')}`;
};

/** Settings for letting AI apps use this one, and a way to the services it uses. */
export const ConnectionSettings: React.FC<{ onServices: () => void }> = ({ onServices }) => {
  const { toast } = useFeedback();
  const [access, setAccess] = useState<AiAccess | null>(null);
  const [app, setApp] = useState<App>('claude-code');
  const bridge = window.connections!;
  const update = (p: Promise<AiAccess>) => p.then(setAccess).catch((e) => toast(e.message, 'error'));
  useEffect(() => { update(bridge.getAccess()); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!access) return null;
  const text = setupText(app, access.setup);
  return (
    <div className="flex flex-col gap-6">
      <section aria-labelledby="set-services" className="flex items-center justify-between gap-6 border-b border-line pb-6">
        <div>
          <h3 id="set-services" className="text-sm font-medium">Connected services</h3>
          <p className="text-xs text-muted">Write alt text in Webflow, WordPress and other services from here.</p>
        </div>
        <Button onClick={onServices}>Open</Button>
      </section>
      <section className="flex flex-col gap-4">
        <div className="flex items-center justify-between gap-6">
          <div>
            <h3 id="set-access" className="text-sm font-medium">Let AI apps use Alt-Tag Studio</h3>
            <p id="set-access-hint" className="text-xs text-muted">Apps such as Claude can check your folders and write alt text while this app is open. No API key needed.</p>
          </div>
          <Switch checked={access.enabled} onChange={(enabled) => update(bridge.setAccess({ enabled }))} labelledBy="set-access" describedBy="set-access-hint" />
        </div>
        {access.enabled && (
          <>
            <div>
              <div className="flex items-center justify-between gap-4">
                <h4 className="text-sm font-medium">Folders they can use</h4>
                <Button onClick={() => update(bridge.addFolder())}><FolderPlus size={16} aria-hidden="true" /> Add folder</Button>
              </div>
              {access.folders.length ? (
                <ul className="mt-2 flex flex-col gap-1">
                  {access.folders.map((f) => (
                    <li key={f} className="flex h-10 items-center gap-2 rounded-lg bg-sunken pl-3 pr-1 text-sm">
                      <span className="truncate" title={f}>{f}</span>
                      <IconButton label={`Remove ${f}`} className="ml-auto" onClick={() => update(bridge.removeFolder(f))}><X size={16} aria-hidden="true" /></IconButton>
                    </li>
                  ))}
                </ul>
              ) : <p className="mt-1 text-xs text-muted">None yet. AI apps can still check live websites.</p>}
            </div>
            <div className="flex items-center justify-between gap-6">
              <div>
                <h4 id="set-write" className="text-sm font-medium">Allow writing alt text</h4>
                <p id="set-write-hint" className="text-xs text-muted">Changes are written straight to your files. Turn off to only allow checking.</p>
              </div>
              <Switch checked={access.canWrite} onChange={(canWrite) => update(bridge.setAccess({ canWrite }))} labelledBy="set-write" describedBy="set-write-hint" />
            </div>
            <div>
              <h4 className="text-sm font-medium">Set up your AI app</h4>
              <Segmented<App> label="AI app" value={app} onChange={setApp} options={APPS} className="mt-2" />
              <p className="mt-2 text-xs text-muted">{app === 'json' ? 'Add this to the app’s MCP settings file, then restart it.' : 'Run this once in your terminal.'}</p>
              <pre tabIndex={0} aria-label="Setup text" className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap break-all rounded-xl bg-sunken p-4 font-mono text-xs leading-5">{text}</pre>
              <div className="mt-2 flex justify-end"><Button onClick={() => navigator.clipboard.writeText(text).then(() => toast('Copied.', 'success'))}><Copy size={16} aria-hidden="true" /> Copy</Button></div>
            </div>
          </>
        )}
      </section>
    </div>
  );
};
