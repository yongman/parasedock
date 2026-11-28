import { z } from 'zod'
import { categorySchema, newId, normalize, settingsSchema, stateSchema, templateSchema, type Library, type Template } from './model'

export const commandSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('saveTemplate'), template: templateSchema }).strict(),
  z.object({ type: z.literal('duplicate'), id: z.string().uuid() }).strict(),
  z.object({ type: z.literal('deleteTemplate'), id: z.string().uuid() }).strict(),
  z.object({ type: z.literal('undoDelete') }).strict(),
  z.object({ type: z.literal('favorite'), id: z.string().uuid() }).strict(),
  z.object({ type: z.literal('saveCategory'), category: categorySchema }).strict(),
  z.object({ type: z.literal('deleteCategory'), id: z.string().uuid() }).strict(),
  z.object({ type: z.literal('settings'), settings: settingsSchema }).strict(),
])
export type Command = z.infer<typeof commandSchema>
export type UndoEntry = { template: Template; index: number }

export function uniqueName(name: string, templates: Template[]) {
  const names = new Set(templates.map((template) => normalize(template.name)))
  let next = name
  let count = 2
  while (names.has(normalize(next))) next = `${name.slice(0, 100)} (${count++})`
  return next
}

export function applyCommand(library: Library, command: Command, undo: UndoEntry[]) {
  const state = structuredClone(library)
  const nextUndo = structuredClone(undo)
  const find = (id: string) => {
    const template = state.templates.find((template) => template.id === id)
    if (!template) throw new Error('This template no longer exists.')
    return template
  }
  switch (command.type) {
    case 'saveTemplate': {
      const index = state.templates.findIndex((template) => template.id === command.template.id)
      if (index >= 0) state.templates[index] = command.template
      else state.templates.push(command.template)
      break
    }
    case 'duplicate': {
      const original = find(command.id)
      state.templates.push({ ...structuredClone(original), id: newId(), name: uniqueName(`${original.name.slice(0, 100)} copy`, state.templates), lastUsedAt: null })
      break
    }
    case 'deleteTemplate': {
      const template = find(command.id)
      nextUndo.push({ template, index: state.templates.indexOf(template) })
      if (nextUndo.length > 20) nextUndo.shift()
      state.templates = state.templates.filter((item) => item.id !== template.id)
      break
    }
    case 'undoDelete': {
      const entry = nextUndo.pop()
      if (!entry) throw new Error('There is no deletion to undo.')
      if (state.templates.some((item) => item.id === entry.template.id)) throw new Error('This template has already been restored.')
      const template = { ...entry.template, name: uniqueName(entry.template.name, state.templates) }
      if (!state.categories.some((category) => category.id === template.categoryId)) template.categoryId = null
      state.templates.splice(Math.min(entry.index, state.templates.length), 0, template)
      break
    }
    case 'favorite': {
      const template = find(command.id)
      template.favorite = !template.favorite
      break
    }
    case 'saveCategory': {
      const index = state.categories.findIndex((category) => category.id === command.category.id)
      if (index >= 0) state.categories[index] = command.category
      else state.categories.push(command.category)
      break
    }
    case 'deleteCategory':
      state.categories = state.categories.filter((category) => category.id !== command.id)
      state.templates = state.templates.map((template) => template.categoryId === command.id ? { ...template, categoryId: null } : template)
      break
    case 'settings':
      state.settings = command.settings
      break
  }
  return { state: stateSchema.parse(state), undo: nextUndo }
}
