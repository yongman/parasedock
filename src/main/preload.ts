import { contextBridge, ipcRenderer } from 'electron'
import type { DesktopApi, Snapshot, View } from '../core/api'

const api: DesktopApi = {
  snapshot: () => ipcRenderer.invoke('library:snapshot'),
  command: (command) => ipcRenderer.invoke('library:command', command),
  copy: (id, values) => ipcRenderer.invoke('library:copy', id, values),
  hide: () => ipcRenderer.invoke('window:hide'),
  open: (view) => ipcRenderer.invoke('window:open', view),
  previewImport: () => ipcRenderer.invoke('transfer:preview'),
  applyImport: (token, strategy, mode) => ipcRenderer.invoke('transfer:apply', token, strategy, mode),
  exportBackup: () => ipcRenderer.invoke('transfer:export'),
  onChanged: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent, snapshot: Snapshot) => callback(snapshot)
    ipcRenderer.on('library:changed', handler)
    return () => ipcRenderer.removeListener('library:changed', handler)
  },
  onOpen: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent, view: View) => callback(view)
    ipcRenderer.on('window:opened', handler)
    return () => ipcRenderer.removeListener('window:opened', handler)
  },
}
contextBridge.exposeInMainWorld('parasedock', api)
