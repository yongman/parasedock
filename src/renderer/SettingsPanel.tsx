import { useState } from 'react'
import type { Snapshot } from '../core/api'
import { defaultHotkey } from '../core/model'
import type { Actions } from './App'
import { Icon } from './icons'

export function SettingsPanel({ data, actions }: { data: Snapshot; actions: Actions }) {
  const [hotkey, setHotkey] = useState(data.library.settings.hotkey)
  const [closeOnBlur, setCloseOnBlur] = useState(data.library.settings.closeOnBlur)
  const [saving, setSaving] = useState(false)
  return <section className="settings-page"><header className="page-header"><div><h1>Make it yours</h1><p>A small tool that fits into your day.</p></div></header>
    <form className="settings-form" onSubmit={(event) => {
      event.preventDefault(); setSaving(true)
      void actions.run({ type: 'settings', settings: { hotkey, closeOnBlur } }).then(() => actions.notice('Settings saved.')).catch(actions.fail).finally(() => setSaving(false))
    }}>
      <h2>Quick search</h2><p className="muted">Open your replies from any desktop application.</p>
      <label>Global keyboard shortcut<input required maxLength={120} value={hotkey} onChange={(event) => setHotkey(event.target.value)} /></label>
      <p className="muted help">Use Electron accelerator names, such as {defaultHotkey(data.status.platform)} or Alt+Shift+R. Your previous shortcut stays active if this one is unavailable.</p>
      <div className="shortcut-status"><Icon name={data.status.activeHotkey ? 'check' : 'close'} size={17} />{data.status.activeHotkey ? `Active: ${data.status.activeHotkey}` : 'Shortcut unavailable. Open search from the tray / menu bar.'}</div>
      <label className="checkbox"><input type="checkbox" checked={closeOnBlur} onChange={(event) => setCloseOnBlur(event.target.checked)} />Close quick search when it loses focus</label>
      <button className="primary" type="submit" disabled={saving}>Save settings</button>
    </form>
    <div className="privacy-block"><Icon name="lock" size={26} /><div><h2>Private by design</h2><p>Your templates and preferences stay in a local file on this device. ParaseDock does not read chat history, record your typing, contact an AI service, or send telemetry. You choose when to copy and paste.</p><p className="muted">Closing a window keeps ParaseDock in the tray / menu bar. Use its Quit command to exit.</p></div></div>
  </section>
}
