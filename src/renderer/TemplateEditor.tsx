import { useState, type FormEvent } from 'react'
import type { Category, Template } from '../core/model'
import { definitions } from '../core/variables'
import type { Actions } from './App'
import { Icon } from './icons'

export function TemplateEditor({ template, categories, actions, done }: { template: Template; categories: Category[]; actions: Actions; done: () => void }) {
  const [draft, setDraft] = useState(template)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const variables = definitions(draft.body, draft.variables)
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (saving) return
    setSaving(true)
    try {
      await actions.run({ type: 'saveTemplate', template: { ...draft, variables } })
      actions.notice('Template saved on this device.')
      done()
    } catch (error) { setError(error instanceof Error ? error.message : String(error)) }
    finally { setSaving(false) }
  }
  return <form className="editor" onSubmit={(event) => void submit(event)}>
    <header className="detail-heading"><h2>Edit template</h2><button className="icon-button" type="button" aria-label="Close editor" onClick={done}><Icon name="close" /></button></header>
    <label>Name<input required maxLength={120} autoFocus value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} /></label>
    <div className="form-row"><label>Shortcut<input maxLength={80} placeholder="e.g. delivery" value={draft.shortcut} onChange={(event) => setDraft({ ...draft, shortcut: event.target.value })} /></label><label>Category<select value={draft.categoryId ?? ''} onChange={(event) => setDraft({ ...draft, categoryId: event.target.value || null })}><option value="">Uncategorized</option>{categories.map((category) => <option value={category.id} key={category.id}>{category.name}</option>)}</select></label></div>
    <label>Reply text<textarea required maxLength={100_000} rows={8} value={draft.body} onChange={(event) => setDraft({ ...draft, body: event.target.value, variables: definitions(event.target.value, draft.variables) })} /></label>
    <p className="muted help">Use {'{{name}}'} for a variable. Repeated names share one value.</p>
    {variables.length ? <fieldset><legend>Variables</legend>{variables.map((variable) => <div className="variable-config" key={variable.name}><strong>{variable.name}</strong><label>Default value<input value={variable.defaultValue} maxLength={20_000} onChange={(event) => setDraft({ ...draft, variables: variables.map((item) => item.name === variable.name ? { ...item, defaultValue: event.target.value } : item) })} /></label><label className="checkbox"><input type="checkbox" checked={variable.required} onChange={(event) => setDraft({ ...draft, variables: variables.map((item) => item.name === variable.name ? { ...item, required: event.target.checked } : item) })} />Required</label></div>)}</fieldset> : null}
    <label className="checkbox"><input type="checkbox" checked={draft.favorite} onChange={(event) => setDraft({ ...draft, favorite: event.target.checked })} />Add to favorites</label>
    {error ? <p className="field-error" role="alert">{error}</p> : null}
    <div className="form-actions"><button type="button" className="secondary" onClick={done}>Cancel</button><button className="primary" type="submit" disabled={saving}><Icon name="check" />Save template</button></div>
  </form>
}
