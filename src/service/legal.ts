import { existsSync, readFileSync } from 'node:fs'
import { arch, release, type, version } from 'node:os'
import { join } from 'node:path'
import { AppError } from '../core/errors.ts'
import type { App } from './app.ts'

const FILES = { licence: ['LICENSE.txt', 'LICENSE'], parts: ['THIRD_PARTY_NOTICES.txt', 'THIRD_PARTY_NOTICES.md'] }
export type LegalFile = keyof typeof FILES
/** Lizenztexte liegen im fertigen Programm neben den Schriften, beim Entwickeln im Projektordner. */
export function legalText(app: App, which: LegalFile): string {
  if (!Object.hasOwn(FILES, which)) throw new AppError('not_found')
  const [packed, source] = FILES[which], at = [join(app.opt.fontsDir, '..', packed), join(app.opt.fontsDir, '../..', source)].find((p) => existsSync(p))
  if (!at) throw new AppError('not_found')
  return readFileSync(at, 'utf8')
}
/** Betriebssystem in einer Zeile, für Rückfragen */
export const systemName = () => `${process.platform === 'win32' ? version() : `${type() === 'Darwin' ? 'macOS, Darwin' : type()} ${release()}`} (${arch()})`
