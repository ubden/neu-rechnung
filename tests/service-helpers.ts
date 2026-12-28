import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { inflateRawSync } from 'node:zlib'
import { DatabaseSync } from 'node:sqlite'
import { App, type AppOptions } from '../src/service/app.ts'
import { sha256 } from '../src/db/db.ts'
import { type Bridge, PgRaw } from '../src/db/pg.ts'
import { company, newValidator } from './helpers.ts'
import { newBridge } from './pg-real.ts'

const v = newValidator()
export const tempDir = () => mkdtempSync(join(tmpdir(), 'nr-test-'))
export const secrets = { encrypt: async (s: string) => `enc:${Buffer.from(s).toString('base64')}`, decrypt: async (s: string) => Buffer.from(s.slice(4), 'base64').toString() }
/** Tests sprechen nur mit diesem Rechner. */
export const local: typeof fetch = async (u, i) => { if (!/^https?:\/\/127\.0\.0\.1:/.test(String(u))) throw new Error(`Kein Netz im Test: ${u}`); return fetch(u, i) }
/** Mit NR_DB=pg laufen dieselben Tests auf PostgreSQL. NR_PG nennt einen Server, sonst springt die eingebaute Testdatenbank ein. */
export const onPg = process.env.NR_DB === 'pg'
let bridge: Bridge | undefined
/** Liegt am Platz der Datenbank eine Datei, wird sie eingelesen. So prüfen dieselben Tests auch den Umzug älterer Fassungen auf den Server. */
export const database = onPg ? (path: string) => { const raw = new PgRaw((bridge ??= newBridge()), `t_${sha256(path).slice(0, 20)}`); if (existsSync(path)) { raw.load(path); rmSync(path) } return raw } : undefined
/** SQLite-Datei mit dem ganzen Bestand. Auf PostgreSQL ist das eine Sicherung. */
export const dbFile = (app: App): string => { if (onPg) app.snapshot(app.db.path); else app.db.raw.exec('PRAGMA wal_checkpoint(TRUNCATE)'); return app.db.path }
/** Nimmt als Eigentümer der Datenbank einen Schutz weg, um einen Eingriff von außen nachzustellen. Das Programm selbst kann das auf dem Server nicht. */
export const tamper = (app: App, sql: string): void => { const raw = app.db.raw as unknown as { owner?: boolean }; if (onPg) raw.owner = true; try { app.db.raw.exec(sql) } finally { if (onPg) raw.owner = false } }
export const newApp = (o: { dataDir?: string; setup?: boolean; tseUrl?: string; devices?: AppOptions['devices']; shops?: AppOptions['shops']; bankUrl?: string; elster?: AppOptions['elster']; fetch?: typeof fetch; actor?: AppOptions['actor'] } = {}) => {
  const app = new App({ dataDir: o.dataDir ?? tempDir(), fontsDir: 'resources/fonts', secrets, validate: (b, n) => v.validate(b, n), tseUrl: o.tseUrl, devices: { lan: false, zvt: [], epson: [], ...o.devices }, shops: o.shops, bankUrl: o.bankUrl, elster: o.elster, actor: o.actor, fetch: o.fetch ?? local, database })
  if (o.setup !== false) app.saveCompany(company)
  return app
}
/** Bringt eine Datenbank auf den Stand einer älteren Fassung zurück, um die Umstellung mit echten Daten zu prüfen. */
export const older = (app: App, v: 8 | 9 | 10): void => {
  let raw = app.db.raw; if (onPg) { const f = dbFile(app); raw.close(); raw = new DatabaseSync(f) as typeof raw }
  raw.exec(`DROP TRIGGER vat_returns_locked_e; DROP TABLE elster_ops; ALTER TABLE documents DROP COLUMN rev; ALTER TABLE documents DROP COLUMN saved_by; ALTER TABLE documents DROP COLUMN ready; ALTER TABLE times DROP COLUMN owner; DROP INDEX times_once; ALTER TABLE times DROP COLUMN once; DROP TRIGGER entries_incoming_i; DROP TRIGGER entries_incoming_u; DROP TRIGGER entries_closed_u; DROP TRIGGER payments_closed_u; DROP TRIGGER entry_files_closed_u; DROP TRIGGER bank_tx_closed_d; DROP TRIGGER payments_locked_r; DROP TRIGGER entries_locked_r;
    DROP VIEW live_payments; DROP VIEW live_entries; DROP INDEX payments_undoes; DROP INDEX entries_undoes; ALTER TABLE payments DROP COLUMN undoes; ALTER TABLE entries DROP COLUMN undoes; DROP INDEX entries_incoming; CREATE UNIQUE INDEX entries_incoming ON entries(incoming_id) WHERE incoming_id IS NOT NULL AND voided = 0;
    DROP TABLE history; DROP TABLE closings; DROP TABLE procedures; ALTER TABLE audit DROP COLUMN actor`)
  // Die alte Fassung hat Änderungen an Stammdaten nicht festgehalten. Ihre Kette kommt ohne diese Zeilen aus.
  const locks = raw.prepare("SELECT name, sql FROM sqlite_master WHERE type = 'trigger' AND tbl_name = 'audit'").all() as { name: string; sql: string }[]
  for (const l of locks) raw.exec(`DROP TRIGGER ${l.name}`)
  raw.exec("DELETE FROM audit WHERE detail LIKE '%\"state\":\"%'")
  let prev = '0'.repeat(64)
  for (const r of raw.prepare('SELECT id, at, action, entity, entity_id, detail FROM audit ORDER BY id').all() as Record<string, string>[]) { const hash = sha256([prev, r.at, r.action, r.entity, r.entity_id ?? '', r.detail].join('\n')); raw.prepare('UPDATE audit SET prev = ?, hash = ? WHERE id = ?').run(prev, hash, r.id); prev = hash }
  for (const l of locks) raw.exec(l.sql)
  if (v < 10) raw.exec("DROP TRIGGER payments_locked_a; DROP INDEX payments_cash; ALTER TABLE payments DROP COLUMN cash_id; ALTER TABLE payments DROP COLUMN account; DROP TABLE cash_book; DROP TABLE bank_balances; DELETE FROM settings WHERE key = 'accounts'")
  if (v < 9) raw.exec('DROP TABLE vat_returns; ALTER TABLE entries DROP COLUMN vat')
  raw.exec(`PRAGMA user_version = ${v}`); raw.close()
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
