import { AppError } from '../core/errors.ts'
import type { App } from './app.ts'
import type { Contact, ContactUse } from './types.ts'
import { allTimers } from './times.ts'

/** Woran ein Kunde noch hängt. Belege aus Shops und alte Entwürfe kennen oft nur den Namen, im Zweifel zählen sie mit. */
export function contactUse(app: App, id: number): ContactUse {
  const row = app.db.get<{ data: string }>('SELECT data FROM contacts WHERE id = ?', id)
  if (!row) throw new AppError('not_found')
  const name = (JSON.parse(row.data) as Contact).name.trim(), n = (sql: string) => app.db.get<{ n: number }>(sql, id, name)!.n, own = (col: string, by: string) => `(${col} = ? OR (${col} IS NULL AND trim(${by}) = ?))`
  return {
    final: n(`SELECT count(*) n FROM documents WHERE status = 'final' AND ${own('contact_id', 'partner')}`),
    drafts: n(`SELECT count(*) n FROM documents WHERE status <> 'final' AND ${own('contact_id', 'partner')}`),
    recurring: n(`SELECT count(*) n FROM recurring WHERE ${own("json_extract(data, '$.contactId')", "json_extract(data, '$.partner.name')")}`),
    times: n(`SELECT count(*) n FROM times WHERE ${own('contact_id', 'customer')}`) + allTimers(app).filter((t) => t.contactId === id || (!t.contactId && t.customer.trim() === name)).length,
    measures: n(`SELECT count(*) n FROM measures WHERE ${own('contact_id', 'customer')}`),
  }
}
/** Löscht einen Kunden, an dem nichts mehr hängt. Seine Nummer wird nicht wieder vergeben, sonst könnte ein offenes Fenster den nächsten Kunden treffen. */
export function deleteContact(app: App, id: number): void {
  app.db.tx(() => {
    if (Object.values(contactUse(app, id)).some((n) => n > 0)) throw new AppError('contact_used')
    app.db.run('DELETE FROM contacts WHERE id = ?', id)
    // Seine früheren Angaben gehen mit. Im Protokoll bleiben nur Prüfsummen, aus denen sich nichts ablesen lässt.
    app.db.run("DELETE FROM history WHERE entity = 'contact' AND entity_id = ?", String(id))
    app.setSetting('contactSeq', Math.max(id, app.setting<number>('contactSeq') ?? 0))
    app.db.audit('contact_delete', 'contacts', id)
  })
  // Auch das Schreibprotokoll der Datenbank soll die Angaben nicht länger enthalten.
  app.db.raw.exec('PRAGMA wal_checkpoint(TRUNCATE)')
}
