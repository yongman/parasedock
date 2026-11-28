import { _electron as electron, test, expect, type ElectronApplication, type Page } from '@playwright/test'
import { mkdtemp, mkdir, readdir, rm, writeFile, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../', import.meta.url))
let application: ElectronApplication
let manager: Page
let search: Page
let folder: string
let pageErrors: string[] = []

async function launch(profile: 'override' | 'legacy' | 'default' = 'override') {
  const executablePath = process.env.PHRASEDOCK_EXECUTABLE ?? process.env.PARASEDOCK_EXECUTABLE
  const env = Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined))
  env.ELECTRON_DISABLE_SECURITY_WARNINGS = 'true'
  delete env.PHRASEDOCK_DATA_DIR
  delete env.PARASEDOCK_DATA_DIR
  if (profile === 'default') env.XDG_CONFIG_HOME = join(folder, 'app-data')
  else env[profile === 'legacy' ? 'PARASEDOCK_DATA_DIR' : 'PHRASEDOCK_DATA_DIR'] = folder
  application = await electron.launch({
    executablePath,
    cwd: root,
    args: [...(executablePath ? [] : ['.']), ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
    env,
  })
  await expect.poll(() => application.windows().some((page) => page.url().includes('view=library'))).toBe(true)
  manager = application.windows().find((page) => page.url().includes('view=library'))!
  await expect(manager.getByRole('heading', { name: 'Your reply library' })).toBeVisible()
  search = (await application.windows()).find((page) => page.url().includes('view=search'))!
  for (const page of [manager, search]) {
    page.on('pageerror', (error) => pageErrors.push(error.message))
  }
}

async function openSearch(query = '') {
  await manager.getByRole('button', { name: 'Quick search' }).click()
  await expect(search.getByRole('textbox', { name: 'Search replies' })).toBeFocused()
  if (query) await search.getByRole('textbox', { name: 'Search replies' }).fill(query)
}

async function clipboardText() {
  return application.evaluate(({ clipboard }) => clipboard.readText())
}

async function clipboardHtml() {
  return application.evaluate(async ({ clipboard }) => {
    const items = await clipboard.read()
    const item = items.find((item) => item.types.includes('text/html'))
    return item ? (await item.getType('text/html')).text() : ''
  })
}

async function hiddenSearch() {
  return application.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows().find((window) => window.webContents.getURL().includes('view=search'))
    return !window?.isVisible()
  })
}

async function chooseImport(path: string) {
  await application.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
  }, path)
  await manager.getByRole('button', { name: 'Import & backup' }).click()
  await manager.getByRole('button', { name: 'Choose a file' }).click()
}

test.beforeEach(async () => {
  pageErrors = []
  folder = await mkdtemp(join(tmpdir(), 'phrasedock-e2e-'))
  await launch()
})
test.afterEach(async () => {
  await application?.close()
  await rm(folder, { recursive: true, force: true })
  expect(pageErrors).toEqual([])
})

test('legacy data override reopens the existing library after the rename', async () => {
  const before = await manager.evaluate(() => window.phrasedock.snapshot())
  await application.close()
  await launch('legacy')
  expect(await manager.evaluate(() => window.phrasedock.snapshot())).toEqual(before)
  expect(await application.evaluate(({ app }) => app.getPath('userData'))).toBe(folder)
})

test('renamed application reuses the original default profile without reseeding', async () => {
  test.skip(process.platform !== 'linux', 'Uses an isolated XDG_CONFIG_HOME; native profile reuse is also in the manual checklist.')
  const saved = JSON.parse(await readFile(join(folder, 'library.json'), 'utf8'))
  saved.templates[0].body = 'Existing reply 中文 👋'
  saved.templates[0].favorite = true
  saved.settings.closeOnBlur = false
  saved.settings.hotkey = 'Alt+Shift+R'
  const originalDirectory = join(folder, 'app-data', 'ParaseDock')
  await mkdir(originalDirectory, { recursive: true })
  await writeFile(join(originalDirectory, 'library.json'), JSON.stringify(saved))
  await application.close()
  for (let restart = 0; restart < 2; restart++) {
    await launch('default')
    const identity = await application.evaluate(({ app }) => ({
      name: app.getName(), userData: app.getPath('userData'), sessionData: app.getPath('sessionData'),
    }))
    expect(identity).toEqual({ name: 'PhraseDock', userData: originalDirectory, sessionData: originalDirectory })
    const snapshot = await manager.evaluate(() => window.phrasedock.snapshot())
    expect(snapshot.ok && snapshot.value.library).toEqual(saved)
    expect(await readFile(join(originalDirectory, 'library.json'), 'utf8')).toBe(JSON.stringify(saved))
    expect(await readdir(join(folder, 'app-data'))).not.toContain('PhraseDock')
    if (restart === 0) await application.close()
  }
})

