import { mkdirSync, openSync, writeFileSync, fsyncSync, closeSync, renameSync, readFileSync, existsSync, unlinkSync } from 'node:fs'
import { dirname } from 'node:path'
import { MAX_FILE_BYTES, initialLibrary, stateSchema, type Library } from '../core/model'

export class LibraryStore {
  private state: Library
  constructor(readonly path: string, platform: string) {
    if (existsSync(path)) {
      const file = readFileSync(path)
      if (file.byteLength > MAX_FILE_BYTES) throw new Error('Library exceeds the 5 MiB limit. Your file has been preserved.')
      this.state = stateSchema.parse(JSON.parse(file.toString('utf8')))
    } else {
      this.state = initialLibrary(platform)
      this.save(this.state)
    }
  }
  read(): Library {
    return structuredClone(this.state)
  }
  save(value: Library) {
    const parsed = stateSchema.parse(value)
    const content = JSON.stringify(parsed, null, 2)
    if (Buffer.byteLength(content) > MAX_FILE_BYTES) throw new Error('Library exceeds the 5 MiB limit.')
    mkdirSync(dirname(this.path), { recursive: true, mode: 0o700 })
    const temporary = `${this.path}.${process.pid}.tmp`
    let descriptor: number | undefined
    try {
      descriptor = openSync(temporary, 'w', 0o600)
      writeFileSync(descriptor, content, 'utf8')
      fsyncSync(descriptor)
      closeSync(descriptor)
      descriptor = undefined
      renameSync(temporary, this.path)
      this.state = parsed
    } finally {
      if (descriptor !== undefined) closeSync(descriptor)
      if (existsSync(temporary)) unlinkSync(temporary)
    }
  }
}
