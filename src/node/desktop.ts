// Everything the desktop app does outside its own window: visiting websites, answering AI apps, and connecting to services.
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { BrowserWindow, app, dialog, ipcMain, safeStorage, session, shell } from 'electron';
import { AltTextPrefs } from '../lib/prompt';
import { createTools } from './mcp-tools';
import { checkServiceUrl, createServices, splitCommand, StoredService } from './services';
import { fetchSafely, isPrivateHost, visitSite } from './web';

interface Config {
  enabled: boolean;
  canWrite: boolean;
  folders: string[];
}

const file = (name: string) => path.join(app.getPath('userData'), name);
const readJson = <T,>(name: string, fallback: T): T => {
  try {
    return { ...fallback, ...JSON.parse(fs.readFileSync(file(name), 'utf8')) };
  } catch {
    return fallback;
  }
};
const writePrivate = (name: string, data: string | Buffer) => fs.writeFileSync(file(name), data, { mode: 0o600 });

// ---- A hidden window for work that needs a real browser --------------------------

const HIDDEN = { sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true, javascript: true };
const lockDown = (win: BrowserWindow) => {
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.setAudioMuted(true);
  win.webContents.on('will-prevent-unload', (e) => e.preventDefault());
};

/** Opens a page like a visitor's private window would, and returns its HTML once it settles. */
async function renderPage(url: string, allowPrivate: boolean): Promise<string> {
  const ses = session.fromPartition(`visit-${crypto.randomUUID()}`); // in memory only
  ses.setPermissionRequestHandler((_wc, _permission, done) => done(false));
  ses.setPermissionCheckHandler(() => false);
  ses.on('will-download', (e) => e.preventDefault());
  const known = new Map<string, Promise<boolean>>();
  ses.webRequest.onBeforeRequest((details, done) => {
    let to: URL;
    try { to = new URL(details.url); } catch { return done({ cancel: true }); }
    if (['data:', 'blob:'].includes(to.protocol)) return done({});
    if (!['http:', 'https:', 'ws:', 'wss:'].includes(to.protocol)) return done({ cancel: true });
    if (allowPrivate) return done({});
    if (!known.has(to.host)) known.set(to.host, isPrivateHost(to).catch(() => true));
    known.get(to.host)!.then((isPrivate) => done({ cancel: isPrivate }));
  });
  const win = new BrowserWindow({ show: false, width: 1280, height: 2000, webPreferences: { ...HIDDEN, session: ses } });
  lockDown(win);
  try {
    const count = () => win.webContents.executeJavaScript('document.images.length + "/" + document.getElementsByTagName("*").length');
    await Promise.race([win.loadURL(url), new Promise((r) => setTimeout(r, 15_000))]);
    // Wait until the page stops adding things.
    let last = '';
    for (let i = 0, still = 0; i < 20 && still < 3; i++) {
      await new Promise((r) => setTimeout(r, 300));
      const now = await count();
      still = now === last ? still + 1 : 0;
      last = now;
    }
    return await win.webContents.executeJavaScript('document.documentElement.outerHTML');
  } finally {
    win.destroy();
  }
}

let studio: { win: BrowserWindow; ready: Promise<unknown>; timer?: NodeJS.Timeout } | null = null;
/** Any image the browser can show, as a JPEG small enough to send to an AI app. */
async function prepareImage(image: File) {
  if (!studio || studio.win.isDestroyed()) {
    const win = new BrowserWindow({ show: false, webPreferences: { ...HIDDEN, session: session.fromPartition('images') } });
    lockDown(win);
    studio = { win, ready: win.loadURL('about:blank') };
  }
  const { win, ready } = studio;
  clearTimeout(studio.timer);
  await ready;
  const data = Buffer.from(await image.arrayBuffer()).toString('base64');
  const work = win.webContents.executeJavaScript(`(async (data, type) => {
    const img = new Image();
    img.src = URL.createObjectURL(new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type }));
    await img.decode();
    const w = img.naturalWidth || 1024, h = img.naturalHeight || 1024, s = Math.min(1, 1200 / Math.max(w, h));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w * s)); c.height = Math.max(1, Math.round(h * s));
    const x = c.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
    URL.revokeObjectURL(img.src);
    return c.toDataURL('image/jpeg', 0.85).split(',')[1];
  })(${JSON.stringify(data)}, ${JSON.stringify(image.type)})`);
  const result = await Promise.race([work, new Promise((_, no) => setTimeout(() => no(new Error('The image took too long to open.')), 15_000))]);
  if (studio) studio.timer = setTimeout(() => { studio?.win.destroy(); studio = null; }, 30_000);
  return { data: result as string, mimeType: 'image/jpeg' };
}