test('keyboard search copies exact Unicode and multiline text; Escape and blur preserve the system clipboard', async () => {
  await application.evaluate(({ clipboard, ClipboardItem }) => clipboard.write([
    new ClipboardItem({ 'text/plain': 'Original clipboard ✨', 'text/html': '<strong>Keep this formatting</strong>' }),
  ]))
  const htmlBefore = await clipboardHtml()
  expect(htmlBefore).toContain('Keep this formatting')
  await openSearch()
  await search.keyboard.press('ArrowDown')
  await expect(search.getByRole('option', { name: /Delivery update/u })).toHaveAttribute('aria-selected', 'true')
  await search.keyboard.press('ArrowUp')
  await expect(search.getByRole('option', { name: /A warm welcome/u })).toHaveAttribute('aria-selected', 'true')
  await search.keyboard.press('Escape')
  await expect.poll(hiddenSearch).toBe(true)
  expect(await clipboardText()).toBe('Original clipboard ✨')
  expect(await clipboardHtml()).toBe(htmlBefore)
  await openSearch('delivery')
  await search.keyboard.press('Enter')
  await expect(search.getByRole('heading', { name: 'Delivery update' })).toBeVisible()
  expect(await clipboardText()).toBe('Original clipboard ✨')
  expect(await clipboardHtml()).toBe(htmlBefore)
  await search.keyboard.press('Escape')
  expect(await clipboardText()).toBe('Original clipboard ✨')
  await openSearch('hello')
  await search.keyboard.press('Enter')
  await expect.poll(hiddenSearch).toBe(true)
  expect(await clipboardText()).toBe('您好！Hello 👋\n感谢您的消息，我会尽快回复。\nThanks for reaching out. I’ll get back to you shortly.')
  await openSearch()
  await application.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows().find((window) => window.webContents.getURL().includes('view=search'))!.emit('blur')
  })
  await expect.poll(hiddenSearch).toBe(true)
  expect(await clipboardText()).toContain('您好！Hello 👋')
})

test('variable preview deduplicates fields, validates required values, and copies the live preview', async () => {
  await application.evaluate(({ clipboard }) => clipboard.writeText('Keep me'))
  await openSearch('delivery')
  await search.keyboard.press('Enter')
  await expect(search.getByRole('textbox', { name: '称呼' })).toHaveCount(1)
  await expect(search.getByRole('textbox', { name: '交付日期' })).toHaveValue('Friday')
  await search.getByRole('button', { name: 'Copy reply' }).click()
  await expect(search.getByRole('alert')).toContainText('称呼')
  expect(await clipboardText()).toBe('Keep me')
  await search.getByRole('textbox', { name: '称呼' }).fill('朋友 👋')
  await search.getByRole('textbox', { name: '交付日期' }).fill('明天')
  const preview = await search.locator('.text-preview').innerText()
  expect(preview).toContain('Thank you, 朋友 👋!')
  expect(await clipboardText()).toBe('Keep me')
  await search.getByRole('textbox', { name: '交付日期' }).press('Enter')
  await expect.poll(hiddenSearch).toBe(true)
  expect(await clipboardText()).toBe(preview)
})

