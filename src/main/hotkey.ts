export interface ShortcutAdapter {
  register(accelerator: string, callback: () => void): boolean
  unregister(accelerator: string): void
}

export class HotkeyController {
  active: string | null = null
  error: string | null = null
  constructor(private adapter: ShortcutAdapter, private open: () => void) {}

  change(candidate: string, persist: () => void): void {
    if (candidate === this.active) {
      persist()
      this.error = null
      return
    }
    let registered = false
    try {
      registered = this.adapter.register(candidate, this.open)
    } catch { /* Invalid accelerators are handled like unavailable shortcuts. */ }
    if (!registered) {
      this.error = `“${candidate}” is unavailable or invalid. Your previous shortcut is unchanged. Use the tray / menu bar to open search.`
      throw new Error(this.error)
    }
    try {
      persist()
    } catch (error) {
      this.adapter.unregister(candidate)
      throw error
    }
    if (this.active) this.adapter.unregister(this.active)
    this.active = candidate
    this.error = null
  }
}
