// Services this app connects to over MCP: Webflow, WordPress or anything else that speaks it.
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import http from 'node:http';
import { UnauthorizedError } from '@modelcontextprotocol/sdk/client/auth.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js';
import { getDefaultEnvironment, StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport, StreamableHTTPError } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

export interface StoredService {
  id: string;
  name: string;
  /** Online services have an address, local ones a command. */
  url?: string;
  authorization?: string;
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  oauth?: { port?: number; client?: any; tokens?: any };
}
export interface ServiceTool {
  name: string;
  title: string;
  description: string;
  inputSchema: any;
  readOnly: boolean;
}

/** Split a command the way a terminal would, without running a shell. */
export const splitCommand = (line: string): string[] => {
  const out: string[] = [];
  for (const m of line.matchAll(/(?:"((?:\\.|[^"\\])*)"|'([^']*)'|((?:\\.|[^\s"'\\])+))+/g)) {
    out.push(m[0].replace(/"((?:\\.|[^"\\])*)"|'([^']*)'|\\(.)/g, (_a, d, s, e) => (d !== undefined ? d.replace(/\\(["\\])/g, '$1') : s ?? e)));
  }
  return out;
};

export const checkServiceUrl = (address: string): string => {
  let url: URL;
  try {
    url = new URL(address.trim());
  } catch {
    throw new Error('Enter the full address, starting with https://.');
  }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || url.hostname.endsWith('.localhost');
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) throw new Error('The address must start with https:// so your sign-in stays private.');
  if (url.username || url.password) throw new Error('Leave the password out of the address.');
  return url.href;
};

// Apps opened from the Dock don't get the PATH that npx and similar tools live on.
let shellPath: Promise<string> | null = null;
const userPath = () => (shellPath ??= new Promise((resolve) => {
  const fallback = process.env.PATH ?? '';
  if (process.platform === 'win32') return resolve(fallback);
  execFile(process.env.SHELL || '/bin/sh', ['-ilc', 'printf "\\n__PATH__%s\\n" "$PATH"'], { timeout: 5000 }, (_e, out) => resolve(/__PATH__(.+)/.exec(out ?? '')?.[1] ?? fallback));
}));

const page = (title: string, body: string) => `<!doctype html><meta charset="utf-8"><title>${title}</title><body style="font:16px system-ui;display:grid;place-content:center;height:90vh;text-align:center"><h1 style="font-size:20px">${title}</h1><p>${body}</p>`;

/** Waits on this computer for the browser to come back from the service's sign-in page. */
const waitForSignIn = async (preferred: number | undefined, state: string) => {
  let settle!: { resolve: (code: string) => void; reject: (e: Error) => void };
  const code = new Promise<string>((resolve, reject) => { settle = { resolve, reject }; });
  code.catch(() => {});
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const answer = (status: number, title: string, body: string) => res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', connection: 'close' }).end(page(title, body));
    if (url.pathname !== '/callback' || url.searchParams.get('state') !== state) return answer(404, 'Nothing here', 'Go back to Alt-Tag Studio and try again.');
    const value = url.searchParams.get('code');
    if (value) {
      answer(200, 'You’re signed in', 'You can close this tab and go back to Alt-Tag Studio.');
      settle.resolve(value);
    } else {
      answer(400, 'Sign-in was not finished', 'You can close this tab and go back to Alt-Tag Studio.');
      settle.reject(new Error('Sign-in was cancelled.'));
    }
  });
  const listen = (port: number) => new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => { server.off('error', reject); resolve(); });
  });
  await listen(preferred ?? 0).catch(() => listen(0));
  const timer = setTimeout(() => settle.reject(new Error('Sign-in took too long. Try again.')), 5 * 60_000);
  return {
    port: (server.address() as any).port as number,
    code,
    cancel: () => settle.reject(new Error('Stopped.')),
    close: () => { clearTimeout(timer); server.close(); },
  };
};

export interface ServiceHost {
  load: () => StoredService[];
  save: (services: StoredService[]) => void;
  openBrowser: (url: string) => void;
  version: string;
}