test('holding Enter across variable preview requires release and a fresh press before copying', async () => {
  await manager.getByRole('button', { name: 'New template' }).click()
  await manager.getByRole('textbox', { name: 'Name', exact: true }).fill('Defaulted reply')
  await manager.getByRole('textbox', { name: 'Reply text' }).fill('Hello {{name}} 👋')
  await manager.getByRole('textbox', { name: 'Default value' }).fill('friend')
  await manager.getByRole('button', { name: 'Save template' }).click()
  await expect(manager.getByRole('heading', { name: 'Defaulted reply' })).toBeVisible()
  await application.evaluate(({ clipboard }) => clipboard.writeText('Original clipboard'))
  await openSearch('Defaulted reply')
  await search.keyboard.down('Enter')
  await expect(search.getByRole('heading', { name: 'Defaulted reply' })).toBeVisible()
  await expect(search.getByRole('textbox', { name: 'name' })).toBeFocused()
  await search.evaluate(() => {
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') document.body.dataset.enterRepeat = String(event.repeat)
    })
  })
  for (let index = 0; index < 5; index++) await search.keyboard.down('Enter')
  await expect(search.locator('body')).toHaveAttribute('data-enter-repeat', 'true')
  expect(await clipboardText()).toBe('Original clipboard')
  expect(await hiddenSearch()).toBe(false)
  await search.keyboard.up('Enter')
  expect(await clipboardText()).toBe('Original clipboard')
  await search.keyboard.press('Enter')
  await expect.poll(hiddenSearch).toBe(true)
  expect(await clipboardText()).toBe('Hello friend 👋')
})

test('prototype-like variable names retain edited and empty values across the real copy IPC', async () => {
  const names = ['__proto__', 'constructor', 'toString', 'hasOwnProperty']
  await manager.getByRole('button', { name: 'New template' }).click()
  await manager.getByRole('textbox', { name: 'Name', exact: true }).fill('Special variables')
  await manager.getByRole('textbox', { name: 'Reply text' }).fill(names.map((name) => `{{${name}}}`).join(' | '))
  for (const field of await manager.getByRole('textbox', { name: 'Default value' }).all()) await field.fill('Fallback')
  for (const checkbox of await manager.getByRole('checkbox', { name: 'Required', exact: true }).all()) await checkbox.uncheck()
  await manager.getByRole('button', { name: 'Save template' }).click()
  await expect(manager.getByRole('heading', { name: 'Special variables' })).toBeVisible()
  await application.evaluate(({ clipboard }) => clipboard.writeText('Original clipboard'))
  await openSearch('Special variables')
  await search.keyboard.press('Enter')
  for (const [index, name] of names.entries()) {
    await search.getByRole('textbox', { name, exact: false }).fill(index === 2 ? '' : `Edited ${name} 👋`)
  }
  const preview = await search.locator('.text-preview').innerText()
  expect(preview).toBe('Edited __proto__ 👋 | Edited constructor 👋 |  | Edited hasOwnProperty 👋')
  expect(await clipboardText()).toBe('Original clipboard')
  await search.getByRole('button', { name: 'Copy reply' }).click()
  await expect.poll(hiddenSearch).toBe(true)
  expect(await clipboardText()).toBe(preview)
})

test('manager stays visible when search blurs or is explicitly canceled while managing templates', async () => {
  await openSearch()
  const visibility = await application.evaluate(({ app, BrowserWindow }) => {
    const manager = BrowserWindow.getAllWindows().find((window) => window.webContents.getURL().includes('view=library'))!
    const search = BrowserWindow.getAllWindows().find((window) => window.webContents.getURL().includes('view=search'))!
    const originalHide = app.hide
    let hideCalls = 0
    app.hide = () => { hideCalls++ }
    try {
      manager.focus()
      search.emit('blur')
      return { hideCalls, managerVisible: manager.isVisible(), searchVisible: search.isVisible() }
    } finally { app.hide = originalHide }
  })
  expect(visibility).toEqual({ hideCalls: 0, managerVisible: true, searchVisible: false })
  await openSearch()
  await search.keyboard.press('Escape')
  await expect.poll(hiddenSearch).toBe(true)
  const afterCancel = await application.evaluate(({ app, BrowserWindow }) => ({
    managerVisible: BrowserWindow.getAllWindows().find((window) => window.webContents.getURL().includes('view=library'))!.isVisible(),
    applicationHidden: process.platform === 'darwin' ? app.isHidden() : false,
  }))
  expect(afterCancel).toEqual({ managerVisible: true, applicationHidden: false })
})

