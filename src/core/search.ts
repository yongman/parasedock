import { normalize, type Library, type Template } from './model'

export function searchTemplates(library: Library, query: string): Template[] {
  const needle = normalize(query)
  const categories = new Map(library.categories.map((category) => [category.id, normalize(category.name)]))
  const score = (template: Template) => {
    const name = normalize(template.name)
    const shortcut = normalize(template.shortcut)
    if (!needle) return template.favorite ? 2 : template.lastUsedAt ? 1 : 0
    if (shortcut === needle || name === needle) return 100
    if (shortcut.startsWith(needle) || name.startsWith(needle)) return 80
    if (name.includes(needle) || shortcut.includes(needle)) return 60
    if (categories.get(template.categoryId ?? '')?.includes(needle)) return 40
    if (normalize(template.body).includes(needle)) return 20
    return -1
  }
  return library.templates
    .map((template, index) => ({ template, index, score: score(template) }))
    .filter((item) => item.score >= 0)
    .sort((a, b) => b.score - a.score
      || (b.template.lastUsedAt ?? '').localeCompare(a.template.lastUsedAt ?? '')
      || a.index - b.index)
    .map((item) => item.template)
}
