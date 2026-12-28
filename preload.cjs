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
