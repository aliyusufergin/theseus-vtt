// The start page's only way to the app. Table pages get this object too but the app ignores
// their calls (main.ts checks the sender is the start page).
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('theseusApp', {
  openTable: () => ipcRenderer.invoke('open-table'),
  join: link => ipcRenderer.invoke('join', link),
  info: () => ipcRenderer.invoke('info'),
});
