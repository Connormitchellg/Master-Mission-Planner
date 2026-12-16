/* Bridge between the planner page and the app's data file. */
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('planner', {
  load: () => ipcRenderer.invoke('state:load'),
  save: (json, reason) => ipcRenderer.invoke('state:save', json, reason),
  saveSync: json => ipcRenderer.sendSync('state:save-sync', json),
});
