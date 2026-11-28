import type { Command } from './commands'
import type { ConflictStrategy, ImportReport } from './imports'
import type { Library } from './model'

export type View = 'search' | 'library' | 'settings' | 'transfer'
export type Status = { activeHotkey: string | null; hotkeyError: string | null; canUndo: boolean; platform: string }
export type Snapshot = { library: Library; status: Status }
export type Result<T> = { ok: true; value: T } | { ok: false; error: string }
export type Preview = ImportReport & { token: string; filename: string }

export interface DesktopApi {
  snapshot(): Promise<Result<Snapshot>>
  command(command: Command): Promise<Result<Snapshot>>
  copy(id: string, values: Record<string, string>): Promise<Result<void>>
  hide(): Promise<Result<void>>
  open(view: View): Promise<Result<void>>
  previewImport(): Promise<Result<Preview | null>>
  applyImport(token: string, strategy: ConflictStrategy, mode: 'merge' | 'restore'): Promise<Result<Snapshot>>
  exportBackup(): Promise<Result<boolean>>
  onChanged(callback: (snapshot: Snapshot) => void): () => void
  onOpen(callback: (view: View) => void): () => void
}

export async function unwrap<T>(result: Promise<Result<T>>): Promise<T> {
  const value = await result
  if (!value.ok) throw new Error(value.error)
  return value.value
}

declare global {
  interface Window { parasedock: DesktopApi }
}
