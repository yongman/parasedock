import type { Template, Variable } from './model'

const placeholders = /\{\{\s*([^{}]+?)\s*\}\}/gu

export function variableNames(body: string): string[] {
  return [...new Set([...body.matchAll(placeholders)].map((match) => match[1].trim()))]
}

export function definitions(body: string, existing: Variable[]): Variable[] {
  const byName = new Map(existing.map((variable) => [variable.name, variable]))
  return variableNames(body).map((name) => byName.get(name) ?? { name, defaultValue: '', required: true })
}

export function renderTemplate(template: Template, values: Record<string, string> = {}) {
  const variables = definitions(template.body, template.variables)
  const resolved = new Map(variables.map((variable) => [
    variable.name,
    Object.hasOwn(values, variable.name) ? values[variable.name] : variable.defaultValue,
  ]))
  const missing = variables.filter((variable) => variable.required && !resolved.get(variable.name)?.trim()).map((variable) => variable.name)
  const text = template.body.replace(placeholders, (_match, raw: string) => resolved.get(raw.trim()) ?? '')
  return { text, missing, variables }
}