test('creates, edits, favorites, duplicates, deletes and undoes; categories and preferences survive restart', async () => {
  await manager.getByRole('button', { name: 'Categories', exact: true }).click()
  await manager.getByRole('textbox', { name: 'New category' }).fill('My clients')
  await manager.getByRole('button', { name: 'Add category' }).click()
  await expect(manager.getByRole('textbox', { name: 'Rename My clients' })).toBeVisible()
  await manager.getByRole('button', { name: 'Close categories' }).click()
  await manager.getByRole('button', { name: 'New template' }).click()
  await manager.getByRole('textbox', { name: 'Name', exact: true }).fill('Client address')
  await manager.getByRole('textbox', { name: 'Shortcut' }).fill('addr')
  await manager.getByRole('combobox', { name: 'Category', exact: true }).selectOption({ label: 'My clients' })
  await manager.getByRole('textbox', { name: 'Reply text' }).fill('上海市\nHello 👩🏽‍💻')
  await manager.getByLabel('Add to favorites').check()
  await manager.getByRole('button', { name: 'Save template' }).click()
  await expect(manager.getByRole('heading', { name: 'Client address', exact: true })).toBeVisible()
  await manager.getByRole('button', { name: 'Edit template', exact: true }).click()
  await manager.getByRole('textbox', { name: 'Reply text' }).fill('上海市\nHello 👩🏽‍💻\nUpdated')
  await manager.getByRole('button', { name: 'Save template' }).click()
  await manager.getByRole('button', { name: 'Duplicate template' }).click()
  await expect(manager.locator('.template-row').filter({ hasText: 'Client address copy' })).toBeVisible()
  await manager.getByRole('button', { name: 'Delete template' }).click()
  await manager.getByRole('button', { name: 'Undo delete' }).click()
  await manager.getByRole('button', { name: 'Settings', exact: true }).click()
  await manager.getByRole('textbox', { name: 'Global keyboard shortcut' }).fill('Alt+Shift+R')
  await manager.getByRole('button', { name: 'Save settings' }).click()
  await expect(manager.locator('.shortcut-status')).toContainText('Alt+Shift+R')
  await application.close()
  await launch()
  await manager.locator('.template-row').filter({ hasText: 'Client address', hasNotText: 'copy' }).click()
  await expect(manager.locator('.detail-body')).toHaveText('上海市\nHello 👩🏽‍💻\nUpdated')
  await expect(manager.getByRole('button', { name: 'Remove from favorites' })).toBeVisible()
  await manager.getByRole('button', { name: 'Settings', exact: true }).click()
  await expect(manager.getByRole('textbox', { name: 'Global keyboard shortcut' })).toHaveValue('Alt+Shift+R')
})

test('previews invalid CSV rows and same-name conflicts and imports only after confirmation', async () => {
  const path = join(folder, 'batch.csv')
  await writeFile(path, 'name,body,category\nA warm welcome,Replacement,Imported\n,Missing name,\nFresh,中文 👋\\nHello,Imported')
  await chooseImport(path)
  await expect(manager.locator('.import-summary')).toContainText('2 valid templates')
  await expect(manager.locator('.import-summary')).toContainText('1 problem rows')
  await expect(manager.locator('.import-summary')).toContainText('1 name conflicts')
  await expect(manager.locator('.import-issues')).toContainText('Line 3:')
  const before = await manager.evaluate(async () => {
    const snapshot = await window.phrasedock.snapshot()
    return snapshot.ok ? snapshot.value.library.templates.length : -1
  })
  expect(before).toBe(3)
  await manager.getByRole('combobox', { name: 'When names conflict' }).selectOption('keepBoth')
  await manager.getByRole('button', { name: 'Import valid templates' }).click()
  await manager.getByRole('button', { name: /Templates/u, exact: false }).first().click()
  await expect(manager.locator('.template-row').filter({ hasText: 'A warm welcome (2)' })).toBeVisible()
  await expect(manager.locator('.template-row').filter({ hasText: 'Fresh' })).toBeVisible()
})

test('import preview blocks over-capacity CSV before apply and bounds visible problem rows', async () => {
  const path = join(folder, 'capacity.csv')
  await writeFile(path, `name,body\n${Array.from({ length: 5001 }, (_, index) => `New ${index},text`).join('\n')}`)
  await chooseImport(path)
  await expect(manager.locator('.import-summary')).toContainText('5001 valid templates')
  await expect(manager.getByRole('alert')).toContainText('5,004 templates')
  await expect(manager.getByRole('alert')).toContainText('split the file')
  await expect(manager.getByRole('button', { name: 'Import valid templates' })).toBeDisabled()
  const result = await manager.evaluate(() => window.phrasedock.snapshot())
  expect(result.ok && result.value.library.templates.length).toBe(3)
  const bypass = await manager.evaluate(async () => {
    const preview = await window.phrasedock.previewImport()
    if (!preview.ok || !preview.value) throw new Error('Expected an import preview')
    return window.phrasedock.applyImport(preview.value.token, 'skip', 'merge')
  })
  expect(bypass.ok).toBe(false)
  if (!bypass.ok) expect(bypass.error).toContain('5,000')
  await manager.screenshot({ path: test.info().outputPath('capacity-error.png'), fullPage: true })
  await manager.getByRole('button', { name: 'Cancel import' }).click()
  await writeFile(path, `name,body\nGood,text\n${Array.from({ length: 250 }, () => ',invalid').join('\n')}`)
  await chooseImport(path)
  await expect(manager.locator('.import-summary')).toContainText('250 problem rows')
  await expect(manager.locator('.import-issues p')).toHaveCount(101)
  await expect(manager.locator('.import-issues')).toContainText('Showing 100 of 250 problem rows')
  await expect(manager.getByRole('button', { name: 'Import valid templates' })).toBeEnabled()
})

