/** Dateien auf dem Weg zum oder vom Browser. Sie liegen kurz auf der Platte statt im Speicher und gehören immer zu genau einer Sitzung. */
import { randomBytes } from 'node:crypto'
import { createWriteStream, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import type { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { AppError } from '../core/errors.ts'
import { safeName } from '../service/zip.ts'

export interface Kept { token: string; path: string; name: string; owner: string; until: number }
const LIFE = 10 * 60_000

export class Files {
  private list = new Map<string, Kept>(); private dir: string; private now: () => number
  /** Beim Start ist der Ordner leer. Was ein Absturz liegen ließ, verschwindet hier. */
  constructor(dir: string, now: () => number = Date.now) { this.dir = dir; this.now = now; rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true, mode: 0o700 }) }
  reserve(owner: string, name: string): Kept {
    this.sweep()
    const token = randomBytes(24).toString('base64url'), at = join(this.dir, token), clean = safeName(basename(name.replaceAll('\\', '/'))) || 'Datei'
    mkdirSync(at); const f = { token, name: clean, path: join(at, clean), owner, until: this.now() + LIFE }
    this.list.set(token, f); return f
  }
  put(owner: string, name: string, bytes: Uint8Array): Kept { const f = this.reserve(owner, name); writeFileSync(f.path, bytes); return f }
  /** Nimmt eine Datei auf, die schon auf der Platte liegt. */
  adopt(owner: string, name: string, path: string): Kept { const f = this.reserve(owner, name); renameSync(path, f.path); return f }
  async receive(owner: string, name: string, from: Readable, max: number): Promise<Kept> {
    const f = this.reserve(owner, name); let n = 0
    try {
      await pipeline(from, async function* (src: AsyncIterable<Buffer>) { for await (const c of src) { n += c.length; if (n > max) throw new AppError('too_big'); yield c } }, createWriteStream(f.path, { mode: 0o600 }))
      return f
    } catch (e) { this.drop(f.token); throw e }
  }
  /** Nur die Sitzung, für die eine Datei bestimmt ist, bekommt sie. */
  find(owner: string, token: string): Kept | undefined { this.sweep(); const f = this.list.get(token); return f && f.owner === owner ? f : undefined }
  drop(token: string): void { if (this.list.delete(token)) rmSync(join(this.dir, token), { recursive: true, force: true }) }
  sweep(): void { const t = this.now(); for (const f of this.list.values()) if (f.until < t) this.drop(f.token) }
}