// ---- Setup --------------------------------------------------------------------------

export function registerConnections(isTrustedSender: (event: any) => boolean) {
  /** Errors are passed as plain text, so the window can show them as they are. */
  const handle = (name: string, fn: (event: Electron.IpcMainInvokeEvent, ...args: any[]) => any) =>
    ipcMain.handle(name, async (event, ...args) => {
      if (!isTrustedSender(event)) return { error: 'Not allowed.' };
      try {
        return { value: await fn(event, ...args) };
      } catch (e: any) {
        return { error: e?.message || 'Something went wrong.' };
      }
    });
  const windowOf = (event: Electron.IpcMainInvokeEvent) => BrowserWindow.fromWebContents(event.sender)!;

  // ---- Websites
  let visit: AbortController | null = null;
  let sitePrivate = false;
  handle('web:check', async (event, address: string, maxPages: number) => {
    visit?.abort();
    const mine = (visit = new AbortController());
    const result = await visitSite(String(address), {
      maxPages: Math.min(200, Math.max(1, Number(maxPages) || 1)),
      signal: mine.signal,
      render: renderPage,
      onProgress: (done, found) => { if (visit === mine && !event.sender.isDestroyed()) event.sender.send('web:progress', { done, found }); },
    });
    sitePrivate = await isPrivateHost(new URL(result.pages[0].url)).catch(() => false);
    return result;
  });
  handle('web:stop', () => visit?.abort());
  handle('web:image', async (_event, url: string, allowPrivate?: boolean) => {
    const r = await fetchSafely(String(url), { allowPrivate: allowPrivate !== false && sitePrivate, accept: 'image/*', maxBytes: 20e6 });
    const type = r.type.split(';')[0].trim().toLowerCase();
    if (r.status >= 400 || !(type.startsWith('image/') || type === 'application/octet-stream')) throw new Error('The image could not be loaded.');
    return { bytes: new Uint8Array(r.body), type };
  });

  // ---- AI apps using this app
  let config = readJson<Config>('connections.json', { enabled: false, canWrite: true, folders: [] });
  let prefs: Partial<AltTextPrefs> = {};
  const saveConfig = () => writePrivate('connections.json', JSON.stringify(config, null, 2));
  const runTool = createTools({
    folders: () => config.folders,
    canWrite: () => config.canWrite,
    prefs: () => prefs,
    prepare: prepareImage,
    render: renderPage,
    onWritten: () => BrowserWindow.getAllWindows().forEach((w) => w.webContents.send('desktop:files-changed')),
  });

  let link: net.Server | null = null;
  const stopLink = () => {
    link?.close();
    link = null;
    fs.rmSync(file('mcp-link.json'), { force: true });
  };
  const startLink = () => {
    if (link) return;
    const token = crypto.randomBytes(32).toString('hex');
    let address = isWindows ? `\\\\.\\pipe\\alt-tag-studio-${crypto.randomBytes(8).toString('hex')}` : file('mcp.sock');
    if (!isWindows && Buffer.byteLength(address) > 100) address = path.join(os.tmpdir(), `alt-tag-studio-${process.getuid?.()}.sock`); // systems limit how long this may be
    if (!isWindows) fs.rmSync(address, { force: true });
    link = net.createServer({ allowHalfOpen: true }, (socket) => {
      let text = '';
      socket.setEncoding('utf8');
      socket.on('error', () => socket.destroy());
      socket.on('data', async (d) => {
        text += d;
        if (text.length > 1e6) return socket.destroy();
        const end = text.indexOf('\n');
        if (end === -1) return;
        socket.removeAllListeners('data');
        try {
          const request = JSON.parse(text.slice(0, end));
          const given = Buffer.from(String(request.token));
          if (given.length !== token.length || !crypto.timingSafeEqual(given, Buffer.from(token))) return socket.destroy();
          socket.end(JSON.stringify(await runTool(String(request.name), request.args)));
        } catch {
          socket.destroy();
        }
      });
    });
    link.on('error', stopLink);
    link.listen(address, () => {
      if (!isWindows) fs.chmodSync(address, 0o600);
      writePrivate('mcp-link.json', JSON.stringify({ address, token }));
    });
    // A copy outside the app keeps its place when the app is updated or, on Linux, unpacked somewhere new.
    fs.copyFileSync(path.join(__dirname, 'mcp-server.cjs'), file('mcp-server.cjs'));
  };
  const access = () => ({
    ...config,
    setup: { command: process.env.APPIMAGE || process.execPath, args: [file('mcp-server.cjs'), app.getPath('userData'), app.getVersion()], env: { ELECTRON_RUN_AS_NODE: '1' } },
  });
  if (config.enabled) startLink();
  app.on('will-quit', stopLink);

  handle('ai-access:get', access);
  handle('ai-access:set', (_event, change: Partial<Config>) => {
    if (typeof change.enabled === 'boolean') config.enabled = change.enabled;
    if (typeof change.canWrite === 'boolean') config.canWrite = change.canWrite;
    saveConfig();
    if (config.enabled) startLink();
    else stopLink();
    return access();
  });
  // Folders are only ever added through the system's own dialog.
  handle('ai-access:add-folder', async (event) => {
    const r = await dialog.showOpenDialog(windowOf(event), { title: 'Choose a website folder', buttonLabel: 'Allow', properties: ['openDirectory'] });
    if (!r.canceled) config.folders = [...new Set([...config.folders, ...r.filePaths])];
    saveConfig();
    return access();
  });
  handle('ai-access:remove-folder', (_event, folder: string) => {
    config.folders = config.folders.filter((f) => f !== folder);
    saveConfig();
    return access();
  });
  handle('ai-access:prefs', (_event, p: any) => {
    const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : undefined);
    prefs = { useContext: p?.useContext !== false, length: p?.length === 'detailed' ? 'detailed' : 'short', language: str(p?.language, 60) ?? 'page', instructions: str(p?.instructions, 500) ?? '' };
  });

  // ---- This app using services
  let stored: StoredService[] | null = null; // sign-ins are only written to disk encrypted
  const loadServices = () => {
    if (stored) return stored;
    try {
      stored = JSON.parse(safeStorage.decryptString(fs.readFileSync(file('services.bin'))));
    } catch { /* none yet */ }
    return (stored ??= []);
  };
  const services = createServices({
    version: app.getVersion(),
    load: () => structuredClone(loadServices()),
    save: (next) => {
      stored = next;
      if (safeStorage.isEncryptionAvailable()) writePrivate('services.bin', safeStorage.encryptString(JSON.stringify(next)));
    },
    openBrowser: (url) => shell.openExternal(url),
  });
  const calls = new Map<string, AbortController>();
  // Nothing is decrypted until services are used, so the system doesn't ask for its password at startup.
  handle('services:list', () => (fs.existsSync(file('services.bin')) || stored ? services.list() : []));
  handle('services:add', async (event, s: any) => {
    const name = String(s?.name ?? '').trim().slice(0, 60);
    if (!name) throw new Error('Give the service a name.');
    if (s.command) {
      const [command, ...args] = splitCommand(String(s.command));
      if (!command) throw new Error('Enter the command that starts the service.');
      const env: Record<string, string> = {};
      for (const line of String(s.env ?? '').split('\n')) {
        const m = /^\s*([A-Za-z_]\w*)\s*=\s*(.*?)\s*$/.exec(line);
        if (m) env[m[1]] = m[2];
        else if (line.trim()) throw new Error('Write each setting as NAME=value on its own line.');
      }
      // Asked by the system, outside the window, because this runs a program with the user's own rights.
      const { response } = await dialog.showMessageBox(windowOf(event), {
        type: 'warning', message: `Let “${name}” run a program on this computer?`,
        detail: `${[command, ...args].join(' ')}\n\nIt can do anything you can do on this computer. Only continue if you trust where it comes from.`,
        buttons: ['Run Program', 'Cancel'], defaultId: 1, cancelId: 1,
      });
      if (response !== 0) return null;
      return services.add({ name, command, args, env });
    }
    const secret = String(s.token ?? '').trim();
    const url = checkServiceUrl(String(s.url ?? ''));
    const authorization = s.username ? `Basic ${Buffer.from(`${String(s.username).trim()}:${secret}`).toString('base64')}` : secret ? `Bearer ${secret}` : undefined;
    return services.add({ name, url, authorization });
  });
  handle('services:remove', (_event, id: string) => services.remove(String(id)));
  handle('services:connect', (_event, id: string) => services.connect(String(id)));
  handle('services:disconnect', (_event, id: string) => services.disconnect(String(id)));
  handle('services:call', async (_event, callId: string, id: string, name: string, args: any) => {
    const abort = new AbortController();
    calls.set(callId, abort);
    try {
      return await services.call(String(id), String(name), args, abort.signal);
    } finally {
      calls.delete(callId);
    }
  });
  handle('services:cancel', (_event, callId: string) => calls.get(callId)?.abort());
  app.on('will-quit', () => { services.closeAll(); });
}

const isWindows = process.platform === 'win32';
