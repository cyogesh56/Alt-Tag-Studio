const { contextBridge, ipcRenderer } = require('electron');

// Narrow bridge: the renderer can only read/write its own encrypted API keys.
contextBridge.exposeInMainWorld('secureKeys', {
  isAvailable: () => ipcRenderer.invoke('secure-keys:available'),
  get: () => ipcRenderer.invoke('secure-keys:get'),
  set: (keys) => ipcRenderer.invoke('secure-keys:set', keys),
});
