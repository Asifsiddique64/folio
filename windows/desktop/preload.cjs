const { contextBridge, ipcRenderer, webUtils } = require('electron')

// Explorer can send PDF bytes to the reader. The reader has no filesystem API.
contextBridge.exposeInMainWorld('folio', {
  ubuntu: process.argv.includes('--ubuntu'),
  sourcePath(file) {
    return webUtils.getPathForFile(file)
  },
  async library(action, args) {
    const result = await ipcRenderer.invoke('library', action, args)
    if (result.error) throw new Error(result.error)
    return result.value
  },
  onProgress(callback) {
    const deliver = (_event, done, total) => callback(done, total)
    ipcRenderer.on('library-progress', deliver)
    return () => ipcRenderer.removeListener('library-progress', deliver)
  },
  onNotice(callback) {
    const deliver = (_event, text) => callback(text)
    ipcRenderer.on('library-notice', deliver)
    return () => ipcRenderer.removeListener('library-notice', deliver)
  },
  narrate: (request) => ipcRenderer.invoke('narrate', request),
  startup: () => ipcRenderer.invoke('ready-for-paper'),
  onPaper(callback) {
    const deliver = (_event, file) => callback(file)
    ipcRenderer.on('paper', deliver)
    return () => ipcRenderer.removeListener('paper', deliver)
  },
})
