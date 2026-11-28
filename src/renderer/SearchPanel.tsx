import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { unwrap, type Snapshot } from '../core/api'
import type { Template } from '../core/model'
import { searchTemplates } from '../core/search'
import { definitions, renderTemplate } from '../core/variables'
import { Icon } from './icons'

export function SearchPanel({ data, fail }: { data: Snapshot; fail: (error: unknown) => void }) {
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)
  const [previewId, setPreviewId] = useState<string>()
  const [values, setValues] = useState<Record<string, string>>({})
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const results = searchTemplates(data.library, query).slice(0, 100)
  const selected = results[Math.min(index, Math.max(0, results.length - 1))]
  const template = data.library.templates.find((item) => item.id === previewId)
  const rendered = template ? renderTemplate(template, values) : null
  useEffect(() => { input.current?.focus() }, [])
  useEffect(() => { document.getElementById(`result-${selected?.id}`)?.scrollIntoView({ block: 'nearest' }) }, [selected?.id])
  const close = () => void unwrap(window.phrasedock.hide()).catch(fail)
  const copy = async (item: Template) => {
    if (busy) return
    setBusy(true)
    setError('')
    try { await unwrap(window.phrasedock.copy(item.id, Object.entries(values))) }
    catch (error) { setError(error instanceof Error ? error.message : String(error)) }
    finally { setBusy(false) }
  }
  const choose = (item: Template) => {
    const variables = definitions(item.body, item.variables)
    if (!variables.length) { void copy(item); return }
    setValues(Object.fromEntries(variables.map((variable) => [variable.name, variable.defaultValue])))
    setPreviewId(item.id)
  }
  const keyboard = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return
    if (event.key === 'Enter' && event.repeat) { event.preventDefault(); return }
    if (event.key === 'Escape') { event.preventDefault(); close() }
    if (template) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      setIndex((index) => (index + (event.key === 'ArrowDown' ? 1 : -1) + Math.max(1, results.length)) % Math.max(1, results.length))
    }
    if (event.key === 'Enter' && event.target === input.current && selected) { event.preventDefault(); choose(selected) }
  }
  return <div className="quick-panel" onKeyDown={keyboard}>
    <div className="quick-top"><div className="mini-brand"><Icon name="reply" />PhraseDock</div><button className="icon-button" aria-label="Close search" onClick={close}><Icon name="close" /></button></div>
    {template && rendered ? <form className="variable-preview" onSubmit={(event) => { event.preventDefault(); void copy(template) }}>
      <button type="button" className="text-button" onClick={() => { setPreviewId(undefined); setError(''); requestAnimationFrame(() => input.current?.focus()) }}>← Back to search</button>
      <h1>{template.name}</h1><p className="muted">Fill in the details. Preview before you copy.</p>
      <div className="variable-fields">{rendered.variables.map((variable, index) => <label key={variable.name}>{variable.name}{variable.required ? <span className="required">Required</span> : <span className="muted">Optional</span>}
        <input autoFocus={index === 0} value={values[variable.name] ?? ''} aria-invalid={!!error && rendered.missing.includes(variable.name)} onChange={(event) => setValues({ ...values, [variable.name]: event.target.value })} />
      </label>)}</div>
      <div className="preview-label">TEXT PREVIEW</div><pre className="text-preview">{rendered.text}</pre>
      {error ? <p className="field-error" role="alert">{error}</p> : null}
      <div className="preview-actions"><span className="muted">Your clipboard changes only when you copy.</span><button className="primary" disabled={busy} type="submit"><Icon name="copy" />Copy reply<kbd>↵</kbd></button></div>
    </form> : <>
      <div className="quick-search"><Icon name="search" size={23} /><input ref={input} aria-label="Search replies" placeholder="Find the right words…" value={query} onChange={(event) => { setQuery(event.target.value); setIndex(0) }} autoComplete="off" spellCheck={false} /><kbd>esc</kbd></div>
      <div className="results-caption">{query ? `${results.length} matching replies` : 'Favorites & recent replies'}</div>
      <div className="quick-results" role="listbox" aria-label="Replies">{results.map((item) => <button id={`result-${item.id}`} key={item.id} role="option" aria-selected={item.id === selected?.id} className={`quick-result ${item.id === selected?.id ? 'selected' : ''}`} onClick={() => choose(item)}>
        <span className="result-icon"><Icon name={item.favorite ? 'star' : 'reply'} size={19} /></span>
        <span className="result-content"><strong>{item.name}</strong><span>{item.body.replace(/\n/gu, ' ')}</span></span>
        {item.shortcut ? <code>{item.shortcut}</code> : null}<Icon name="arrow" size={17} />
      </button>)}
        {!results.length ? <div className="empty"><Icon name="search" size={30} /><h2>No replies found</h2><p>Try a name, shortcut, category, or phrase.</p></div> : null}
      </div>
      {error ? <p className="field-error" role="alert">{error}</p> : null}
      <footer className="quick-footer"><span><kbd>↑</kbd><kbd>↓</kbd> navigate <kbd>↵</kbd> select</span><button className="text-button" onClick={() => { close(); void unwrap(window.phrasedock.open('library')).catch(fail) }}>Manage templates<Icon name="arrow" size={15} /></button></footer>
    </>}
  </div>
}
