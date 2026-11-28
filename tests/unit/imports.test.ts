import { describe, expect, it } from 'vitest'
import { exportBackup, mergeImport, parseCsv, planImport, previewImport } from '../../src/core/imports'
import { initialLibrary, MAX_FILE_BYTES, MAX_TEMPLATES, newId, stateSchema } from '../../src/core/model'

describe('backup interoperability', () => {
  it('round-trips every field, Unicode, line endings, defaults, preferences, and history', () => {
    const library = initialLibrary('darwin')
    library.templates[0].body = '中文 English 👩🏽‍💻\r\nLine two\n"quoted"'
    library.templates[0].lastUsedAt = '2026-11-28T01:00:00.000Z'
    library.settings.closeOnBlur = false
    const report = previewImport(exportBackup(library), 'json', initialLibrary('win32'))
    expect(report.issues).toEqual([])
    expect(report.backup).toEqual(library)
    expect(stateSchema.parse(JSON.parse(exportBackup(report.backup!)))).toEqual(library)
  })
  it('rejects malformed JSON, unknown versions, oversized input, and broken references', () => {
    const library = initialLibrary('win32')
    expect(previewImport('{', 'json', library).issues[0].reason).toContain('Invalid backup')
    expect(previewImport('{"version":2}', 'json', library).rows).toEqual([])
    expect(() => previewImport('x'.repeat(MAX_FILE_BYTES + 1), 'csv', library)).toThrow(/5 MiB/u)
  })
})

describe('import preflight', () => {
  const nearCapacity = () => {
    const library = initialLibrary('win32')
    library.templates = Array.from({ length: MAX_TEMPLATES - 1 }, (_, index) => ({
      ...library.templates[0], id: newId(), name: `Existing ${index}`,
    }))
    return library
  }
  it('rejects 5,001 valid CSV rows during planning and application without mutating the library', () => {
    const library = initialLibrary('win32')
    library.templates = []
    const report = previewImport(`name,body\n${Array.from({ length: 5001 }, (_, index) => `New ${index},text`).join('\n')}`, 'csv', library)
    expect(report.issues).toEqual([])
    expect(report.rows).toHaveLength(5001)
    const plan = planImport(library, report, 'skip')
    expect(plan.templateCount).toBe(5001)
    expect(plan.state).toBeNull()
    expect(plan.error).toMatch(/5,001.*5,000.*split/u)
    expect(() => mergeImport(library, report, 'skip')).toThrow(plan.error!)
    expect(library.templates).toEqual([])
  })
  it.each(['skip', 'replace'] as const)('allows %s at exactly 5,000 templates including within-file collisions', (strategy) => {
    const library = nearCapacity()
    const report = previewImport('name,body\nExisting 0,replaced\nNew,first\nNew,last', 'csv', library)
    const plan = planImport(library, report, strategy)
    expect(plan.error).toBeNull()
    expect(plan.templateCount).toBe(5000)
    const applied = mergeImport(library, report, strategy)
    expect(applied.templates.map((template) => ({ ...template, id: '' }))).toEqual(plan.state?.templates.map((template) => ({ ...template, id: '' })))
    expect(applied.templates.at(-1)?.body).toBe(strategy === 'skip' ? 'first' : 'last')
    expect(library.templates).toHaveLength(4999)
  })
  it('allows keepBoth at the limit and blocks it when an additional duplicate would exceed the limit', () => {
    const library = nearCapacity()
    const single = previewImport('name,body\nExisting 0,duplicate', 'csv', library)
    const allowed = planImport(library, single, 'keepBoth')
    expect(allowed.error).toBeNull()
    expect(allowed.state?.templates.at(-1)?.name).toBe('Existing 0 (2)')
    const report = previewImport('name,body\nExisting 0,duplicate\nNew,text', 'csv', library)
    expect(planImport(library, report, 'keepBoth').templateCount).toBe(5001)
    expect(planImport(library, report, 'keepBoth').error).toContain('5,000')
    expect(() => mergeImport(library, report, 'keepBoth')).toThrow(/5,000/u)
  })
  it('detects persisted-size overflow even when the input CSV is smaller than 5 MiB', () => {
    const library = initialLibrary('win32')
    library.templates[0].body = 'x'.repeat(100_000)
    library.templates = Array.from({ length: 50 }, (_, index) => ({ ...library.templates[0], id: newId(), name: `Large ${index}` }))
    const csv = `name,body\n${Array.from({ length: 4 }, (_, index) => `New ${index},${'y'.repeat(100_000)}`).join('\n')}`
    const report = previewImport(csv, 'csv', library)
    const plan = planImport(library, report, 'skip')
    expect(plan.error).toContain('5 MiB')
    expect(() => mergeImport(library, report, 'skip')).toThrow(plan.error!)
  })
  it('checks category capacity after skip, replace, and keepBoth resolution', () => {
    const library = initialLibrary('win32')
    library.categories = Array.from({ length: 100 }, (_, index) => ({ id: newId(), name: `Category ${index}` }))
    library.templates = [library.templates[0]]
    const report = previewImport('name,body,category\nA warm welcome,text,Extra', 'csv', library)
    expect(planImport(library, report, 'skip').error).toBeNull()
    for (const strategy of ['replace', 'keepBoth'] as const) expect(planImport(library, report, strategy).error).toContain('100-category')
  })
})

