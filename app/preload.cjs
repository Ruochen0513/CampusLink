const { contextBridge, ipcRenderer, webUtils } = require('electron')
contextBridge.exposeInMainWorld('campus', {
  invoke: (method, arg) => ipcRenderer.invoke('campus', method, arg),
  paths: (files) => files.map((file) => webUtils.getPathForFile(file)).filter(Boolean),
})
