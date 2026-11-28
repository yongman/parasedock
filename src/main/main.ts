import { app, BrowserWindow, clipboard, dialog, globalShortcut, ipcMain, Menu, nativeImage, session, Tray } from 'electron'
import type { IpcMainInvokeEvent } from 'electron'
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { z } from 'zod'
import { commandSchema, applyCommand, type UndoEntry } from '../core/commands'
import { exportBackup, mergeImport, previewImport, type ImportReport } from '../core/imports'
import { MAX_FILE_BYTES, type Library } from '../core/model'
import type { Result, Snapshot, View } from '../core/api'
import { LibraryStore } from './store'
import { HotkeyController } from './hotkey'
import { confirmCopy, parseCopyValues } from './copy'
import { hideSearchWindow } from './windows'

// Keep the original profile directory independently of the displayed product name.
const dataDir = process.env.PHRASEDOCK_DATA_DIR ?? process.env.PARASEDOCK_DATA_DIR ?? join(app.getPath('appData'), 'ParaseDock')
mkdirSync(dataDir, { recursive: true, mode: 0o700 })
app.setPath('userData', dataDir)
app.setPath('sessionData', dataDir)
const devUrl = !app.isPackaged ? (process.env.PHRASEDOCK_DEV_URL ?? process.env.PARASEDOCK_DEV_URL) : undefined
if (devUrl && devUrl !== 'http://127.0.0.1:5173') throw new Error('Only the local development origin is allowed.')
const indexPath = join(__dirname, '../dist/index.html')
const allowedDocument = devUrl ?? pathToFileURL(indexPath).href
let searchWindow: BrowserWindow
let managerWindow: BrowserWindow
let tray: Tray
let store: LibraryStore
let hotkeys: HotkeyController
let undo: UndoEntry[] = []
let quitting = false
let dialogOpen = false
let copyInProgress = false
const previews = new Map<string, { report: ImportReport; base: string }>()

function snapshot(): Snapshot {
  return {
    library: store.read(),
    status: { activeHotkey: hotkeys.active, hotkeyError: hotkeys.error, canUndo: undo.length > 0, platform: process.platform },
  }
}

function broadcast() {
  for (const window of [searchWindow, managerWindow]) {
    if (window && !window.isDestroyed()) window.webContents.send('library:changed', snapshot())
  }
}

function hideSearch(reason: 'blur' | 'dismiss' = 'dismiss') {
  hideSearchWindow(reason, {
    platform: process.platform, search: searchWindow, manager: managerWindow, hideApp: () => app.hide(),
  })
}

function open(view: View) {
  const target = view === 'search' ? searchWindow : managerWindow
  if (view === 'search' && target.isVisible()) { hideSearch(); return }
  const display = () => {
    target.webContents.send('window:opened', view)
    if (target.isMinimized()) target.restore()
    target.show()
    target.focus()
  }
  if (target.webContents.isLoadingMainFrame()) target.webContents.once('did-finish-load', display)
  else display()
}

function checkSender(event: IpcMainInvokeEvent, managerOnly = false) {
  const owner = BrowserWindow.fromWebContents(event.sender)
  if (!owner || (owner !== searchWindow && owner !== managerWindow) || (managerOnly && owner !== managerWindow)) {
    throw new Error('This window cannot perform that action.')
  }
  const frame = event.senderFrame
  if (!frame || frame !== event.sender.mainFrame) throw new Error('Untrusted frame.')
  const url = new URL(frame.url)
  const expected = new URL(allowedDocument)
  if (url.protocol !== expected.protocol || url.host !== expected.host || url.pathname !== expected.pathname) {
    throw new Error('Untrusted document.')
  }
}

function handle(channel: string, managerOnly: boolean, callback: (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown) {
  ipcMain.handle(channel, async (event, ...args): Promise<Result<unknown>> => {
    try {
      checkSender(event, managerOnly)
      return { ok: true, value: await callback(event, ...args) }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : 'The action failed.' }
    }
  })
}

function saveWithHotkey(next: Library) {
  try { hotkeys.change(next.settings.hotkey, () => store.save(next)) }
  finally { broadcast() }
}

