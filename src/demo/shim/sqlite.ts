/** Dieselbe Datenbank wie im Programm, nur im Arbeitsspeicher des Browsers. */
import init, { type Database } from '@sqlite.org/sqlite-wasm'
import { existsSync, readFileSync, writeFileSync } from './fs.ts'

const sq = await init()
type Value = string | number | bigint | null | Uint8Array

class Statement {
  private db: Database; private sql: string
  constructor(db: Database, sql: string) { this.db = db; this.sql = sql }
  private walk<T>(p: unknown[], f: (s: ReturnType<Database['prepare']>) => T): T {
    const s = this.db.prepare(this.sql)
    try {
      p.forEach((v, i) => {
        if (v === undefined) throw new TypeError(`Provided value cannot be bound to SQLite parameter ${i + 1}.`)
        // Zahlen bindet Node immer als Gleitkommazahl. Ganzzahlige Spalten wandeln sie verlustfrei um.
        if (typeof v === 'number') sq.capi.sqlite3_bind_double(s.pointer!, i + 1, v)
        else s.bind(i + 1, v instanceof Uint8Array ? new Uint8Array(v.buffer, v.byteOffset, v.byteLength) : (v as Value))
      })
      return f(s)
    } finally { s.finalize() }
  }
  all(...p: unknown[]): Record<string, unknown>[] { return this.walk(p, (s) => { const out: Record<string, unknown>[] = []; while (s.step()) out.push(s.get({}) as Record<string, unknown>); return out }) }
  get(...p: unknown[]): Record<string, unknown> | undefined { return this.walk(p, (s) => (s.step() ? (s.get({}) as Record<string, unknown>) : undefined)) }
  run(...p: unknown[]): { changes: number; lastInsertRowid: number } { this.walk(p, (s) => { while (s.step()); }); return { changes: Number(sq.capi.sqlite3_changes(this.db.pointer!)), lastInsertRowid: Number(sq.capi.sqlite3_last_insert_rowid(this.db.pointer!)) } }
}

export class DatabaseSync {
  private db: Database; private path: string; private keep: boolean
  constructor(path: string, o: { readOnly?: boolean } = {}) {
    this.path = path; this.keep = !o.readOnly
    this.db = new sq.oo1.DB(':memory:')
    if (existsSync(path)) this.load(new Uint8Array(readFileSync(path) as Uint8Array)); else if (o.readOnly) throw new Error('unable to open database file'); else writeFileSync(path, new Uint8Array())
  }
  private load(b: Uint8Array): void {
    if (!b.length) return
    // Im Kopf der Datei steht WAL. Im Arbeitsspeicher gibt es das nicht.
    if (b[18] === 2) b[18] = b[19] = 1
    const p = sq.wasm.allocFromTypedArray(b), rc = sq.capi.sqlite3_deserialize(this.db.pointer!, 'main', p, b.length, b.length, sq.capi.SQLITE_DESERIALIZE_FREEONCLOSE | sq.capi.SQLITE_DESERIALIZE_RESIZEABLE)
    if (rc) throw new Error(`sqlite3_deserialize ${rc}`)
  }
  private bytes(): Uint8Array { return sq.capi.sqlite3_js_db_export(this.db.pointer!) }
  exec(sql: string): void { this.db.exec(sql) }
  prepare(sql: string): Statement {
    if (sql !== 'VACUUM INTO ?') return new Statement(this.db, sql)
    return { run: (file: string) => { writeFileSync(file, this.bytes()); return { changes: 0, lastInsertRowid: 0 } } } as unknown as Statement
  }
  close(): void { if (this.keep) writeFileSync(this.path, this.bytes()); this.db.close() }
}
