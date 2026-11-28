import { z } from 'zod'
import { MAX_FILE_BYTES, MAX_TEMPLATES, newId, normalize, serializeLibrary, stateSchema, templateSchema, variableSchema, type Library, type Template } from './model'
import { definitions } from './variables'

export type ConflictStrategy = 'skip' | 'keepBoth' | 'replace'
export type ImportRow = { line: number; template: Template; category: string | null }
export type ImportIssue = { line: number; reason: string }
export type ImportReport = {
  rows: ImportRow[]
  issues: ImportIssue[]
  conflicts: string[]
  backup?: Library
}

type CsvRow = { line: number; cells: string[]; error?: string }

export function parseCsv(input: string): CsvRow[] {
  const text = input.replace(/^\uFEFF/u, '')
  const rows: CsvRow[] = []
  let cells: string[] = []
  let field = ''
  let quoted = false
  let closed = false
  let line = 1
  let start = 1
  let error: string | undefined
  const pushField = () => { cells.push(field); field = ''; closed = false }
  const pushRow = () => {
    pushField()
    if (cells.some((cell) => cell.length) || cells.length > 1 || error) rows.push({ line: start, cells, error })
    cells = []
    error = undefined
  }
  for (let index = 0; index < text.length; index++) {
    const char = text[index]
    if (quoted) {
      if (char === '"') {
        if (text[index + 1] === '"') { field += '"'; index++ }
        else { quoted = false; closed = true }
      } else {
        field += char
        if (char === '\n' || (char === '\r' && text[index + 1] !== '\n')) line++
      }
      continue
    }
    if (char === ',') pushField()
    else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[index + 1] === '\n') index++
      pushRow()
      line++
      start = line
    } else if (char === '"' && !field && !closed) quoted = true
    else {
      if (closed || char === '"') error = 'Unexpected character or quote outside a quoted field.'
      field += char
    }
  }
  if (quoted) error = 'Unclosed quoted field.'
  if (field.length || cells.length || error || closed) pushRow()
  return rows
}

function checkSize(text: string) {
  if (new TextEncoder().encode(text).byteLength > MAX_FILE_BYTES) throw new Error('Files must be 5 MiB or smaller.')
}

export function previewImport(text: string, format: 'csv' | 'json', library: Library): ImportReport {
  checkSize(text)
  const report: ImportReport = { rows: [], issues: [], conflicts: [] }
  if (format === 'json') {
    try {
      const state = stateSchema.parse(JSON.parse(text.replace(/^\uFEFF/u, '')))
      report.backup = state
      report.rows = state.templates.map((template, index) => ({
        line: index + 1, template,
        category: state.categories.find((category) => category.id === template.categoryId)?.name ?? null,
      }))
    } catch (error) {
      report.issues.push({ line: 1, reason: `Invalid backup: ${error instanceof Error ? error.message : 'Invalid JSON'}` })
    }
  } else {
    const [header, ...rows] = parseCsv(text)
    if (!header) return { ...report, issues: [{ line: 1, reason: 'The CSV file is empty.' }] }
    const columns = header.cells.map((cell) => normalize(cell))
    const allowed = new Set(['name', 'body', 'shortcut', 'category', 'favorite', 'variables'])
    if (header.error || !columns.includes('name') || !columns.includes('body') || new Set(columns).size !== columns.length || columns.some((column) => !allowed.has(column))) {
      return { ...report, issues: [{ line: header.line, reason: 'Use unique headers: name,body,shortcut,category,favorite,variables. name and body are required.' }] }
    }
    for (const row of rows) {
      try {
        if (row.error) throw new Error(row.error)
        if (row.cells.length !== columns.length) throw new Error(`Expected ${columns.length} fields; found ${row.cells.length}.`)
        const fields = Object.fromEntries(columns.map((column, index) => [column, row.cells[index]]))
        const favorite = fields.favorite?.trim().toLowerCase() ?? ''
        if (!['', 'true', 'false', '1', '0'].includes(favorite)) throw new Error('favorite must be true, false, 1, or 0.')
        const category = fields.category?.trim() || null
        if (category && category.length > 120) throw new Error('Category must be 120 characters or fewer.')
        const variables = fields.variables?.trim() ? z.array(variableSchema).max(100).parse(JSON.parse(fields.variables)) : []
        if (new Set(variables.map((variable) => variable.name)).size !== variables.length) throw new Error('Duplicate variable definitions.')
        const template = templateSchema.parse({
          id: newId(), name: fields.name, body: fields.body, shortcut: fields.shortcut ?? '',
          categoryId: null, favorite: favorite === 'true' || favorite === '1', lastUsedAt: null,
          variables: definitions(fields.body, variables),
        })
        report.rows.push({ line: row.line, template, category })
      } catch (error) {
        report.issues.push({ line: row.line, reason: error instanceof Error ? error.message : 'Invalid row.' })
      }
    }
  }
  const names = new Set(library.templates.map((template) => normalize(template.name)))
  for (const row of report.rows) {
    const name = normalize(row.template.name)
    if (names.has(name)) report.conflicts.push(row.template.name)
    names.add(name)
  }
  return report
}

