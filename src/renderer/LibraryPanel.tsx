import { useDeferredValue, useState } from 'react'
import type { Snapshot } from '../core/api'
import { newId, type Template } from '../core/model'
import { searchTemplates } from '../core/search'
import { variableNames } from '../core/variables'
import type { Actions } from './App'
import { Icon } from './icons'
import { TemplateEditor } from './TemplateEditor'
import { Categories } from './Categories'

export function LibraryPanel({ data, actions }: { data: Snapshot; actions: Actions }) {
  const [query, setQuery] = useState('')
  const deferredQuery = useDeferredValue(query)
  const [filter, setFilter] = useState('all')
  const [selectedId, setSelectedId] = useState<string>()
  const [editing, setEditing] = useState<Template>()
  const [categoriesOpen, setCategoriesOpen] = useState(false)
  const { library } = data
  const results = searchTemplates(library, deferredQuery).filter((template) => filter === 'all' || (filter === 'favorites' && template.favorite) || (filter === 'recent' && template.lastUsedAt) || template.categoryId === filter)
  const selected = library.templates.find((template) => template.id === selectedId) ?? results[0]
  const add = () => setEditing({ id: newId(), name: '', body: '', shortcut: '', categoryId: null, favorite: false, lastUsedAt: null, variables: [] })
  return <section className="library-page">
    <header className="page-header"><div><h1>Your reply library</h1><p>Good words, ready when you need them.</p></div><button className="primary" onClick={add}><Icon name="plus" />New template</button></header>
    <div className="library-toolbar"><div className="filter-search"><Icon name="search" /><input aria-label="Search templates" placeholder="Search your templates…" value={query} onChange={(event) => setQuery(event.target.value)} /></div><button className="secondary" onClick={() => setCategoriesOpen(true)}><Icon name="folder" />Categories</button></div>
    <div className="filter-tabs" aria-label="Filter templates">
      {([{ id: 'all', label: 'All templates' }, { id: 'favorites', label: 'Favorites' }, { id: 'recent', label: 'Recently used' }]).map((item) => <button key={item.id} aria-pressed={filter === item.id} className={filter === item.id ? 'active' : ''} onClick={() => setFilter(item.id)}>{item.label}</button>)}
      <select aria-label="Filter by category" value={library.categories.some((category) => category.id === filter) ? filter : ''} onChange={(event) => setFilter(event.target.value || 'all')}><option value="">All categories</option>{library.categories.map((category) => <option value={category.id} key={category.id}>{category.name}</option>)}</select>
    </div>
    <div className="library-columns">
      <div className="template-list"><div className="list-label">{results.length} {results.length === 1 ? 'TEMPLATE' : 'TEMPLATES'}</div>
        {results.slice(0, 200).map((template) => <button className={`template-row ${selected?.id === template.id ? 'selected' : ''}`} key={template.id} onClick={() => { setSelectedId(template.id); setEditing(undefined) }}>
          <span className="row-title"><strong>{template.name}</strong>{template.favorite ? <Icon name="star" size={15} filled /> : null}</span>
          <span className="row-excerpt">{template.body.replace(/\n/gu, ' ')}</span>
          <span className="row-meta"><span>{library.categories.find((category) => category.id === template.categoryId)?.name ?? 'Uncategorized'}</span>{template.shortcut ? <code>{template.shortcut}</code> : null}</span>
        </button>)}
        {!results.length ? <div className="empty"><Icon name="library" size={30} /><h2>No templates here</h2><p>Create a reply or try another search.</p><button className="secondary" onClick={add}>Create a template</button></div> : null}
        {results.length > 200 ? <p className="muted">Showing the first 200. Search to narrow your results.</p> : null}
      </div>
      <div className="detail-pane">
        {editing ? <TemplateEditor key={editing.id} template={editing} categories={library.categories} actions={actions} done={() => { setSelectedId(editing.id); setEditing(undefined) }} /> : selected ? <TemplateDetail template={selected} data={data} actions={actions} edit={() => setEditing(selected)} /> : <div className="empty detail-empty"><Icon name="reply" size={40} /><h2>A little less typing.</h2><p>Keep your best replies in one quiet place.</p></div>}
      </div>
    </div>
    {data.status.canUndo ? <div className="undo-bar" role="status"><span>Template deleted.</span><button className="text-button" onClick={() => void actions.run({ type: 'undoDelete' }).then(() => actions.notice('Template restored.')).catch(actions.fail)}>Undo delete</button></div> : null}
    {categoriesOpen ? <Categories categories={library.categories} actions={actions} close={() => setCategoriesOpen(false)} /> : null}
  </section>
}

function TemplateDetail({ template, data, actions, edit }: { template: Template; data: Snapshot; actions: Actions; edit: () => void }) {
  const variables = variableNames(template.body)
  return <article className="template-detail">
    <div className="detail-meta"><span><Icon name="folder" size={15} />{data.library.categories.find((category) => category.id === template.categoryId)?.name ?? 'Uncategorized'}</span><button className={`icon-button ${template.favorite ? 'is-favorite' : ''}`} aria-label={template.favorite ? 'Remove from favorites' : 'Add to favorites'} onClick={() => void actions.run({ type: 'favorite', id: template.id }).catch(actions.fail)}><Icon name="star" filled={template.favorite} /></button></div>
    <h2>{template.name}</h2><div className="detail-subline">{template.shortcut ? <code>{template.shortcut}</code> : null}<span>{variables.length ? `${variables.length} ${variables.length === 1 ? 'variable' : 'variables'}` : 'Ready to copy'}</span></div>
    <div className="preview-label">REPLY TEXT</div><pre className="detail-body">{template.body}</pre>
    {variables.length ? <div className="variable-note"><Icon name="edit" size={16} /><span>{variables.join(' · ')}<small>Fill in these details in quick search before copying.</small></span></div> : null}
    <div className="detail-actions"><button className="secondary" onClick={edit}><Icon name="edit" />Edit template</button><button className="icon-button" aria-label="Duplicate template" onClick={() => void actions.run({ type: 'duplicate', id: template.id }).then(() => actions.notice('Template duplicated.')).catch(actions.fail)}><Icon name="copy" /></button><button className="icon-button danger" aria-label="Delete template" onClick={() => void actions.run({ type: 'deleteTemplate', id: template.id }).catch(actions.fail)}><Icon name="trash" /></button></div>
    <p className="detail-date">{template.lastUsedAt ? `Last used ${new Date(template.lastUsedAt).toLocaleString()}` : 'Not used yet. Find this reply in quick search.'}</p>
  </article>
}
