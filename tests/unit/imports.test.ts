import { afterEach, describe, expect, it, vi } from 'vitest'
import { exportBackup, mergeImport, parseCsv, planImport, previewImport } from '../../src/core/imports'
import { initialLibrary, MAX_FILE_BYTES, MAX_TEMPLATES, newId, stateSchema } from '../../src/core/model'
import * as model from '../../src/core/model'

afterEach(() => vi.restoreAllMocks())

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
  it('keeps 4,997 same-name rows within capacity with a linear normalization budget', () => {
    const library = initialLibrary('win32')
    const report = previewImport(`name,body\n${'Same,text\n'.repeat(4997)}`, 'csv', library)
    const normalize = model.normalize
    const calls = vi.spyOn(model, 'normalize').mockImplementation((name) => {
      if (calls.mock.calls.length > report.rows.length * 10) throw new Error('Import normalization budget exceeded.')
      return normalize(name)
    })
    const plan = planImport(library, report, 'keepBoth')
    expect(plan.error).toBeNull()
    expect(plan.templateCount).toBe(5000)
    expect(calls.mock.calls.length).toBeGreaterThan(report.rows.length)
    expect(plan.state?.templates.slice(3).map((template, index) => template.name === (index ? `Same (${index + 1})` : 'Same')).every(Boolean)).toBe(true)
    expect(new Set(plan.state?.templates.map((template) => template.id)).size).toBe(5000)
    expect(library.templates).toHaveLength(3)
  })
  it.each(['templates', 'categories'] as const)('rejects excess %s before allocating IDs, cloning, or serializing', (limit) => {
    const library = initialLibrary('win32')
    if (limit === 'categories') {
      library.categories = Array.from({ length: 100 }, (_, index) => ({ id: newId(), name: `Category ${index}` }))
      for (const template of library.templates) template.categoryId = null
    }
    const report = previewImport(limit === 'templates'
      ? `name,body\n${'Same,text\n'.repeat(5001)}`
      : 'name,body,category\nSame,text,Extra', 'csv', library)
    const ids = vi.spyOn(model, 'newId')
    const clone = vi.spyOn(globalThis, 'structuredClone')
    const serialize = vi.spyOn(model, 'serializeLibrary')
    const plan = planImport(library, report, 'keepBoth')
    expect(plan.state).toBeNull()
    expect(plan.templateCount).toBe(limit === 'templates' ? 5004 : 4)
    expect(plan.error).toContain(limit === 'templates' ? '5,004 templates' : '100-category')
    expect(ids).not.toHaveBeenCalled()
    expect(clone).not.toHaveBeenCalled()
    expect(serialize).not.toHaveBeenCalled()
  })
  it.each(['skip', 'replace'] as const)('counts 5,001 same-name rows using %s semantics before checking capacity', (strategy) => {
    const library = initialLibrary('win32')
    const report = previewImport(`name,body,category\nSame,first,First\n${'ＳＡＭＥ,last,Later\n'.repeat(5000)}`, 'csv', library)
    const plan = planImport(library, report, strategy)
    expect(plan.error).toBeNull()
    expect(plan.templateCount).toBe(4)
    expect(plan.state?.templates.at(-1)?.body).toBe(strategy === 'skip' ? 'first' : 'last')
    expect(plan.state?.categories.map((category) => category.name).includes('Later')).toBe(strategy === 'replace')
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
  it('avoids existing and earlier explicit suffixes while preserving file order', () => {
    const library = initialLibrary('win32')
    library.templates[0].name = 'Same (2)'
    const report = previewImport('name,body\nSame,first\nＳＡＭＥ （３）,explicit\nSame,second\nsame,third\nSame (5),later explicit\nＳＡＭＥ,last', 'csv', library)
    const result = mergeImport(library, report, 'keepBoth')
    expect(result.templates.slice(3).map((template) => template.name)).toEqual([
      'Same', 'ＳＡＭＥ （３）', 'Same (4)', 'same (5)', 'Same (5) (2)', 'ＳＡＭＥ (6)',
    ])
  })
  it('shares suffix cursors for truncated normalized bases without skipping free names', () => {
    const library = initialLibrary('win32')
    library.templates = []
    const base = 'A'.repeat(100)
    const first = `${base} first`
    const second = `${base.toLowerCase()} second`
    const report = previewImport(`name,body\n${first},one\n${second},two\n${first},three\n${second},four`, 'csv', library)
    const result = mergeImport(library, report, 'keepBoth')
    expect(result.templates.map((template) => template.name)).toEqual([first, second, `${base} (2)`, `${base.toLowerCase()} (3)`])
  })
  it('distinguishes truncated bases with whitespace before the suffix', () => {
    const library = initialLibrary('win32')
    library.templates = []
    const base = 'A'.repeat(99)
    const longer = `${base} long`
    const report = previewImport(`name,body\n${base},one\n${longer},two\n${base},three\n${longer},four`, 'csv', library)
    const result = mergeImport(library, report, 'keepBoth')
    expect(result.templates.map((template) => template.name)).toEqual([base, longer, `${base} (2)`, `${base}  (2)`])
  })
})
