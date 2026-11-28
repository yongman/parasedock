import { useEffect, useRef, useState } from 'react'
import { newId, type Category } from '../core/model'
import type { Actions } from './App'
import { Icon } from './icons'

function CategoryRow({ category, actions }: { category: Category; actions: Actions }) {
  const [name, setName] = useState(category.name)
  const [confirm, setConfirm] = useState(false)
  return <div className="category-edit-row"><form onSubmit={(event) => { event.preventDefault(); void actions.run({ type: 'saveCategory', category: { ...category, name } }).then(() => actions.notice('Category updated.')).catch(actions.fail) }}>
    <input aria-label={`Rename ${category.name}`} required maxLength={120} value={name} onChange={(event) => setName(event.target.value)} /><button className="secondary" type="submit">Rename</button>
  </form><button className="icon-button danger" aria-label={`Delete ${category.name}`} onClick={() => setConfirm(true)}><Icon name="trash" /></button>
    {confirm ? <div className="inline-confirm">Templates will become uncategorized.<button className="text-button danger" onClick={() => void actions.run({ type: 'deleteCategory', id: category.id }).catch(actions.fail)}>Delete category</button><button className="text-button" onClick={() => setConfirm(false)}>Keep</button></div> : null}
  </div>
}

export function Categories({ categories, actions, close }: { categories: Category[]; actions: Actions; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const [name, setName] = useState('')
  useEffect(() => { ref.current?.showModal() }, [])
  return <dialog ref={ref} className="modal" onCancel={close}><header className="detail-heading"><h2>Manage categories</h2><button className="icon-button" aria-label="Close categories" onClick={close}><Icon name="close" /></button></header><p className="muted">Organize replies around the way you work.</p>
    {categories.map((category) => <CategoryRow key={category.id} category={category} actions={actions} />)}
    <form className="category-new" onSubmit={(event) => { event.preventDefault(); void actions.run({ type: 'saveCategory', category: { id: newId(), name } }).then(() => setName('')).catch(actions.fail) }}>
      <input aria-label="New category" placeholder="New category name" required maxLength={120} value={name} onChange={(event) => setName(event.target.value)} /><button className="primary" type="submit">Add category</button>
    </form>
  </dialog>
}
