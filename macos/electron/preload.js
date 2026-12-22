const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('lyricStageMac', {
  exit: () => ipcRenderer.send('lyricstage:exit'),
  getConfig: () => ipcRenderer.invoke('lyricstage:get-config'),
  saveConfig: (next) => ipcRenderer.invoke('lyricstage:save-config', next),
});
