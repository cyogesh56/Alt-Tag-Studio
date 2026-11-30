const { app, BrowserWindow, shell, dialog, ipcMain, safeStorage, session } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');

const APP_ENTRY = path.join(__dirname, 'dist', 'index.html');
const APP_URL_PREFIX = pathToFileURL(path.join(__dirname, 'dist')).href;

// AI provider hosts the renderer is allowed to call. CORS headers are added for
// these hosts only, so the renderer can keep web security switched on.
const AI_API_HOSTS = new Set([
  'api.openai.com',
  'api.anthropic.com',
  'generativelanguage.googleapis.com',
]);

const KEYS_FILE = () => path.join(app.getPath('userData'), 'api-keys.bin');

const isAppUrl = (url) => typeof url === 'string' && url.startsWith(APP_URL_PREFIX);

const isTrustedSender = (event) => isAppUrl(event.senderFrame && event.senderFrame.url);

const openExternalSafely = (url) => {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      shell.openExternal(parsed.href);
    }
  } catch {
    // Ignore malformed URLs.
  }
};

function registerSecureKeyStore() {
  ipcMain.handle('secure-keys:available', (event) => {
    if (!isTrustedSender(event)) return false;
    return safeStorage.isEncryptionAvailable();
  });

  ipcMain.handle('secure-keys:get', (event) => {
    if (!isTrustedSender(event) || !safeStorage.isEncryptionAvailable()) return null;
    try {
      const encrypted = fs.readFileSync(KEYS_FILE());
      const parsed = JSON.parse(safeStorage.decryptString(encrypted));
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch {
      return null;
    }
  });

  ipcMain.handle('secure-keys:set', (event, keys) => {
    if (!isTrustedSender(event) || !safeStorage.isEncryptionAvailable()) return false;
    if (!keys || typeof keys !== 'object' || Array.isArray(keys)) return false;
    const clean = {};
    for (const [provider, value] of Object.entries(keys)) {
      if (typeof provider === 'string' && typeof value === 'string' && provider.length < 32 && value.length < 512) {
        clean[provider] = value;
      }
    }
    fs.writeFileSync(KEYS_FILE(), safeStorage.encryptString(JSON.stringify(clean)), { mode: 0o600 });
    return true;
  });
}

function configureSession() {
  const ses = session.defaultSession;

  // Deny camera, microphone, notifications, geolocation, etc. The app needs none of them.
  ses.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
  ses.setPermissionCheckHandler(() => false);

  // file:// pages have an opaque origin, so add CORS headers for the AI hosts only.
  ses.webRequest.onHeadersReceived((details, callback) => {
    let host = '';
    try { host = new URL(details.url).hostname; } catch { /* ignore */ }
    if (!AI_API_HOSTS.has(host)) {
      callback({});
      return;
    }
    const headers = { ...details.responseHeaders };
    for (const key of Object.keys(headers)) {
      if (key.toLowerCase().startsWith('access-control-')) delete headers[key];
    }
    headers['Access-Control-Allow-Origin'] = ['*'];
    headers['Access-Control-Allow-Headers'] = ['*'];
    headers['Access-Control-Allow-Methods'] = ['GET, POST, OPTIONS'];
    const result = { responseHeaders: headers };
    if (details.method === 'OPTIONS') result.statusLine = 'HTTP/1.1 204 No Content';
    callback(result);
  });
}

function createWindow() {
  const mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    title: 'Alt-Tag Studio',
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      preload: path.join(__dirname, 'preload.cjs'),
    },
  });

  mainWindow.loadFile(APP_ENTRY);

  // Links that try to open a new window go to the system browser instead.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    openExternalSafely(url);
    return { action: 'deny' };
  });

  // Never let the main window navigate away from the bundled app
  // (for example after a dropped file or a stray link click).
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!isAppUrl(url)) {
      event.preventDefault();
      openExternalSafely(url);
    }
  });

  mainWindow.webContents.on('will-attach-webview', (event) => event.preventDefault());

  // Force a "Save As" dialog for any downloads (like saving a copy of the file).
  mainWindow.webContents.session.on('will-download', (_event, item) => {
    item.setSaveDialogOptions({
      title: 'Save Copy As',
      filters: [
        { name: 'HTML / Markdown Files', extensions: ['html', 'htm', 'md'] },
        { name: 'All Files', extensions: ['*'] },
      ],
    });
  });

  mainWindow.webContents.on('will-prevent-unload', (event) => {
    const choice = dialog.showMessageBoxSync(mainWindow, {
      type: 'question',
      buttons: ['Close App', 'Cancel'],
      title: 'Unsaved Changes',
      message: 'You have unsaved files. Are you sure you want to close the app? Your unsaved changes will be lost.',
      defaultId: 1,
      cancelId: 1,
    });
    // Calling preventDefault here allows the unload (closes the app).
    if (choice === 0) event.preventDefault();
  });
}

app.whenReady().then(() => {
  configureSession();
  registerSecureKeyStore();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
