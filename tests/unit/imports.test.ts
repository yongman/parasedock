import { describe, expect, it } from 'vitest'
import { exportBackup, mergeImport, parseCsv, previewImport } from '../../src/core/imports'
import { initialLibrary, MAX_FILE_BYTES, stateSchema } from '../../src/core/model'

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
