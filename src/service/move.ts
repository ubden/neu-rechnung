/** Umzug zwischen Rechner und Server. Danach bleibt der alte Stand nur zum Nachschlagen, sonst vergäben zwei Programme dieselben Rechnungsnummern. */
import { basename } from 'node:path'
import { AppError } from '../core/errors.ts'
import { Db } from '../db/db.ts'
import type { App } from './app.ts'
import { cardPending } from './cards.ts'
import type { Moved } from './types.ts'

export const moved = (app: App): Moved | null => app.setting<Moved>('moved') ?? null
/** Schreibt die Datei zum Mitnehmen. Gesperrt wird vorher: Was danach noch dazukäme, fehlte in der Datei. */
export async function moveOut(app: App, path: string): Promise<void> {
  if (moved(app)) throw new AppError('moved')
  if (cardPending(app)) throw new AppError('card_open')
  if (app.db.get('SELECT 1 x FROM till_tse WHERE retired_at IS NULL LIMIT 1')) throw new AppError('server_till')
  app.db.tx(() => { app.setSetting('moved', { at: new Date().toISOString(), name: basename(path) } satisfies Moved); app.db.audit('move', 'database', null, { name: basename(path) }) })
  try { await app.backupSoon(path); Db.check(path) } catch (e) { moveBack(app); throw e }
}
/** Hier weiterarbeiten. Die Entscheidung bleibt im Protokoll. */
export function moveBack(app: App): void {
  if (!moved(app)) return
  app.db.tx(() => { app.db.run("DELETE FROM settings WHERE key = 'moved'"); app.db.audit('move_back', 'database', null, {}) })
}
