import { useMemo, useState } from 'react'
import { unwrap, type Preview, type Snapshot } from '../core/api'
import { planImport, type ConflictStrategy } from '../core/imports'
import type { Actions } from './App'
import { Icon } from './icons'

const MAX_VISIBLE_ISSUES = 100

export function TransferPanel({ data, setData, actions }: { data: Snapshot; setData: (data: Snapshot) => void; actions: Actions }) {
  const [preview, setPreview] = useState<Preview>()
  const [strategy, setStrategy] = useState<ConflictStrategy>('skip')
  const [mode, setMode] = useState<'merge' | 'restore'>('merge')
  const [confirmed, setConfirmed] = useState(false)
  const [busy, setBusy] = useState(false)
  const plan = useMemo(() => preview && mode === 'merge' ? planImport(data.library, preview, strategy) : undefined, [data.library, preview, strategy, mode])
  const choose = async () => {
    setBusy(true)
    try {
      const result = await unwrap(window.phrasedock.previewImport())
      if (result) { setPreview(result); setMode('merge'); setConfirmed(false) }
    } catch (error) { actions.fail(error) }
    finally { setBusy(false) }
  }
  const apply = async () => {
    if (!preview || plan?.error) return
    setBusy(true)
    try {
      setData(await unwrap(window.phrasedock.applyImport(preview.token, strategy, mode)))
      setPreview(undefined)
      actions.notice(mode === 'restore' ? 'Backup restored, including categories, variables, favorites, history, and settings.' : 'Valid templates imported. Your library is saved.')
    } catch (error) { actions.fail(error) }
    finally { setBusy(false) }
  }
  return <section className="transfer-page"><header className="page-header"><div><h1>Take your words with you</h1><p>Local files. Simple backups. No account required.</p></div></header>
    <div className="transfer-options"><div><Icon name="transfer" size={27} /><h2>Import templates</h2><p>Preview a JSON backup or CSV before changing your library. Files up to 5 MiB.</p><button className="primary" disabled={busy} onClick={() => void choose()}>Choose a file</button></div><div><Icon name="copy" size={27} /><h2>Back up your library</h2><p>Save all {data.library.templates.length} templates, categories, variables, favorites, recent use, and settings as JSON.</p><button className="secondary" disabled={busy} onClick={() => {
      setBusy(true); void unwrap(window.phrasedock.exportBackup()).then((saved) => { if (saved) actions.notice('Complete JSON backup exported.') }).catch(actions.fail).finally(() => setBusy(false))
    }}>Export JSON backup</button></div></div>
    {preview ? <div className="import-preview"><h2>Review: {preview.filename}</h2><div className="import-summary"><span><strong>{preview.rows.length}</strong> valid templates</span><span><strong>{preview.issues.length}</strong> problem rows</span><span><strong>{preview.conflicts.length}</strong> name conflicts</span></div>
      {plan ? <p className={plan.error ? 'field-error' : 'muted'} role={plan.error ? 'alert' : 'status'}>{plan.error ?? `Your library will contain ${plan.templateCount.toLocaleString('en-US')} templates after import.`}</p> : null}
      {preview.issues.length ? <div className="import-issues" role="status"><h3>Rows that will be skipped</h3>{preview.issues.slice(0, MAX_VISIBLE_ISSUES).map((issue, index) => <p key={index}><strong>Line {issue.line}:</strong> {issue.reason}</p>)}
        {preview.issues.length > MAX_VISIBLE_ISSUES ? <p>Showing {MAX_VISIBLE_ISSUES} of {preview.issues.length} problem rows. All problem rows will be skipped.</p> : null}
      </div> : null}
      <div className="import-rows"><table><thead><tr><th>{preview.backup ? 'Item' : 'Line'}</th><th>Template</th><th>Category</th><th>Conflict</th></tr></thead><tbody>{preview.rows.slice(0, 100).map((row) => <tr key={`${row.line}-${row.template.id}`}><td>{row.line}</td><td>{row.template.name}</td><td>{row.category ?? 'Uncategorized'}</td><td>{preview.conflicts.includes(row.template.name) ? 'Same name' : '—'}</td></tr>)}</tbody></table>{preview.rows.length > 100 ? <p className="muted">Showing 100 of {preview.rows.length} valid templates.</p> : null}</div>
      <div className="import-controls"><label>Import behavior<select value={mode} onChange={(event) => { setMode(event.target.value as 'merge' | 'restore'); setConfirmed(false) }}><option value="merge">Merge templates into this library</option>{preview.backup ? <option value="restore">Restore entire JSON backup</option> : null}</select></label>
        {mode === 'merge' ? <label>When names conflict<select value={strategy} onChange={(event) => setStrategy(event.target.value as ConflictStrategy)}><option value="skip">Skip existing templates</option><option value="keepBoth">Keep both with a new name</option><option value="replace">Replace existing templates</option></select></label> : <label className="checkbox"><input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />Replace my entire library and settings with this backup. This cannot be undone.</label>}
      </div>
      <div className="form-actions"><button className="secondary" onClick={() => setPreview(undefined)}>Cancel import</button><button className="primary" disabled={busy || !!plan?.error || (!preview.rows.length && mode === 'merge') || (mode === 'restore' && !confirmed)} onClick={() => void apply()}>{mode === 'restore' ? 'Restore backup' : 'Import valid templates'}</button></div>
    </div> : <div className="csv-help"><h2>Bringing a spreadsheet?</h2><p>Save it as UTF-8 CSV with <code>name</code> and <code>body</code> columns. Optional columns: <code>shortcut</code>, <code>category</code>, <code>favorite</code>, <code>variables</code>. Quote fields containing commas or line breaks. The variables column accepts a JSON array of name, defaultValue, and required definitions.</p></div>}
  </section>
}