export const createServices = (host: ServiceHost) => {
  const open = new Map<string, { client: Client; tools: ServiceTool[] }>();
  const signIns = new Map<string, () => void>();
  const find = (id: string) => {
    const s = host.load().find((x) => x.id === id);
    if (!s) throw new Error('That service was removed.');
    return s;
  };
  const patch = (id: string, change: (s: StoredService) => void) => {
    const all = host.load();
    const s = all.find((x) => x.id === id);
    if (s) {
      change(s);
      host.save(all);
    }
  };
  const newClient = (id: string) => {
    const client = new Client({ name: 'Alt-Tag Studio', version: host.version });
    client.onclose = () => { if (open.get(id)?.client === client) open.delete(id); };
    return client;
  };

  const connectOnline = async (s: StoredService): Promise<Client> => {
    const url = new URL(checkServiceUrl(s.url!));
    const requestInit = s.authorization ? { headers: { Authorization: s.authorization } } : undefined;
    const state = crypto.randomUUID();
    const signIn = s.authorization ? null : await waitForSignIn(s.oauth?.port, state);
    if (signIn) signIns.set(s.id, signIn.cancel);
    try {
      let verifier = '';
      let sentToBrowser = false;
      // A service remembers which address to come back to; a new port means registering again.
      if (signIn && s.oauth?.port !== signIn.port) patch(s.id, (x) => { x.oauth = { port: signIn.port, tokens: x.oauth?.tokens }; });
      const authProvider = signIn ? {
        redirectUrl: `http://127.0.0.1:${signIn.port}/callback`,
        clientMetadata: { client_name: 'Alt-Tag Studio', redirect_uris: [`http://127.0.0.1:${signIn.port}/callback`], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none' },
        state: () => state,
        clientInformation: () => find(s.id).oauth?.client,
        saveClientInformation: (client: any) => patch(s.id, (x) => { x.oauth = { ...x.oauth, client }; }),
        tokens: () => find(s.id).oauth?.tokens,
        saveTokens: (tokens: any) => patch(s.id, (x) => { x.oauth = { ...x.oauth, tokens }; }),
        redirectToAuthorization: (to: URL) => {
          if (to.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(to.hostname)) throw new Error('The service’s sign-in page is not secure.');
          sentToBrowser = true;
          host.openBrowser(to.href);
        },
        saveCodeVerifier: (v: string) => { verifier = v; },
        codeVerifier: () => verifier,
        invalidateCredentials: (scope: string) => patch(s.id, (x) => {
          if (scope === 'all' || scope === 'client') x.oauth = { port: x.oauth?.port };
          else if (scope === 'tokens') x.oauth = { ...x.oauth, tokens: undefined };
        }),
      } : undefined;

      const attempt = async (Transport: typeof StreamableHTTPClientTransport | typeof SSEClientTransport) => {
        const make = () => new Transport(url, { requestInit, authProvider } as any);
        const first = make();
        const client = newClient(s.id);
        try {
          await client.connect(first);
          return client;
        } catch (e) {
          if (!(e instanceof UnauthorizedError) || !signIn || !sentToBrowser) throw e;
          await first.finishAuth(await signIn.code);
          const again = newClient(s.id);
          await again.connect(make());
          return again;
        }
      };
      try {
        return await attempt(StreamableHTTPClientTransport);
      } catch (e: any) {
        // Older services only offer the previous way of connecting.
        if (e instanceof StreamableHTTPError && [400, 404, 405].includes(e.code ?? 0) && !sentToBrowser) return await attempt(SSEClientTransport);
        throw e;
      }
    } finally {
      signIn?.close();
      signIns.delete(s.id);
    }
  };

  const connectLocal = async (s: StoredService): Promise<Client> => {
    const transport = new StdioClientTransport({ command: s.command!, args: s.args, env: { ...getDefaultEnvironment(), PATH: await userPath(), ...s.env }, stderr: 'pipe' });
    let log = '';
    transport.stderr?.on('data', (d) => { log = (log + d).slice(-600); });
    const client = newClient(s.id);
    try {
      await client.connect(transport, { timeout: 90_000 }); // the first npx run downloads the program
      return client;
    } catch (e: any) {
      await client.close().catch(() => {});
      throw new Error(e?.code === 'ENOENT' ? `“${s.command}” was not found on this computer.` : `${s.name} did not start.${log ? ` It said: ${log.trim()}` : ''}`);
    }
  };

  const connect = async (id: string): Promise<ServiceTool[]> => {
    const ready = open.get(id);
    if (ready) return ready.tools;
    const s = find(id);
    let client: Client;
    try {
      client = s.command ? await connectLocal(s) : await connectOnline(s);
    } catch (e: any) {
      if (e instanceof UnauthorizedError || e?.code === 401 || e?.code === 403) throw new Error(`${s.name} did not accept the sign-in.`);
      if (/fetch failed|ENOTFOUND|ECONNREFUSED/.test(String(e?.message))) throw new Error(`${s.name} could not be reached. Check the address.`);
      throw e;
    }
    const tools: ServiceTool[] = [];
    let cursor: string | undefined;
    do {
      const r = await client.listTools({ cursor });
      for (const t of r.tools) tools.push({ name: t.name, title: t.annotations?.title ?? t.title ?? t.name, description: t.description ?? '', inputSchema: t.inputSchema, readOnly: t.annotations?.readOnlyHint === true });
      cursor = r.nextCursor;
    } while (cursor && tools.length < 500);
    open.set(id, { client, tools });
    return tools;
  };

  const disconnect = async (id: string) => {
    signIns.get(id)?.();
    const c = open.get(id);
    open.delete(id);
    await c?.client.close().catch(() => {});
  };

  return {
    /** Never includes passwords or tokens. */
    list: () => host.load().map((s) => ({ id: s.id, name: s.name, detail: s.url ?? [s.command, ...(s.args ?? [])].join(' '), kind: s.url ? 'online' : 'local', connected: open.has(s.id) })),
    add: (s: Omit<StoredService, 'id'>) => {
      const id = crypto.randomUUID();
      host.save([...host.load(), { ...s, id }]);
      return id;
    },
    remove: async (id: string) => {
      await disconnect(id);
      host.save(host.load().filter((s) => s.id !== id));
    },
    connect,
    disconnect,
    call: async (id: string, name: string, args: any, signal?: AbortSignal) => {
      await connect(id);
      return open.get(id)!.client.callTool({ name, arguments: args }, undefined, { timeout: 120_000, signal });
    },
    closeAll: () => Promise.all([...open.keys()].map(disconnect)),
  };
};