function configureIpc() {
  handle('library:snapshot', false, () => snapshot())
  handle('library:command', true, (_event, input) => {
    const command = commandSchema.parse(input)
    const next = applyCommand(store.read(), command, undo)
    if (command.type === 'settings') saveWithHotkey(next.state)
    else store.save(next.state)
    undo = next.undo
    broadcast()
    return snapshot()
  })
  handle('library:copy', false, async (_event, id, values) => {
    if (copyInProgress) throw new Error('A reply is already being copied.')
    const templateId = z.string().uuid().parse(id)
    const variables = parseCopyValues(values)
    copyInProgress = true
    try {
      await confirmCopy(store.read(), templateId, variables, {
        save: (state) => { store.save(state); broadcast() },
        writeText: (text) => clipboard.writeText(text),
        hide: () => hideSearch(),
      })
    } finally { copyInProgress = false }
  })
  handle('window:hide', false, (event) => {
    if (event.sender === searchWindow.webContents) hideSearch()
    else managerWindow.hide()
  })
  handle('window:open', false, (_event, view) => {
    open(z.enum(['search', 'library', 'settings', 'transfer']).parse(view))
  })
  handle('transfer:preview', true, async () => {
    if (dialogOpen) throw new Error('A file dialog is already open.')
    dialogOpen = true
    try {
      const selected = await dialog.showOpenDialog(managerWindow, {
        title: 'Preview a backup or CSV', properties: ['openFile'],
        filters: [{ name: 'PhraseDock imports', extensions: ['json', 'csv'] }],
      })
      if (selected.canceled || !selected.filePaths[0]) return null
      const path = selected.filePaths[0]
      const metadata = statSync(path)
      if (!metadata.isFile() || metadata.size > MAX_FILE_BYTES) throw new Error('Choose a regular JSON or CSV file of 5 MiB or smaller.')
      const report = previewImport(readFileSync(path, 'utf8'), path.toLowerCase().endsWith('.csv') ? 'csv' : 'json', store.read())
      const token = crypto.randomUUID()
      previews.clear()
      previews.set(token, { report, base: JSON.stringify(store.read()) })
      return { ...report, token, filename: basename(path) }
    } finally { dialogOpen = false }
  })
  handle('transfer:apply', true, (_event, rawToken, rawStrategy, rawMode) => {
    const token = z.string().uuid().parse(rawToken)
    const strategy = z.enum(['skip', 'keepBoth', 'replace']).parse(rawStrategy)
    const mode = z.enum(['merge', 'restore']).parse(rawMode)
    const pending = previews.get(token)
    if (!pending) throw new Error('Choose a file and preview it again.')
    if (JSON.stringify(store.read()) !== pending.base) throw new Error('The library changed. Preview the file again before importing.')
    if (mode === 'restore') {
      if (!pending.report.backup) throw new Error('Full restore requires a valid JSON backup.')
      const next = structuredClone(pending.report.backup)
      next.settings.hotkey = process.platform === 'darwin'
        ? next.settings.hotkey.replace(/\bControl\b/gu, 'Command')
        : next.settings.hotkey.replace(/\bCommand\b/gu, 'Control')
      saveWithHotkey(next)
    } else {
      if (!pending.report.rows.length) throw new Error('There are no valid templates to import.')
      store.save(mergeImport(store.read(), pending.report, strategy))
    }
    undo = []
    previews.delete(token)
    broadcast()
    return snapshot()
  })
  handle('transfer:export', true, async () => {
    if (dialogOpen) throw new Error('A file dialog is already open.')
    dialogOpen = true
    try {
      const selected = await dialog.showSaveDialog(managerWindow, {
        title: 'Export a complete backup', defaultPath: `phrasedock-${new Date().toISOString().slice(0, 10)}.json`,
        filters: [{ name: 'JSON backup', extensions: ['json'] }],
      })
      if (selected.canceled || !selected.filePath) return false
      writeFileSync(selected.filePath, exportBackup(store.read()), { encoding: 'utf8', mode: 0o600 })
      return true
    } finally { dialogOpen = false }
  })
}

