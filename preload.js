const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('cheeprp', {
  getConfig: () => ipcRenderer.invoke('get-config'),
  getNews: () => ipcRenderer.invoke('get-news'),
  getStatus: () => ipcRenderer.invoke('get-status'),
  login: (username) => ipcRenderer.invoke('auth-login', { username }),
  loginSteam: () => ipcRenderer.invoke('auth-steam-login'),
  launchGame: (connectAddress) => ipcRenderer.invoke('launch-game', { connectAddress }),
  openExternal: (url) => ipcRenderer.invoke('open-external', url),
  minimizeWindow: () => ipcRenderer.send('window-minimize'),
  closeWindow: () => ipcRenderer.send('window-close'),
});