describe('CSV preview', () => {
  it('parses BOM, CRLF, quoted commas, escaped quotes, and multiline bodies with physical line numbers', () => {
    const text = '\uFEFFname,body,shortcut,category,favorite\r\n"Welcome, friend","Hello ""Ray"" 👋\r\n您好",hi,客户交付,true\r\n,"missing name",,,false\r\nGood,"last line",,,1\r\n'
    const library = initialLibrary('win32')
    const report = previewImport(text, 'csv', library)
    expect(report.rows.map((row) => row.line)).toEqual([2, 5])
    expect(report.issues[0].line).toBe(4)
    expect(report.rows[0].template.body).toBe('Hello "Ray" 👋\r\n您好')
    expect(report.rows[0].template.favorite).toBe(true)
    expect(report.rows[0].category).toBe('客户交付')
  })
  it('reports malformed quoting, column mismatch, invalid booleans, and duplicate headers', () => {
    const library = initialLibrary('win32')
    const report = previewImport('name,body,favorite\nGood,hello,false\nBad,"hello"x,false\nFew,body\nBadbool,body,maybe\nUnclosed,"never closes', 'csv', library)
    expect(report.rows).toHaveLength(1)
    expect(report.issues.map((issue) => issue.line)).toEqual([3, 4, 5, 6])
    expect(report.issues.map((issue) => issue.reason).join(' ')).toMatch(/Unexpected.*Expected.*favorite.*Unclosed/u)
    expect(previewImport('name,body,name\nx,y,z', 'csv', library).issues[0].line).toBe(1)
    expect(parseCsv('name,body\n"",""')).toHaveLength(2)
  })
  it('imports variable JSON definitions and reports invalid definitions', () => {
    const variables = '[{"name":"称呼","defaultValue":"Ray","required":false}]'.replace(/"/gu, '""')
    const report = previewImport(`name,body,variables\nWelcome,Hi {{称呼}},"${variables}"\nBad,Hi,invalid`, 'csv', initialLibrary('win32'))
    expect(report.rows[0].template.variables).toEqual([{ name: '称呼', defaultValue: 'Ray', required: false }])
    expect(report.issues[0].line).toBe(3)
  })
  it('treats spreadsheet formulas and markup as literal text', () => {
    const library = initialLibrary('win32')
    const report = previewImport('name,body\nFormula,=SUM(A1:A2)\nMarkup,<script>alert(1)</script>', 'csv', library)
    const result = mergeImport(library, report, 'skip')
    expect(result.templates.at(-2)?.body).toBe('=SUM(A1:A2)')
    expect(result.templates.at(-1)?.body).toBe('<script>alert(1)</script>')
  })
})

describe('conflict policies', () => {
  const library = initialLibrary('win32')
  const report = previewImport('name,body,category\nA WARM WELCOME,replaced,Custom\nNew,one,Custom\nNew,two,Custom', 'csv', library)
  it('previews both current-library and within-file conflicts', () => {
    expect(report.conflicts).toEqual(['A WARM WELCOME', 'New'])
  })
  it('skips duplicate names without adding unused categories', () => {
    const result = mergeImport(library, report, 'skip')
    expect(result.templates).toHaveLength(4)
    expect(result.templates[0].body).toBe(library.templates[0].body)
    expect(result.templates.at(-1)?.body).toBe('one')
    expect(result.categories.filter((category) => category.name === 'Custom')).toHaveLength(1)
  })
  it('keeps both with unique names and maps categories by name', () => {
    const result = mergeImport(library, report, 'keepBoth')
    expect(result.templates).toHaveLength(6)
    expect(result.templates.at(-3)?.name).toBe('A WARM WELCOME (2)')
    expect(result.templates.at(-1)?.name).toBe('New (2)')
    expect(new Set(result.templates.slice(-3).map((template) => template.categoryId)).size).toBe(1)
  })
  it('replaces the existing ID and resolves duplicates within a file', () => {
    const result = mergeImport(library, report, 'replace')
    expect(result.templates).toHaveLength(4)
    expect(result.templates[0].id).toBe(library.templates[0].id)
    expect(result.templates[0].body).toBe('replaced')
    expect(result.templates.at(-1)?.body).toBe('two')
  })
})
