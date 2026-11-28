import { useCallback, useEffect, useState } from 'react'
import type { Command } from '../core/commands'
import { unwrap, type Snapshot, type View } from '../core/api'
import { Icon } from './icons'
import { SearchPanel } from './SearchPanel'
import { LibraryPanel } from './LibraryPanel'
import { SettingsPanel } from './SettingsPanel'
import { TransferPanel } from './TransferPanel'

export type Actions = {
  run: (command: Command) => Promise<void>
  notice: (text: string) => void
  fail: (error: unknown) => void
}

export function App() {
  const search = new URLSearchParams(location.search).get('view') === 'search'
  const [view, setView] = useState<View>(search ? 'search' : 'library')
  const [data, setData] = useState<Snapshot>()
  const [message, setMessage] = useState<{ text: string; error: boolean }>()
  const [opened, setOpened] = useState(0)
  const fail = useCallback((error: unknown) => setMessage({ text: error instanceof Error ? error.message : String(error), error: true }), [])
  const notice = useCallback((text: string) => setMessage({ text, error: false }), [])
  useEffect(() => {
    if (!window.phrasedock) { fail(new Error('Open PhraseDock in the desktop app.')); return }
    const offChanged = window.phrasedock.onChanged(setData)
    const offOpen = window.phrasedock.onOpen((next) => { setView(next); setMessage(undefined); setOpened((value) => value + 1) })
    void unwrap(window.phrasedock.snapshot()).then(setData).catch(fail)
    return () => { offChanged(); offOpen() }
  }, [fail])
  const run = useCallback(async (command: Command) => {
    setData(await unwrap(window.phrasedock.command(command)))
  }, [])
  const actions: Actions = { run, fail, notice }
  if (!data) return <div className="loading" role="status">{message?.text ?? 'Opening your local library…'}</div>
  if (search) return <SearchPanel key={opened} data={data} fail={fail} />
  return <div className="app-shell">
    <aside className="sidebar">
      <div className="brand"><span className="brand-mark"><Icon name="reply" size={24} /></span><strong>PhraseDock</strong></div>
      <button className="search-launch" onClick={() => void unwrap(window.phrasedock.open('search')).catch(fail)}><Icon name="search" />Quick search <kbd>{data.library.settings.hotkey.replace('Command', '⌘').replace('Control', 'Ctrl').replace('Shift', '⇧').replaceAll('+', ' ')}</kbd></button>
      <nav aria-label="Main navigation">
        <button className={view === 'library' ? 'nav-item active' : 'nav-item'} onClick={() => setView('library')}><Icon name="library" />Templates<span className="count">{data.library.templates.length}</span></button>
        <button className={view === 'transfer' ? 'nav-item active' : 'nav-item'} onClick={() => setView('transfer')}><Icon name="transfer" />Import & backup</button>
        <button className={view === 'settings' ? 'nav-item active' : 'nav-item'} onClick={() => setView('settings')}><Icon name="settings" />Settings</button>
      </nav>
      <div className="sidebar-bottom"><Icon name="lock" size={16} /><div><strong>Yours. On this device.</strong><span>No account. No cloud. Always offline.</span></div></div>
    </aside>
    <main className="workspace">
      {data.status.hotkeyError ? <div className="banner error" role="alert">{data.status.hotkeyError}</div> : null}
      {message ? <div className={`banner ${message.error ? 'error' : 'success'}`} role={message.error ? 'alert' : 'status'}>{message.text}<button aria-label="Dismiss message" onClick={() => setMessage(undefined)}><Icon name="close" size={16} /></button></div> : null}
      {view === 'library' ? <LibraryPanel data={data} actions={actions} /> : null}
      {view === 'settings' ? <SettingsPanel data={data} actions={actions} /> : null}
      {view === 'transfer' ? <TransferPanel data={data} setData={setData} actions={actions} /> : null}
    </main>
  </div>
}
