const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('lyricStageMac', {
  exit: () => ipcRenderer.send('lyricstage:exit'),
  getConfig: () => ipcRenderer.invoke('lyricstage:get-config'),
  saveConfig: (next) => ipcRenderer.invoke('lyricstage:save-config', next),
  chooseMode: (mode, remember) => ipcRenderer.send('lyricstage:choose-mode', { mode, remember }),
  openScanner: () => ipcRenderer.send('lyricstage:open-scanner'),
  openChooser: () => ipcRenderer.send('lyricstage:open-chooser'),
  openSpotifyLogin: () => ipcRenderer.send('lyricstage:open-spotify-login'),
});
