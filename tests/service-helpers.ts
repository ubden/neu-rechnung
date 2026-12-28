import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { inflateRawSync } from 'node:zlib'
import { App, type AppOptions } from '../src/service/app.ts'
import { sha256 } from '../src/db/db.ts'
import { company, newValidator } from './helpers.ts'

const v = newValidator()
export const tempDir = () => mkdtempSync(join(tmpdir(), 'nr-test-'))
export const secrets = { encrypt: async (s: string) => `enc:${Buffer.from(s).toString('base64')}`, decrypt: async (s: string) => Buffer.from(s.slice(4), 'base64').toString() }
/** Tests sprechen nur mit diesem Rechner. */
const local: typeof fetch = async (u, i) => { if (!/^https?:\/\/127\.0\.0\.1:/.test(String(u))) throw new Error(`Kein Netz im Test: ${u}`); return fetch(u, i) }
export const newApp = (o: { dataDir?: string; setup?: boolean; tseUrl?: string; devices?: AppOptions['devices']; shops?: AppOptions['shops']; actor?: AppOptions['actor'] } = {}) => {
  const app = new App({ dataDir: o.dataDir ?? tempDir(), fontsDir: 'resources/fonts', secrets, validate: (b, n) => v.validate(b, n), tseUrl: o.tseUrl, devices: { lan: false, zvt: [], epson: [], ...o.devices }, shops: o.shops, actor: o.actor, fetch: local })
  if (o.setup !== false) app.saveCompany(company)
  return app
}
/** Bringt eine Datenbank auf den Stand einer älteren Fassung zurück, um die Umstellung mit echten Daten zu prüfen. */
export const older = (app: App, v: 8 | 9 | 10): void => {
  app.db.raw.exec(`DROP TRIGGER entries_incoming_i; DROP TRIGGER entries_incoming_u; DROP TRIGGER entries_closed_u; DROP TRIGGER payments_closed_u; DROP TRIGGER entry_files_closed_u; DROP TRIGGER bank_tx_closed_d; DROP TRIGGER payments_locked_r; DROP TRIGGER entries_locked_r;
    DROP VIEW live_payments; DROP VIEW live_entries; DROP INDEX payments_undoes; DROP INDEX entries_undoes; ALTER TABLE payments DROP COLUMN undoes; ALTER TABLE entries DROP COLUMN undoes; DROP INDEX entries_incoming; CREATE UNIQUE INDEX entries_incoming ON entries(incoming_id) WHERE incoming_id IS NOT NULL AND voided = 0;
    DROP TABLE history; DROP TABLE closings; DROP TABLE procedures; ALTER TABLE audit DROP COLUMN actor`)
  // Die alte Fassung hat Änderungen an Stammdaten nicht festgehalten. Ihre Kette kommt ohne diese Zeilen aus.
  const locks = app.db.raw.prepare("SELECT name, sql FROM sqlite_master WHERE type = 'trigger' AND tbl_name = 'audit'").all() as { name: string; sql: string }[]
  for (const l of locks) app.db.raw.exec(`DROP TRIGGER ${l.name}`)
  app.db.raw.exec("DELETE FROM audit WHERE detail LIKE '%\"state\":\"%'")
  let prev = '0'.repeat(64)
  for (const r of app.db.raw.prepare('SELECT id, at, action, entity, entity_id, detail FROM audit ORDER BY id').all() as Record<string, string>[]) { const hash = sha256([prev, r.at, r.action, r.entity, r.entity_id ?? '', r.detail].join('\n')); app.db.raw.prepare('UPDATE audit SET prev = ?, hash = ? WHERE id = ?').run(prev, hash, r.id); prev = hash }
  for (const l of locks) app.db.raw.exec(l.sql)
  if (v < 10) app.db.raw.exec("DROP TRIGGER payments_locked_a; DROP INDEX payments_cash; ALTER TABLE payments DROP COLUMN cash_id; ALTER TABLE payments DROP COLUMN account; DROP TABLE cash_book; DROP TABLE bank_balances; DELETE FROM settings WHERE key = 'accounts'")
  if (v < 9) app.db.raw.exec('DROP TABLE vat_returns; ALTER TABLE entries DROP COLUMN vat')
  app.db.raw.exec(`PRAGMA user_version = ${v}`); app.db.raw.close()
}
/** Liest ein ZIP über das Inhaltsverzeichnis, unabhängig vom eigenen Schreiber. */
export const unzip = (bytes: Uint8Array): Record<string, Uint8Array> => {
  const b = Buffer.from(bytes), out: Record<string, Uint8Array> = {}, end = b.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]))
  let p = b.readUInt32LE(end + 16)
  for (let n = b.readUInt16LE(end + 10); n > 0; n--) {
    const len = b.readUInt16LE(p + 28), at = b.readUInt32LE(p + 42), start = at + 30 + b.readUInt16LE(at + 26) + b.readUInt16LE(at + 28), raw = b.subarray(start, start + b.readUInt32LE(p + 20))
    out[b.toString('utf8', p + 46, p + 46 + len)] = b.readUInt16LE(p + 10) ? inflateRawSync(raw) : raw
    p += 46 + len + b.readUInt16LE(p + 30) + b.readUInt16LE(p + 32)
  }
  return out
}
