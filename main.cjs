const { app, BrowserWindow, Menu, nativeTheme, shell, dialog, ipcMain, safeStorage, session, systemPreferences } = require('electron');
const os = require('os');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const { registerConnections } = require('./dist/node/desktop.cjs');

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

  // Deny camera, microphone, notifications, geolocation, etc. The only thing the app
  // needs is reading and writing the project folder the user picked or dropped in.
  const isAllowed = (permission, url) => permission === 'fileSystem' && isAppUrl(url);
  ses.setPermissionRequestHandler((wc, permission, callback) => callback(isAllowed(permission, wc && wc.getURL())));
  // Folder checks arrive without a window, only an origin. The app's own page is the only
  // file:// page that can load here (navigation and new windows are blocked below).
  ses.setPermissionCheckHandler((wc, permission, origin) =>
    wc ? isAllowed(permission, wc.getURL()) : permission === 'fileSystem' && origin === 'file:///');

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

// ---- Look and feel of each system -------------------------------------------

const isMac = process.platform === 'darwin';
const isWindows = process.platform === 'win32';
// Mica needs Windows 11 22H2 or newer.
const hasMica = isWindows && Number(os.release().split('.')[2]) >= 22621;
const hasMaterial = isMac || hasMica;

const windowChrome = () => {
  if (isMac) {
    return { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 18, y: 17 }, vibrancy: 'sidebar', visualEffectState: 'followWindow', backgroundColor: '#00000000' };
  }
  const solid = nativeTheme.shouldUseDarkColors ? '#18191b' : '#f4f4f6';
  if (isWindows) {
    return {
      titleBarStyle: 'hidden',
      titleBarOverlay: overlayColors(),
      ...(hasMica ? { backgroundMaterial: 'mica', backgroundColor: '#00000000' } : { backgroundColor: solid }),
    };
  }
  // Linux desktops draw very different title bars, so the system's own frame is kept.
  return { backgroundColor: solid, autoHideMenuBar: true };
};
const overlayColors = () => ({ color: '#00000000', symbolColor: nativeTheme.shouldUseDarkColors ? '#ececef' : '#1b1c1f', height: 47 });

const accentColor = () => {
  try {
    const c = systemPreferences.getAccentColor();
    return /^[0-9a-f]{6}/i.test(c) ? `#${c.slice(0, 6)}` : null;
  } catch {
    return null;
  }
};
const appearanceOf = (win) => ({ accent: accentColor(), fullscreen: win.isFullScreen() });
// Hidden helper windows (see src/node/desktop.ts) are not part of the interface.
const uiWindows = new Set();
const sendAppearance = () => {
  for (const win of uiWindows) {
    if (isWindows) win.setTitleBarOverlay(overlayColors());
    win.webContents.send('desktop:appearance', appearanceOf(win));
  }
};

function registerAppearance() {
  ipcMain.handle('desktop:get-appearance', (event) => {
    const win = isTrustedSender(event) && BrowserWindow.fromWebContents(event.sender);
    return win ? appearanceOf(win) : { accent: null };
  });
  ipcMain.on('desktop:set-theme', (event, mode) => {
    if (isTrustedSender(event) && ['system', 'light', 'dark'].includes(mode)) nativeTheme.themeSource = mode;
  });
  nativeTheme.on('updated', sendAppearance);
  if (isMac) systemPreferences.subscribeLocalNotification('NSSystemColorsDidChangeNotification', sendAppearance);
  else systemPreferences.on?.('accent-color-changed', sendAppearance);
}

function buildMenu() {
  const send = (command) => () => {
    const win = BrowserWindow.getFocusedWindow() || [...uiWindows][0];
    if (win) win.webContents.send('desktop:command', command);
  };
  // The page handles these keys first; the menu shows them and covers the rest.
  const item = (label, command, accelerator) => ({ label, accelerator, registerAccelerator: false, click: send(command) });
  const template = [
    ...(isMac
      ? [{
          label: app.name,
          submenu: [
            { role: 'about' }, { type: 'separator' }, item('Settings…', 'settings', 'CmdOrCtrl+,'), { type: 'separator' },
            { role: 'services' }, { type: 'separator' }, { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, { type: 'separator' }, { role: 'quit' },
          ],
        }]
      : []),
    {
      label: 'File',
      submenu: [
        item('Open Folder…', 'open', 'CmdOrCtrl+O'), { type: 'separator' },
        item('Save', 'save', 'CmdOrCtrl+S'), item('Save All', 'save-all', 'CmdOrCtrl+Shift+S'), item('Save a Copy…', 'save-copy'), item('Restore Opened Version', 'restore'),
        { type: 'separator' },
        ...(isMac ? [{ role: 'close' }] : [item('Settings', 'settings', 'CmdOrCtrl+,'), { type: 'separator' }, { role: 'quit' }]),
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' },
        { type: 'separator' }, item('Undo Alt Text Change', 'undo'), item('Redo Alt Text Change', 'redo'),
      ],
    },
    {
      label: 'View',
      submenu: [
        item('Search Pages and Commands', 'palette', 'CmdOrCtrl+K'), item('Project Report', 'report', 'CmdOrCtrl+I'),
        item('Check a Website…', 'website', 'CmdOrCtrl+Shift+C'), item('Connected Services', 'services'), { type: 'separator' },
        item('Show or Hide Pages', 'toggle-pages', 'CmdOrCtrl+B'), item('Show or Hide Code', 'toggle-code', 'CmdOrCtrl+J'), { type: 'separator' },
        { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' },
        ...(app.isPackaged ? [] : [{ role: 'toggleDevTools' }]),
      ],
    },
    { role: 'windowMenu' },
    {
      role: 'help',
      submenu: [
        item('Keyboard Shortcuts', 'shortcuts', 'CmdOrCtrl+/'),
        { label: 'Alt-Tag Studio on GitHub', click: () => openExternalSafely('https://github.com/cyogesh56/Alt-Tag-Studio') },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow() {
  const mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 720,
    minHeight: 560,
    title: 'Alt-Tag Studio',
    show: false,
    ...windowChrome(),
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      preload: path.join(__dirname, 'preload.cjs'),
      additionalArguments: hasMaterial ? ['--window-material'] : [],
    },
  });

  uiWindows.add(mainWindow);
  mainWindow.on('closed', () => {
    uiWindows.delete(mainWindow);
    if (!uiWindows.size) for (const win of BrowserWindow.getAllWindows()) win.destroy();
  });
  mainWindow.once('ready-to-show', () => mainWindow.show());
  for (const event of ['enter-full-screen', 'leave-full-screen', 'focus']) mainWindow.on(event, sendAppearance);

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
    const extension = path.extname(item.getFilename()).slice(1).toLowerCase();
    const isReport = extension === 'csv';
    item.setSaveDialogOptions({
      title: isReport ? 'Save Report As' : 'Save Copy As',
      filters: [
        isReport ? { name: 'CSV', extensions: ['csv'] } : { name: 'Page', extensions: [extension || 'html'] },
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
  registerConnections(isTrustedSender);
  registerAppearance();
  buildMenu();
  createWindow();

  app.on('activate', () => {
    if (!uiWindows.size) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
