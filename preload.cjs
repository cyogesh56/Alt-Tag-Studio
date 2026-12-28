const { contextBridge, ipcRenderer } = require('electron');

// Narrow bridge: the renderer can only read/write its own encrypted API keys.
contextBridge.exposeInMainWorld('secureKeys', {
  isAvailable: () => ipcRenderer.invoke('secure-keys:available'),
  get: () => ipcRenderer.invoke('secure-keys:get'),
  set: (keys) => ipcRenderer.invoke('secure-keys:set', keys),
});

// Look and feel: what the system looks like, and commands from the app menu.
contextBridge.exposeInMainWorld('desktop', {
  platform: process.platform,
  material: process.argv.includes('--window-material'),
  getAppearance: () => ipcRenderer.invoke('desktop:get-appearance'),
  onAppearance: (cb) => {
    const listener = (_event, appearance) => cb(appearance);
    ipcRenderer.on('desktop:appearance', listener);
    return () => ipcRenderer.removeListener('desktop:appearance', listener);
  },
  setTheme: (mode) => ipcRenderer.send('desktop:set-theme', mode),
  onCommand: (cb) => {
    const listener = (_event, command) => cb(command);
    ipcRenderer.on('desktop:command', listener);
    return () => ipcRenderer.removeListener('desktop:command', listener);
  },
});

// Websites, AI apps and services. Requests are carried out, and limited, by the main process.
const ask = async (name, ...args) => {
  const r = await ipcRenderer.invoke(name, ...args);
  if (r.error) throw new Error(r.error);
  return r.value;
};
const listen = (name) => (cb) => {
  const listener = (_event, value) => cb(value);
  ipcRenderer.on(name, listener);
  return () => ipcRenderer.removeListener(name, listener);
};
contextBridge.exposeInMainWorld('connections', {
  checkSite: (address, maxPages) => ask('web:check', address, maxPages),
  stopSite: () => ask('web:stop'),
  siteImage: (url, allowPrivate) => ask('web:image', url, allowPrivate),
  onSiteProgress: listen('web:progress'),
  onFilesChanged: listen('desktop:files-changed'),
  getAccess: () => ask('ai-access:get'),
  setAccess: (change) => ask('ai-access:set', change),
  addFolder: () => ask('ai-access:add-folder'),
  removeFolder: (folder) => ask('ai-access:remove-folder', folder),
  sharePrefs: (prefs) => ask('ai-access:prefs', prefs),
  listServices: () => ask('services:list'),
  addService: (service) => ask('services:add', service),
  removeService: (id) => ask('services:remove', id),
  connectService: (id) => ask('services:connect', id),
  disconnectService: (id) => ask('services:disconnect', id),
  callService: (callId, id, tool, args) => ask('services:call', callId, id, tool, args),
  cancelCall: (callId) => ask('services:cancel', callId),
});