test('import preview recomputes capacity for skip, replace and keepBoth at the library limit', async () => {
  const backup = await manager.evaluate(async () => {
    const snapshot = await window.phrasedock.snapshot()
    if (!snapshot.ok) throw new Error(snapshot.error)
    const library = snapshot.value.library
    library.templates = Array.from({ length: 4999 }, (_, index) => ({ ...library.templates[0], id: crypto.randomUUID(), name: `Existing ${index}` }))
    return library
  })
  const path = join(folder, 'near-limit.json')
  await writeFile(path, JSON.stringify(backup))
  await chooseImport(path)
  await manager.getByRole('combobox', { name: 'Import behavior' }).selectOption('restore')
  await manager.getByRole('checkbox', { name: /Replace my entire/u }).check()
  await manager.getByRole('button', { name: 'Restore backup', exact: true }).click()
  await expect(manager.getByRole('status')).toContainText('Backup restored')
  const csv = join(folder, 'conflicts.csv')
  await writeFile(csv, 'name,body\nExisting 0,replaced\nNew,first\nNew,last')
  await chooseImport(csv)
  const apply = manager.getByRole('button', { name: 'Import valid templates' })
  await expect(apply).toBeEnabled()
  await expect(manager.locator('.import-preview')).toContainText('5,000 templates after import')
  await manager.getByRole('combobox', { name: 'When names conflict' }).selectOption('keepBoth')
  await expect(apply).toBeDisabled()
  await expect(manager.getByRole('alert')).toContainText('5,002 templates')
  await manager.getByRole('combobox', { name: 'When names conflict' }).selectOption('replace')
  await expect(apply).toBeEnabled()
  await expect(manager.locator('.import-preview')).toContainText('5,000 templates after import')
  await apply.click()
  const applied = await manager.evaluate(() => window.phrasedock.snapshot())
  expect(applied.ok && applied.value.library.templates.length).toBe(5000)
  expect(applied.ok && applied.value.library.templates.at(-1)?.body).toBe('last')
})

