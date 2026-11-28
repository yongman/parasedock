import { renderTemplate } from '../core/variables'
import type { Library } from '../core/model'

export async function confirmCopy(
  library: Library,
  id: string,
  values: Record<string, string>,
  effects: { save: (state: Library) => void; writeText: (text: string) => Promise<void>; hide: () => void },
) {
  const template = library.templates.find((template) => template.id === id)
  if (!template) throw new Error('This template no longer exists.')
  const rendered = renderTemplate(template, values)
  if (rendered.missing.length) throw new Error(`Please fill in: ${rendered.missing.join(', ')}`)
  const next = structuredClone(library)
  next.templates.find((item) => item.id === id)!.lastUsedAt = new Date().toISOString()
  effects.save(next)
  await effects.writeText(rendered.text)
  effects.hide()
}
