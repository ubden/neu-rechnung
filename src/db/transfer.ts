/** Überträgt einen ganzen Bestand zwischen SQLite und PostgreSQL. Eine Sicherung ist immer eine SQLite-Datei, egal woher sie kommt. */
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { APP_ID, Db, MIGRATIONS, type Raw } from './db.ts'

interface Table { name: string; columns: string[]; /** Spalten des Schlüssels in ihrer Reihenfolge */ key: string[] }
type Values = (string | number | null | Uint8Array)[]
/** Alle Tabellen, zuerst die, auf die andere verweisen */
function tables(db: DatabaseSync): Table[] {
  const names = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY rowid").all() as { name: string }[]).map((r) => r.name), out: string[] = []
  const visit = (n: string) => { if (out.includes(n)) return; for (const f of db.prepare(`PRAGMA foreign_key_list(${n})`).all() as { table: string }[]) if (f.table !== n) visit(f.table); out.push(n) }
  names.forEach(visit)
  return out.map((name) => { const c = db.prepare(`PRAGMA table_info(${name})`).all() as { name: string; pk: number }[]; return { name, columns: c.map((x) => x.name), key: c.filter((x) => x.pk).sort((a, b) => a.pk - b.pk).map((x) => x.name) } })
}
const size = (v: Values): number => v.reduce<number>((n, x) => n + (typeof x === 'string' || x instanceof Uint8Array ? x.length : 8), 0)

/** Schreibt den Bestand aus PostgreSQL in eine neue SQLite-Datei. */
export function toFile(from: Raw, version: number, path: string): void {
  const db = new DatabaseSync(path)
  try {
    db.exec('PRAGMA foreign_keys = OFF; BEGIN')
    for (const m of MIGRATIONS.slice(0, version)) db.exec(m)
    const locks = db.prepare("SELECT name, sql FROM sqlite_master WHERE type = 'trigger'").all() as { name: string; sql: string }[]
    for (const l of locks) db.exec(`DROP TRIGGER ${l.name}`)
    for (const t of tables(db)) {
      const put = db.prepare(`INSERT INTO ${t.name} (${t.columns.join(', ')}) VALUES (${t.columns.map(() => '?').join(', ')})`), add = (rows: Record<string, unknown>[]) => { for (const r of rows) put.run(...(t.columns.map((c) => r[c]) as never[])) }
      const heavy = t.columns.includes('bytes')
      if (t.key[0] !== 'id') { add(from.prepare(`SELECT * FROM ${t.name} ORDER BY ${(t.key.length ? t.key : t.columns).join(', ')}`).all() as Record<string, unknown>[]); continue }
      // Dateien nur wenige auf einmal, damit der Speicher reicht.
      for (let at: unknown = null; ;) {
        const rows = (at === null ? from.prepare(`SELECT * FROM ${t.name} ORDER BY id LIMIT ${heavy ? 20 : 1000}`).all() : from.prepare(`SELECT * FROM ${t.name} WHERE id > ? ORDER BY id LIMIT ${heavy ? 20 : 1000}`).all(at)) as Record<string, unknown>[]
        add(rows); if (rows.length < (heavy ? 20 : 1000)) break
        at = rows.at(-1)!.id
      }
    }
    for (const l of locks) db.exec(l.sql)
    const seq = from.prepare("SELECT value FROM nr_meta WHERE key = 'bank_tx'").get() as { value: number } | undefined
    if (seq) { db.exec("DELETE FROM sqlite_sequence WHERE name = 'bank_tx'"); db.prepare("INSERT INTO sqlite_sequence (name, seq) VALUES ('bank_tx', ?)").run(seq.value) }
    db.exec(`COMMIT; PRAGMA user_version = ${version}; PRAGMA application_id = ${APP_ID}`)
  } finally { db.close() }
}

/** Liest eine Sicherung und reicht sie in Häppchen an PostgreSQL weiter. Ältere Fassungen werden vorher umgestellt, die Datei selbst bleibt unberührt. Nennt die Zeilen je Tabelle. */
export function fromFile(path: string, send: (sql: string, params?: unknown[]) => void): Record<string, number> {
  const dir = mkdtempSync(join(tmpdir(), 'nr-')), copy = join(dir, 'neu-rechnung.db')
  try {
    copyFileSync(path, copy); new Db(copy).raw.close()
    const db = new DatabaseSync(copy, { readOnly: true })
    try {
      const all = tables(db), count: Record<string, number> = {}
      for (const t of all) send(`ALTER TABLE ${t.name} DISABLE TRIGGER USER`)
      for (const t of all) {
        let rows: Values[] = [], bytes = 0
        const flush = () => { if (!rows.length) return; let n = 0; send(`INSERT INTO ${t.name} (${t.columns.join(', ')}) VALUES ${rows.map((r) => `(${r.map(() => `$${++n}`).join(', ')})`).join(', ')}`, rows.flat()); rows = []; bytes = 0 }
        for (const r of db.prepare(`SELECT ${t.columns.join(', ')} FROM ${t.name} ORDER BY rowid`).iterate() as Iterable<Record<string, never>>) {
          const v = t.columns.map((c) => { const x: unknown = r[c]; return typeof x === 'string' && x.includes('\0') ? x.replaceAll('\0', '') : x }) as Values
          rows.push(v); bytes += size(v); if (bytes > 2_000_000 || rows.length * t.columns.length > 5_000) flush()
        }
        flush()
      }
      for (const t of all) send(`ALTER TABLE ${t.name} ENABLE TRIGGER USER`)
      const seq = db.prepare("SELECT seq FROM sqlite_sequence WHERE name = 'bank_tx'").get() as { seq: number } | undefined
      if (seq) send("INSERT INTO nr_meta (key, value) VALUES ('bank_tx', $1)", [seq.seq])
      for (const t of all) count[t.name] = (db.prepare(`SELECT count(*) n FROM ${t.name}`).get() as { n: number }).n
      return count
    } finally { db.close() }
  } finally { rmSync(dir, { recursive: true, force: true }) }
}