for (const rows of [4997, 5001]) {
  test(`same-name import preview stays responsive for ${rows} rows across conflict policies`, async () => {
    const path = join(folder, 'same-name.csv')
    await writeFile(path, `name,body\n${'Same,text\n'.repeat(rows)}`)
    await chooseImport(path)
    await expect(manager.locator('.import-summary')).toContainText(`${rows} valid templates`)
    await expect(manager.locator('.import-preview')).toContainText('4 templates after import')
    const timings = []
    for (const strategy of ['keepBoth', 'replace', 'keepBoth'] as const) {
      const expected = strategy === 'replace' ? '4 templates after import' : rows === 4997 ? '5,000 templates after import' : '5,004 templates'
      const timing = await manager.getByRole('combobox', { name: 'When names conflict' }).evaluate(async (element, { strategy, expected }) => {
        const select = element as HTMLSelectElement
        const preview = document.querySelector('.import-preview')!
        let previous = performance.now()
        let maxHeartbeatGapMs = 0
        let heartbeats = 0
        const heartbeat = setInterval(() => {
          const now = performance.now()
          maxHeartbeatGapMs = Math.max(maxHeartbeatGapMs, now - previous)
          previous = now
          heartbeats++
        }, 20)
        await new Promise((resolve) => setTimeout(resolve, 40))
        const started = performance.now()
        let previewMs = 0
        try {
          await new Promise<void>((resolve, reject) => {
            const ready = () => {
              const status = preview.querySelector('[role="status"], [role="alert"]')
              if (!status?.textContent?.includes(expected)) return
              previewMs = performance.now() - started
              clearTimeout(timeout)
              observer.disconnect()
              resolve()
            }
            const observer = new MutationObserver(ready)
            const timeout = setTimeout(() => { observer.disconnect(); reject(new Error('Import preview did not settle.')) }, 5000)
            observer.observe(preview, { subtree: true, childList: true, characterData: true, attributes: true })
            select.value = strategy
            select.dispatchEvent(new Event('change', { bubbles: true }))
            ready()
          })
          await new Promise((resolve) => setTimeout(resolve, 40))
          return { strategy, previewMs, maxHeartbeatGapMs, heartbeats }
        } finally { clearInterval(heartbeat) }
      }, { strategy, expected })
      timings.push(timing)
      expect(timing.previewMs).toBeLessThan(1000)
      expect(timing.maxHeartbeatGapMs).toBeLessThan(500)
      expect(timing.heartbeats).toBeGreaterThanOrEqual(2)
      const apply = manager.getByRole('button', { name: 'Import valid templates' })
      if (rows === 5001 && strategy === 'keepBoth') await expect(apply).toBeDisabled()
      else await expect(apply).toBeEnabled()
    }
    console.log(`Same-name preview (${rows} rows): ${JSON.stringify(timings)}`)
    await manager.screenshot({ path: test.info().outputPath(`same-name-${rows}.png`), fullPage: true })
    if (rows === 4997) {
      await manager.getByRole('button', { name: 'Import valid templates' }).click()
      await expect(manager.getByRole('status')).toContainText('Valid templates imported')
      const applied = await manager.evaluate(() => window.phrasedock.snapshot())
      expect(applied.ok && applied.value.library.templates.length).toBe(5000)
      expect(applied.ok && applied.value.library.templates.at(-1)?.name).toBe('Same (4997)')
    } else {
      const bypass = await manager.evaluate(async () => {
        const preview = await window.phrasedock.previewImport()
        if (!preview.ok || !preview.value) throw new Error('Expected an import preview')
        return window.phrasedock.applyImport(preview.value.token, 'keepBoth', 'merge')
      })
      expect(bypass.ok).toBe(false)
      if (!bypass.ok) expect(bypass.error).toContain('5,004 templates')
      const snapshot = await manager.evaluate(() => window.phrasedock.snapshot())
      expect(snapshot.ok && snapshot.value.library.templates.length).toBe(3)
    }
  })
}

test('exports a complete backup and restores settings, variables, and categories from the preview', async () => {
  const backup = join(folder, 'backup.json')
  await application.evaluate(({ dialog }, path) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: path })
  }, backup)
  await manager.getByRole('button', { name: 'Import & backup' }).click()
  await manager.getByRole('button', { name: 'Export JSON backup' }).click()
  await expect(manager.getByRole('status')).toContainText('Complete JSON backup exported.')
  const state = JSON.parse(await readFile(backup, 'utf8'))
  state.templates[1].variables[0].defaultValue = 'Restored person'
  state.settings.closeOnBlur = false
  await writeFile(backup, JSON.stringify(state))
  await chooseImport(backup)
  await manager.getByRole('combobox', { name: 'Import behavior' }).selectOption('restore')
  await expect(manager.getByRole('button', { name: 'Restore backup', exact: true })).toBeDisabled()
  await manager.getByRole('checkbox', { name: /Replace my entire/u }).check()
  await manager.getByRole('button', { name: 'Restore backup', exact: true }).click()
  const restored = await manager.evaluate(() => window.phrasedock.snapshot())
  expect(restored.ok && restored.value.library).toEqual(state)
})