function createWindow(kind: 'search' | 'library') {
  const search = kind === 'search'
  const window = new BrowserWindow({
    width: search ? 730 : 1180, height: search ? 590 : 800,
    minWidth: search ? 560 : 900, minHeight: search ? 420 : 620,
    show: false, frame: !search, resizable: !search,
    title: 'PhraseDock', backgroundColor: '#ffffff', autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true,
      spellcheck: false, webviewTag: false,
    },
  })
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', (event) => event.preventDefault())
  window.webContents.on('will-attach-webview', (event) => event.preventDefault())
  window.on('close', (event) => {
    if (!quitting) { event.preventDefault(); window.hide() }
  })
  if (search) {
    window.setAlwaysOnTop(true, 'floating')
    window.on('blur', () => {
      if (store.read().settings.closeOnBlur) hideSearch('blur')
    })
  }
  if (devUrl) void window.loadURL(`${devUrl}/?view=${kind}`)
  else void window.loadFile(indexPath, { query: { view: kind } })
  return window
}

function trayIcon() {
  // A small monochrome reply mark. macOS treats this bitmap as a template icon.
  const size = 32
  const bitmap = Buffer.alloc(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const outline = x >= 4 && x <= 27 && y >= 5 && y <= 23 && (x < 7 || x > 24 || y < 8 || y > 20)
      const tail = y >= 22 && y <= 28 && x >= 7 && x <= 10 + (28 - y)
      const dash = x >= 10 && x <= 21 && (y === 12 || y === 13 || y === 16 || y === 17)
      if (outline || tail || dash) {
        const offset = (y * size + x) * 4
        bitmap[offset] = process.platform === 'darwin' ? 0 : 166
        bitmap[offset + 1] = process.platform === 'darwin' ? 0 : 110
        bitmap[offset + 2] = process.platform === 'darwin' ? 0 : 38
        bitmap[offset + 3] = 255
      }
    }
  }
  const image = nativeImage.createFromBitmap(bitmap, { width: size, height: size, scaleFactor: 2 })
  image.setTemplateImage(true)
  return image
}

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => { if (managerWindow) open('library') })
  app.whenReady().then(() => {
    try {
      store = new LibraryStore(join(app.getPath('userData'), 'library.json'), process.platform)
      hotkeys = new HotkeyController(globalShortcut, () => open('search'))
      session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
      session.defaultSession.setPermissionCheckHandler(() => false)
      session.defaultSession.webRequest.onBeforeRequest((details, callback) => {
        const url = new URL(details.url)
        const localDev = devUrl && (url.origin === devUrl || (url.protocol === 'ws:' && url.host === '127.0.0.1:5173'))
        callback({ cancel: !(['file:', 'devtools:', 'data:'].includes(url.protocol) || localDev) })
      })
      searchWindow = createWindow('search')
      managerWindow = createWindow('library')
      configureIpc()
      try { hotkeys.change(store.read().settings.hotkey, () => {}) }
      catch { /* The manager and tray remain available when registration fails. */ }
      tray = new Tray(trayIcon())
      tray.setToolTip('PhraseDock — offline quick replies')
      tray.setContextMenu(Menu.buildFromTemplate([
        { label: 'Search replies', click: () => open('search') },
        { label: 'Manage templates', click: () => open('library') },
        { label: 'Settings', click: () => open('settings') },
        { type: 'separator' },
        { label: 'Quit PhraseDock', click: () => app.quit() },
      ]))
      tray.on('double-click', () => open('search'))
      if (process.platform === 'darwin') {
        Menu.setApplicationMenu(Menu.buildFromTemplate([
          { label: 'PhraseDock', submenu: [{ role: 'about' }, { label: 'Search replies', click: () => open('search') }, { role: 'quit' }] },
          { role: 'editMenu' }, { role: 'windowMenu' },
        ]))
      }
      open('library')
    } catch (error) {
      dialog.showErrorBox('PhraseDock could not start', `Your local files have been preserved.\n${error instanceof Error ? error.message : String(error)}`)
      app.quit()
    }
  }).catch((error) => { console.error(error); app.quit() })
  app.on('activate', () => { if (managerWindow) open('library') })
  app.on('before-quit', () => { quitting = true })
  app.on('will-quit', () => globalShortcut.unregisterAll())
  app.on('window-all-closed', () => { /* Keep the tray application alive. */ })
}
