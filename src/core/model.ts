import { z } from 'zod'

export const MAX_FILE_BYTES = 5 * 1024 * 1024
export const MAX_TEMPLATES = 5000
const id = z.string().uuid()
const name = z.string().trim().min(1).max(120)
export const variableSchema = z.object({
  name,
  defaultValue: z.string().max(20_000),
  required: z.boolean(),
}).strict()
export const templateSchema = z.object({
  id,
  name,
  body: z.string().min(1).max(100_000),
  shortcut: z.string().trim().max(80),
  categoryId: id.nullable(),
  favorite: z.boolean(),
  lastUsedAt: z.string().datetime().nullable(),
  variables: z.array(variableSchema).max(100),
}).strict()
export const categorySchema = z.object({ id, name }).strict()
export const settingsSchema = z.object({
  hotkey: z.string().trim().min(1).max(120),
  closeOnBlur: z.boolean(),
}).strict()
export const stateSchema = z.object({
  version: z.literal(1),
  templates: z.array(templateSchema).max(MAX_TEMPLATES),
  categories: z.array(categorySchema).max(100),
  settings: settingsSchema,
}).strict().superRefine((state, ctx) => {
  const fail = (message: string) => ctx.addIssue({ code: 'custom', message })
  for (const [items, label] of [[state.templates, 'template'], [state.categories, 'category']] as const) {
    if (new Set(items.map((item) => item.id)).size !== items.length) fail(`Duplicate ${label} IDs.`)
    if (new Set(items.map((item) => normalize(item.name))).size !== items.length) fail(`Duplicate ${label} names.`)
  }
  const categories = new Set(state.categories.map((category) => category.id))
  for (const template of state.templates) {
    if (template.categoryId && !categories.has(template.categoryId)) fail(`Unknown category for "${template.name}".`)
    if (new Set(template.variables.map((variable) => variable.name)).size !== template.variables.length) {
      fail(`Duplicate variable definitions for "${template.name}".`)
    }
  }
})
export type Variable = z.infer<typeof variableSchema>
export type Template = z.infer<typeof templateSchema>
export type Category = z.infer<typeof categorySchema>
export type Settings = z.infer<typeof settingsSchema>
export type Library = z.infer<typeof stateSchema>

export function serializeLibrary(state: Library): string {
  const content = JSON.stringify(stateSchema.parse(state), null, 2)
  if (new TextEncoder().encode(content).byteLength > MAX_FILE_BYTES) {
    throw new Error('Library exceeds the 5 MiB limit. Remove templates or shorten their text before importing.')
  }
  return content
}

export const normalize = (value: string) => value.normalize('NFKC').trim().toLocaleLowerCase('en-US')
export const newId = (): string => crypto.randomUUID()
export const defaultHotkey = (platform: string) => platform === 'darwin' ? 'Command+Shift+Space' : 'Control+Shift+Space'

export function initialLibrary(platform: string): Library {
  const categories = ['常用地址', '客户交付', '售后说明'].map((name) => ({ id: newId(), name }))
  return {
    version: 1,
    categories,
    settings: { hotkey: defaultHotkey(platform), closeOnBlur: true },
    templates: [
      {
        id: newId(), name: 'A warm welcome', shortcut: 'hello',
        body: '您好！Hello 👋\n感谢您的消息，我会尽快回复。\nThanks for reaching out. I’ll get back to you shortly.',
        categoryId: null, favorite: true, lastUsedAt: null, variables: [],
      },
      {
        id: newId(), name: 'Delivery update', shortcut: 'delivery',
        body: 'Hi {{称呼}},\n\nYour delivery is scheduled for {{交付日期}}. We’ll send a confirmation when it’s ready.\n\nThank you, {{称呼}}! ✨',
        categoryId: categories[1].id, favorite: true, lastUsedAt: null,
        variables: [
          { name: '称呼', defaultValue: '', required: true },
          { name: '交付日期', defaultValue: 'Friday', required: true },
        ],
      },
      {
        id: newId(), name: 'Aftercare instructions', shortcut: 'care',
        body: 'Thanks for your order!\nKeep your receipt and contact us if you need a hand. We’re happy to help.',
        categoryId: categories[2].id, favorite: false, lastUsedAt: null, variables: [],
      },
    ],
  }
}