test('rejects malformed IPC and remote requests while offline create and copy still work', async () => {
  const result = await manager.evaluate(() => window.phrasedock.command({ type: 'settings', settings: { hotkey: '', closeOnBlur: true } }))
  expect(result.ok).toBe(false)
  expect(await manager.evaluate(() => typeof (window as unknown as { require?: unknown }).require)).toBe('undefined')
  expect(await manager.evaluate(() => typeof (window as unknown as { process?: unknown }).process)).toBe('undefined')
  const unauthorized = await search.evaluate(() => window.phrasedock.command({ type: 'undoDelete' }))
  expect(unauthorized.ok).toBe(false)
  if (!unauthorized.ok) expect(unauthorized.error).toContain('cannot perform')
  const blocked = await manager.evaluate(async () => {
    try { await fetch('https://example.com/'); return false } catch { return true }
  })
  expect(blocked).toBe(true)
  await manager.context().setOffline(true)
  await manager.getByRole('button', { name: 'New template' }).click()
  await manager.getByRole('textbox', { name: 'Name', exact: true }).fill('Offline reply')
  await manager.getByRole('textbox', { name: 'Reply text' }).fill('离线创建 👋\nOffline text')
  await manager.getByRole('button', { name: 'Save template' }).click()
  await expect(manager.getByRole('heading', { name: 'Offline reply' })).toBeVisible()
  await openSearch('Offline reply')
  await search.keyboard.press('Enter')
  await expect.poll(hiddenSearch).toBe(true)
  expect(await clipboardText()).toBe('离线创建 👋\nOffline text')
})

test('canceling an import and applying a stale preview leave the library intact', async () => {
  const path = join(folder, 'cancel.csv')
  await writeFile(path, 'name,body\nDo not add,unchanged')
  await chooseImport(path)
  await manager.getByRole('button', { name: 'Cancel import' }).click()
  let state = await manager.evaluate(() => window.phrasedock.snapshot())
  expect(state.ok && state.value.library.templates.length).toBe(3)
  await chooseImport(path)
  await openSearch('hello')
  await search.keyboard.press('Enter')
  await expect.poll(hiddenSearch).toBe(true)
  await manager.getByRole('button', { name: 'Import valid templates' }).click()
  await expect(manager.getByRole('alert')).toContainText('library changed')
  state = await manager.evaluate(() => window.phrasedock.snapshot())
  expect(state.ok && state.value.library.templates.length).toBe(3)
})

test('native shortcut conflict rolls back settings and the tray fallback remains available', async () => {
  const previous = await manager.evaluate(() => window.phrasedock.snapshot())
  await application.evaluate(({ globalShortcut }) => {
    if (!globalShortcut.register('Alt+Shift+T', () => {})) throw new Error('Could not reserve the test accelerator')
  })
  await manager.getByRole('button', { name: 'Settings', exact: true }).click()
  await manager.getByRole('textbox', { name: 'Global keyboard shortcut' }).fill('Alt+Shift+T')
  await manager.getByRole('button', { name: 'Save settings' }).click()
  await expect(manager.getByRole('alert').first()).toContainText('unavailable')
  const after = await manager.evaluate(() => window.phrasedock.snapshot())
  expect(after.ok && after.value.library.settings).toEqual(previous.ok && previous.value.library.settings)
  expect(after.ok && after.value.status.activeHotkey).toBe(previous.ok && previous.value.status.activeHotkey)
  await openSearch('hello')
  await search.keyboard.press('Enter')
  await expect.poll(hiddenSearch).toBe(true)
  expect(await clipboardText()).toContain('您好')
})

test('renders library, settings, search and preview without overflow at native window sizes', async () => {
  const testInfo = test.info()
  expect(await manager.title()).toBe('PhraseDock')
  await expect(manager.locator('.brand strong')).toHaveText('PhraseDock')
  await manager.screenshot({ path: testInfo.outputPath('library.png') })
  expect(await manager.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await manager.getByRole('button', { name: 'Settings', exact: true }).click()
  await expect(manager.locator('.privacy-block')).toContainText('Closing a window keeps PhraseDock in the tray / menu bar.')
  await manager.screenshot({ path: testInfo.outputPath('settings.png') })
  await manager.getByRole('button', { name: 'Templates', exact: false }).first().click()
  await application.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows().find((window) => window.webContents.getURL().includes('view=library'))!
    window.setSize(900, 620)
  })
  await manager.screenshot({ path: testInfo.outputPath('library-minimum.png') })
  expect(await manager.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await openSearch()
  expect(await search.title()).toBe('PhraseDock')
  await expect(search.locator('.mini-brand')).toHaveText('PhraseDock')
  await search.screenshot({ path: testInfo.outputPath('search.png') })
  await search.getByRole('textbox', { name: 'Search replies' }).fill('delivery')
  await search.keyboard.press('Enter')
  await search.getByRole('textbox', { name: '称呼' }).fill('Ray')
  await search.screenshot({ path: testInfo.outputPath('variables.png') })
  expect(await search.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})
