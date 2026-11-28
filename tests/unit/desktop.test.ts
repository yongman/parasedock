import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { initialLibrary } from '../../src/core/model'
import { renderTemplate } from '../../src/core/variables'
import { LibraryStore } from '../../src/main/store'
import { HotkeyController } from '../../src/main/hotkey'
import { confirmCopy, parseCopyValues } from '../../src/main/copy'
import { hideSearchWindow } from '../../src/main/windows'

const folders: string[] = []
afterEach(() => folders.splice(0).forEach((folder) => rmSync(folder, { recursive: true, force: true })))
const tempPath = () => {
  const folder = mkdtempSync(join(tmpdir(), 'parasedock-unit-'))
  folders.push(folder)
  return join(folder, 'nested', 'library.json')
}

describe('atomic persistence', () => {
  it('restores templates, categories, preferences, Unicode, and recent use after reopening', () => {
    const path = tempPath()
    const store = new LibraryStore(path, 'win32')
    const next = store.read()
    next.templates[0].body = '地址 👋\nEnglish\r\n'
    next.templates[0].lastUsedAt = '2026-11-28T00:00:00.000Z'
    next.settings.hotkey = 'Alt+Shift+R'
    next.settings.closeOnBlur = false
    store.save(next)
    expect(new LibraryStore(path, 'darwin').read()).toEqual(next)
    const copy = store.read()
    copy.templates.length = 0
    expect(store.read().templates).toHaveLength(3)
  })
  it('preserves a corrupt file and refuses to replace valid data with invalid state', () => {
    const path = tempPath()
    const store = new LibraryStore(path, 'win32')
    const before = readFileSync(path, 'utf8')
    const invalid = store.read()
    invalid.templates[0].name = ''
    expect(() => store.save(invalid)).toThrow()
    expect(readFileSync(path, 'utf8')).toBe(before)
    writeFileSync(path, '{broken', 'utf8')
    expect(() => new LibraryStore(path, 'win32')).toThrow()
    expect(readFileSync(path, 'utf8')).toBe('{broken')
  })
})

describe('shortcut transactions', () => {
  it('keeps the old shortcut registered and does not persist a conflict', () => {
    const registered = new Set<string>()
    const adapter = {
      register: vi.fn((key: string) => { if (key === 'Taken') return false; registered.add(key); return true }),
      unregister: vi.fn((key: string) => registered.delete(key)),
    }
    const manager = new HotkeyController(adapter, () => {})
    manager.change('Control+Shift+Space', () => {})
    const save = vi.fn()
    expect(() => manager.change('Taken', save)).toThrow(/unavailable/u)
    expect(save).not.toHaveBeenCalled()
    expect(manager.active).toBe('Control+Shift+Space')
    expect([...registered]).toEqual(['Control+Shift+Space'])
  })
  it('rolls back a new registration on disk failure and unregisters the old key only after successful persistence', () => {
    const registered = new Set<string>()
    const adapter = {
      register: (key: string) => { registered.add(key); return true },
      unregister: (key: string) => { registered.delete(key) },
    }
    const manager = new HotkeyController(adapter, () => {})
    manager.change('Old', () => {})
    expect(() => manager.change('New', () => { throw new Error('Disk full') })).toThrow(/Disk full/u)
    expect([...registered]).toEqual(['Old'])
    manager.change('New', () => expect([...registered]).toEqual(['Old', 'New']))
    expect([...registered]).toEqual(['New'])
  })
  it('reports startup registration errors while leaving a tray fallback possible', () => {
    const manager = new HotkeyController({ register: () => { throw new Error('Bad key') }, unregister: () => {} }, () => {})
    expect(() => manager.change('Invalid', () => {})).toThrow(/tray/u)
    expect(manager.active).toBeNull()
  })
})