export type ImportPlan = { templateCount: number } & (
  { state: Library; error: null } | { state: null; error: string }
)

export function planImport(library: Library, report: ImportReport, strategy: ConflictStrategy): ImportPlan {
  const names = new Map(library.templates.map((template, index) => [normalize(template.name), index]))
  const categories = new Map(library.categories.map((category) => [normalize(category.name), category]))
  const plannedNames = new Set(names.keys())
  const plannedCategories = new Set(categories.keys())
  const rowNames = report.rows.map((row) => normalize(row.template.name))
  let templateCount = library.templates.length
  for (const [index, row] of report.rows.entries()) {
    const name = rowNames[index]
    const exists = plannedNames.has(name)
    if (exists && strategy === 'skip') continue
    if (!exists || strategy === 'keepBoth') templateCount++
    plannedNames.add(name)
    if (row.category) plannedCategories.add(normalize(row.category))
  }
  if (templateCount > MAX_TEMPLATES) {
    return { state: null, templateCount, error: `This import would create ${templateCount.toLocaleString('en-US')} templates; the library limit is 5,000. Choose Skip or Replace for conflicts, remove templates, or split the file.` }
  }
  if (plannedCategories.size > 100) {
    return { state: null, templateCount, error: 'This import exceeds the 100-category limit. Reuse existing categories or remove unused categories.' }
  }

  const state = structuredClone(library)
  const nextSuffix = new Map<string, number>()
  for (const [index, row] of report.rows.entries()) {
    const name = rowNames[index]
    const existing = names.get(name)
    if (existing !== undefined && strategy === 'skip') continue
    let categoryId: string | null = null
    if (row.category) {
      let category = categories.get(normalize(row.category))
      if (!category) {
        category = { id: newId(), name: row.category }
        state.categories.push(category)
        categories.set(normalize(row.category), category)
      }
      categoryId = category.id
    }
    const template = { ...structuredClone(row.template), id: existing !== undefined && strategy === 'replace' ? state.templates[existing].id : newId(), categoryId }
    if (existing !== undefined && strategy === 'replace') {
      state.templates[existing] = template
    } else {
      let assignedName = name
      if (existing !== undefined) {
        const prefix = `${template.name.slice(0, 100)} (`
        // Share cursors across normalized, truncated bases; preserve whitespace before the suffix.
        const normalizedPrefix = normalize(prefix)
        let suffix = nextSuffix.get(normalizedPrefix) ?? 2
        do {
          template.name = `${prefix}${suffix})`
          assignedName = `${normalizedPrefix}${suffix++})`
        } while (names.has(assignedName))
        nextSuffix.set(normalizedPrefix, suffix)
      }
      names.set(assignedName, state.templates.length)
      state.templates.push(template)
    }
  }
  try {
    serializeLibrary(state)
    return { state, templateCount, error: null }
  } catch (error) {
    return { state: null, templateCount, error: error instanceof Error ? error.message : 'The merged library is invalid.' }
  }
}

export function mergeImport(library: Library, report: ImportReport, strategy: ConflictStrategy): Library {
  const plan = planImport(library, report, strategy)
  if (plan.error !== null) throw new Error(plan.error)
  return plan.state
}

export function exportBackup(state: Library) {
  return serializeLibrary(state)
}
