import { _electron as electron, test, expect, type ElectronApplication, type Page } from '@playwright/test'
import { mkdtemp, rm, writeFile, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../', import.meta.url))
let application: ElectronApplication
let manager: Page
let search: Page
let folder: string
let pageErrors: string[]

async function launch() {
  application = await electron.launch({
    executablePath: process.env.PARASEDOCK_EXECUTABLE,
    args: [...(process.env.PARASEDOCK_EXECUTABLE ? [] : [root]), ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
    env: { ...process.env, PARASEDOCK_DATA_DIR: folder, ELECTRON_DISABLE_SECURITY_WARNINGS: 'true' },
  })
  await expect.poll(() => application.windows().some((page) => page.url().includes('view=library'))).toBe(true)
  manager = application.windows().find((page) => page.url().includes('view=library'))!
  await expect(manager.getByRole('heading', { name: 'Your reply library' })).toBeVisible()
  search = (await application.windows()).find((page) => page.url().includes('view=search'))!
  pageErrors = []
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
  folder = await mkdtemp(join(tmpdir(), 'parasedock-e2e-'))
  await launch()
})
test.afterEach(async () => {
  await application?.close()
  await rm(folder, { recursive: true, force: true })
  expect(pageErrors).toEqual([])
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
    const snapshot = await window.parasedock.snapshot()
    return snapshot.ok ? snapshot.value.library.templates.length : -1
  })
  expect(before).toBe(3)
  await manager.getByRole('combobox', { name: 'When names conflict' }).selectOption('keepBoth')
  await manager.getByRole('button', { name: 'Import valid templates' }).click()
  await manager.getByRole('button', { name: /Templates/u, exact: false }).first().click()
  await expect(manager.locator('.template-row').filter({ hasText: 'A warm welcome (2)' })).toBeVisible()
  await expect(manager.locator('.template-row').filter({ hasText: 'Fresh' })).toBeVisible()
})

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
  const restored = await manager.evaluate(() => window.parasedock.snapshot())
  expect(restored.ok && restored.value.library).toEqual(state)
})

test('rejects malformed IPC and remote requests while offline create and copy still work', async () => {
  const result = await manager.evaluate(() => window.parasedock.command({ type: 'settings', settings: { hotkey: '', closeOnBlur: true } }))
  expect(result.ok).toBe(false)
  expect(await manager.evaluate(() => typeof (window as unknown as { require?: unknown }).require)).toBe('undefined')
  expect(await manager.evaluate(() => typeof (window as unknown as { process?: unknown }).process)).toBe('undefined')
  const unauthorized = await search.evaluate(() => window.parasedock.command({ type: 'undoDelete' }))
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
  let state = await manager.evaluate(() => window.parasedock.snapshot())
  expect(state.ok && state.value.library.templates.length).toBe(3)
  await chooseImport(path)
  await openSearch('hello')
  await search.keyboard.press('Enter')
  await expect.poll(hiddenSearch).toBe(true)
  await manager.getByRole('button', { name: 'Import valid templates' }).click()
  await expect(manager.getByRole('alert')).toContainText('library changed')
  state = await manager.evaluate(() => window.parasedock.snapshot())
  expect(state.ok && state.value.library.templates.length).toBe(3)
})

test('native shortcut conflict rolls back settings and the tray fallback remains available', async () => {
  const previous = await manager.evaluate(() => window.parasedock.snapshot())
  await application.evaluate(({ globalShortcut }) => {
    if (!globalShortcut.register('Alt+Shift+T', () => {})) throw new Error('Could not reserve the test accelerator')
  })
  await manager.getByRole('button', { name: 'Settings', exact: true }).click()
  await manager.getByRole('textbox', { name: 'Global keyboard shortcut' }).fill('Alt+Shift+T')
  await manager.getByRole('button', { name: 'Save settings' }).click()
  await expect(manager.getByRole('alert').first()).toContainText('unavailable')
  const after = await manager.evaluate(() => window.parasedock.snapshot())
  expect(after.ok && after.value.library.settings).toEqual(previous.ok && previous.value.library.settings)
  expect(after.ok && after.value.status.activeHotkey).toBe(previous.ok && previous.value.status.activeHotkey)
  await openSearch('hello')
  await search.keyboard.press('Enter')
  await expect.poll(hiddenSearch).toBe(true)
  expect(await clipboardText()).toContain('您好')
})

test('renders library, settings, search and preview without overflow at native window sizes', async () => {
  const testInfo = test.info()
  expect(await manager.title()).toBe('ParaseDock')
  await manager.screenshot({ path: testInfo.outputPath('library.png') })
  expect(await manager.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await manager.getByRole('button', { name: 'Settings', exact: true }).click()
  await manager.screenshot({ path: testInfo.outputPath('settings.png') })
  await manager.getByRole('button', { name: 'Templates', exact: false }).first().click()
  await application.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows().find((window) => window.webContents.getURL().includes('view=library'))!
    window.setSize(900, 620)
  })
  await manager.screenshot({ path: testInfo.outputPath('library-minimum.png') })
  expect(await manager.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await openSearch()
  await search.screenshot({ path: testInfo.outputPath('search.png') })
  await search.getByRole('textbox', { name: 'Search replies' }).fill('delivery')
  await search.keyboard.press('Enter')
  await search.getByRole('textbox', { name: '称呼' }).fill('Ray')
  await search.screenshot({ path: testInfo.outputPath('variables.png') })
  expect(await search.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})