describe('clipboard boundary', () => {
  it('preserves prototype-like names and explicit empty values when validating IPC entries', () => {
    const entries = [['__proto__', 'custom'], ['constructor', ''], ['toString', 'text'], ['hasOwnProperty', 'own']]
    const values = parseCopyValues(entries)
    expect(Object.entries(values)).toEqual(entries)
    expect(Object.getPrototypeOf(values)).toBe(Object.prototype)
    expect(Object.hasOwn({}, 'custom')).toBe(false)
  })
  it('rejects oversized or malformed copy entries rather than silently discarding them', () => {
    for (const input of [{ name: 'value' }, [['name']], [['name', 1]], [['x'.repeat(121), 'value']], [['name', 'x'.repeat(20_001)]], Array.from({ length: 101 }, () => ['name', 'value'])]) {
      expect(() => parseCopyValues(input)).toThrow()
    }
  })
  it('never writes during preview, missing-required validation, or persistence failure', async () => {
    const library = initialLibrary('win32')
    const effects = { save: vi.fn(), writeText: vi.fn(async () => {}), hide: vi.fn() }
    const template = library.templates[1]
    renderTemplate(template, { 称呼: 'Ray' })
    expect(effects.writeText).not.toHaveBeenCalled()
    await expect(confirmCopy(library, template.id, {}, effects)).rejects.toThrow(/称呼/u)
    expect(effects.save).not.toHaveBeenCalled()
    effects.save.mockImplementation(() => { throw new Error('Disk full') })
    await expect(confirmCopy(library, template.id, { 称呼: 'Ray' }, effects)).rejects.toThrow(/Disk full/u)
    expect(effects.writeText).not.toHaveBeenCalled()
    expect(effects.hide).not.toHaveBeenCalled()
  })
  it('copies the exact rendered Unicode text once and then hides after final confirmation', async () => {
    const library = initialLibrary('win32')
    const events: string[] = []
    const effects = {
      save: vi.fn(() => events.push('save')),
      writeText: vi.fn(async () => { events.push('write') }),
      hide: vi.fn(() => events.push('hide')),
    }
    const template = library.templates[1]
    await confirmCopy(library, template.id, { 称呼: '朋友 👩🏽‍💻', 交付日期: '明天\nFriday' }, effects)
    expect(events).toEqual(['save', 'write', 'hide'])
    expect(effects.writeText).toHaveBeenCalledExactlyOnceWith(renderTemplate(template, { 称呼: '朋友 👩🏽‍💻', 交付日期: '明天\nFriday' }).text)
    expect(effects.save.mock.calls).toHaveLength(1)
  })
  it('awaits the OS write and keeps search open when the async clipboard operation fails', async () => {
    const library = initialLibrary('win32')
    const hide = vi.fn()
    let finish: (() => void) | undefined
    const copying = confirmCopy(library, library.templates[0].id, {}, {
      save: () => {},
      writeText: () => new Promise<void>((resolve) => { finish = resolve }),
      hide,
    })
    expect(hide).not.toHaveBeenCalled()
    finish!()
    await copying
    expect(hide).toHaveBeenCalledOnce()
    hide.mockClear()
    await expect(confirmCopy(library, library.templates[0].id, {}, {
      save: () => {},
      writeText: async () => { throw new Error('Clipboard is locked') },
      hide,
    })).rejects.toThrow('Clipboard is locked')
    expect(hide).not.toHaveBeenCalled()
  })
})

describe('search visibility', () => {
  it.each(['darwin', 'win32', 'linux'])('hides only search on %s blur even when the manager is hidden', (platform) => {
    for (const visible of [true, false]) {
      const effects = { platform, search: { hide: vi.fn() }, manager: { isVisible: () => visible }, hideApp: vi.fn() }
      hideSearchWindow('blur', effects)
      expect(effects.search.hide).toHaveBeenCalledOnce()
      expect(effects.hideApp).not.toHaveBeenCalled()
    }
  })
  it.each(['darwin', 'win32', 'linux'])('preserves a visible manager on %s explicit dismissal', (platform) => {
    const effects = { platform, search: { hide: vi.fn() }, manager: { isVisible: () => true }, hideApp: vi.fn() }
    hideSearchWindow('dismiss', effects)
    expect(effects.search.hide).toHaveBeenCalledOnce()
    expect(effects.hideApp).not.toHaveBeenCalled()
  })
  it('hides the macOS app after explicit dismissal only when its manager is hidden', () => {
    const events: string[] = []
    hideSearchWindow('dismiss', {
      platform: 'darwin', search: { hide: () => events.push('search') },
      manager: { isVisible: () => false }, hideApp: () => events.push('app'),
    })
    expect(events).toEqual(['search', 'app'])
  })
})
