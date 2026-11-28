import { describe, expect, it } from 'vitest'
import { applyCommand } from '../../src/core/commands'
import { initialLibrary, newId, stateSchema, type Template } from '../../src/core/model'
import { searchTemplates } from '../../src/core/search'
import { definitions, renderTemplate, variableNames } from '../../src/core/variables'

const make = (overrides: Partial<Template> = {}): Template => ({
  id: newId(), name: 'Reply', body: 'Hello 👋\n您好', shortcut: '', categoryId: null,
  favorite: false, lastUsedAt: null, variables: [], ...overrides,
})

describe('search', () => {
  it('ranks exact shortcuts and names ahead of prefix, category, and body matches', () => {
    const library = initialLibrary('win32')
    library.categories[0].name = 'hello customers'
    const body = make({ name: 'Body', body: 'say hello' })
    const category = make({ name: 'Category', categoryId: library.categories[0].id })
    const prefix = make({ name: 'Hello there' })
    const exactName = make({ name: 'HELLO' })
    const exactShortcut = make({ name: 'Greeting', shortcut: 'hello' })
    library.templates = [body, category, prefix, exactName, exactShortcut]
    expect(searchTemplates(library, ' hello ').map((item) => item.id)).toEqual([exactName, exactShortcut, prefix, category, body].map((item) => item.id))
  })
  it('shows favorites first, recent use second, and preserves stable order', () => {
    const library = initialLibrary('darwin')
    const unused = make()
    const recent = make({ name: 'Recent', lastUsedAt: '2026-10-03T10:00:00.000Z' })
    const favorite = make({ name: 'Favorite', favorite: true })
    library.templates = [unused, recent, favorite]
    expect(searchTemplates(library, '')).toEqual([favorite, recent, unused])
  })
  it('matches Chinese, emoji, and normalized fullwidth text', () => {
    const library = initialLibrary('darwin')
    library.templates = [make({ name: '地址', body: '上海\nHello 👋', shortcut: 'ABC' })]
    for (const query of ['地址', '上海', '👋', 'ａｂｃ']) expect(searchTemplates(library, query)).toHaveLength(1)
  })
})

describe('variables', () => {
  it('deduplicates repeated Unicode names and applies defaults to every occurrence', () => {
    const template = make({
      body: '{{ 称呼 }}，您好 👋\n{{称呼}}: {{date}}',
      variables: [{ name: '称呼', defaultValue: '朋友', required: true }, { name: 'date', defaultValue: 'Friday', required: false }],
    })
    expect(variableNames(template.body)).toEqual(['称呼', 'date'])
    expect(renderTemplate(template).text).toBe('朋友，您好 👋\n朋友: Friday')
    expect(renderTemplate(template).missing).toEqual([])
    expect(renderTemplate(template, { 称呼: 'Ray' }).text).toBe('Ray，您好 👋\nRay: Friday')
  })
  it('validates empty and whitespace required fields while allowing optional empty values', () => {
    const template = make({ body: '{{name}} {{optional}}', variables: [{ name: 'optional', defaultValue: '', required: false }] })
    expect(renderTemplate(template).missing).toEqual(['name'])
    expect(renderTemplate(template, { name: ' \n ' }).missing).toEqual(['name'])
    expect(renderTemplate(template, { name: '$& {{not recursive}}' }).text).toBe('$& {{not recursive}} ')
  })
  it('supports prototype-like variable names safely and preserves explicit empty values over defaults', () => {
    const template = make({
      body: '{{__proto__}} {{constructor}}',
      variables: [{ name: '__proto__', defaultValue: 'fallback', required: false }],
    })
    const values = Object.fromEntries([['__proto__', ''], ['constructor', 'value']])
    expect(renderTemplate(template, values).text).toBe(' value')
    expect(definitions('{{new}}', template.variables)).toEqual([{ name: 'new', defaultValue: '', required: true }])
  })
})

describe('library mutations', () => {
  it('restores an entire deleted template and its original position through undo', () => {
    const library = initialLibrary('win32')
    const deleted = library.templates[1]
    const afterDelete = applyCommand(library, { type: 'deleteTemplate', id: deleted.id }, [])
    expect(afterDelete.state.templates).toHaveLength(2)
    const afterUndo = applyCommand(afterDelete.state, { type: 'undoDelete' }, afterDelete.undo)
    expect(afterUndo.state).toEqual(library)
    expect(afterUndo.undo).toEqual([])
  })
  it('handles removed categories and reused names when undoing', () => {
    const library = initialLibrary('win32')
    const template = library.templates[1]
    const deleted = applyCommand(library, { type: 'deleteTemplate', id: template.id }, [])
    const changed = applyCommand(deleted.state, { type: 'deleteCategory', id: template.categoryId! }, deleted.undo)
    changed.state.templates.push(make({ name: template.name }))
    const restored = applyCommand(changed.state, { type: 'undoDelete' }, changed.undo)
    expect(restored.state.templates[1].categoryId).toBeNull()
    expect(restored.state.templates[1].name).toBe(`${template.name} (2)`)
  })
  it('duplicates with independent IDs and unique names, and clears recent use', () => {
    const library = initialLibrary('darwin')
    library.templates[0].lastUsedAt = '2026-01-01T00:00:00.000Z'
    const first = applyCommand(library, { type: 'duplicate', id: library.templates[0].id }, []).state
    const second = applyCommand(first, { type: 'duplicate', id: library.templates[0].id }, []).state
    expect(second.templates.at(-1)?.name).toBe('A warm welcome copy (2)')
    expect(second.templates.at(-1)?.id).not.toBe(library.templates[0].id)
    expect(second.templates.at(-1)?.lastUsedAt).toBeNull()
  })
  it('rejects duplicate names, broken references, unknown fields, and unsupported versions', () => {
    const state = initialLibrary('win32')
    expect(() => stateSchema.parse({ ...state, version: 2 })).toThrow()
    expect(() => stateSchema.parse({ ...state, unknown: true })).toThrow()
    state.templates[1].name = state.templates[0].name
    expect(() => stateSchema.parse(state)).toThrow(/Duplicate template names/u)
    state.templates[1].name = 'Different'
    state.templates[1].categoryId = newId()
    expect(() => stateSchema.parse(state)).toThrow(/Unknown category/u)
  })
})
