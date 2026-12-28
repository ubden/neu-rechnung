/** PostgreSQL unter derselben Schnittstelle wie node:sqlite. Jede Firma hat ihr eigenes Schema. */
import { MessageChannel, receiveMessageOnPort, Worker } from 'node:worker_threads'
import { MIGRATIONS, type Raw } from './db.ts'
import type { Answered, Asked, Reply, Task } from './pg-worker.ts'
import { query, script, statements } from './pg-sql.ts'
import { fromFile, toFile } from './transfer.ts'

/** Tabellen, deren Nummer die Datenbank vergibt */
const NUMBERED = new Set([...MIGRATIONS.join('\n').matchAll(/CREATE TABLE (\w+) \(\s*id INTEGER PRIMARY KEY/g)].map((m) => m[1]))
const TRIGGERS = new Map<string, string>(), SCHEMA = MIGRATIONS.map((m) => script(m, TRIGGERS))
const cache = new Map<string, { sql: string; id: boolean }>()
const translate = (sql: string) => {
  let q = cache.get(sql)
  if (!q) { const table = /^\s*INSERT INTO (\w+)/.exec(sql)?.[1], id = !!table && NUMBERED.has(table); cache.set(sql, (q = { sql: query(sql) + (id ? ' RETURNING id' : ''), id })) }
  return q
}

/** Verbindung zu einem Server. Mehrere Firmen teilen sie sich. */
export class Bridge {
  /** Läuft gerade ein Vorgang? PostgreSQL nähme einen zweiten darin stillschweigend hin und schlösse mit ihm den ersten ab. */
  busy = false
  /** Der Faden antwortet nicht mehr. Weiterarbeiten wäre nur mit einem Neustart sicher. */
  dead = false; onDead?: () => void
  /** Nummer der zuletzt beantworteten Frage. Nur der Faden schreibt sie. */
  private signal = new Int32Array(new SharedArrayBuffer(4)); private asked = 0; private port; private worker: Worker
  readonly url?: string
  /** `lock`: Ein zweites Programm mit denselben Daten wird abgewiesen. `readOnly`: Diese Verbindung kann nichts ändern und sieht in einem Vorgang durchgehend denselben Stand. `thread`: nur für Tests */
  constructor(url?: string, o: { lock?: boolean; readOnly?: boolean; thread?: URL } = {}) {
    this.url = url; const { port1, port2 } = new MessageChannel()
    this.port = port1
    this.worker = new Worker(o.thread ?? new URL(import.meta.url.endsWith('.ts') ? './pg-worker.ts' : './pg-worker.mjs', import.meta.url), { workerData: { port: port2, signal: this.signal, url, lock: o.lock, readOnly: o.readOnly }, transferList: [port2], execArgv: [] })
    this.worker.unref()
  }
  call(t: Task): Reply {
    if (this.dead) throw Object.assign(new Error('the database does not answer'), { code: 'NR_DEAD' })
    const n = (this.asked = (this.asked + 1) | 0), end = Date.now() + 240_000; this.port.postMessage([n, t] satisfies Asked)
    // Ein Weckruf kann noch von der vorigen Antwort stammen. Fertig ist diese Frage erst, wenn ihre Nummer dasteht.
    for (let seen; (seen = Atomics.load(this.signal, 0)) !== n;) if (Atomics.wait(this.signal, 0, seen, Math.max(0, end - Date.now())) === 'timed-out') this.fail()
    // Gehörte die Antwort zu einer anderen Frage, stünden ab hier überall falsche Daten. Dann lieber anhalten.
    const [of, r] = (receiveMessageOnPort(this.port)?.message ?? []) as Partial<Answered>
    if (!r || of !== n) return this.fail()
    if (r.error) throw Object.assign(new Error(r.error), { code: r.code })
    return r
  }
  private fail(): never { this.dead = true; this.onDead?.(); throw Object.assign(new Error('the database does not answer'), { code: 'NR_DEAD' }) }
  stop(): Promise<number> { return this.worker.terminate() }
}

export class PgRaw implements Raw {
  isOpen = true
  private link: Bridge; private schema: string
  /** Einrichten und umstellen darf nur der Eigentümer der Tabellen. Danach übernimmt ein Benutzer, der keine Sperre entfernen kann. */
  private owner = true; private asIs: boolean
  /** `asIs`: nur lesen, was schon da ist */
  constructor(link: Bridge, schema: string, asIs = false) {
    if (!/^[a-z][a-z0-9_]{0,60}$/.test(schema)) throw new Error('schema')
    this.link = link; this.schema = schema; this.asIs = asIs; if (asIs) this.owner = false; else this.create()
  }
  private create(): void { this.send(`CREATE SCHEMA IF NOT EXISTS "${this.schema}"; CREATE TABLE IF NOT EXISTS nr_meta (key TEXT PRIMARY KEY, value BIGINT NOT NULL)`) }
  private send(sql: string, params?: unknown[]): Reply { if (!this.isOpen) throw new Error('database is not open'); return this.link.call({ sql, params, schema: this.schema, owner: this.owner }) }
  private grant(): void { this.link.call({ sql: '', schema: this.schema, owner: true, grant: true }) }
  ready(): void { if (this.asIs) return; this.grant(); this.owner = false }
  private ask(sql: string, p: unknown[]): Record<string, unknown>[] {
    const none = p.findIndex((v) => v === undefined || typeof v === 'boolean'); if (none >= 0) throw new TypeError(`Provided value cannot be bound to SQLite parameter ${none + 1}.`)
    const { fields, rows } = this.send(sql, p), names = fields!
    return rows!.map((r) => { const o: Record<string, unknown> = {}; for (let i = 0; i < names.length; i++) o[names[i]] = r[i]; return o })
  }
  private version(): number { return Number(this.ask("SELECT value FROM nr_meta WHERE key = 'version'", [])[0]?.value ?? 0) }

  exec(sql: string): void {
    const done = MIGRATIONS.indexOf(sql); if (done >= 0) { this.send(SCHEMA[done].join(';\n')); return }
    const mark = /^\s*(BEGIN|COMMIT|ROLLBACK)( IMMEDIATE)?\s*$/.exec(sql)?.[1]
    if (mark) { if ((mark === 'BEGIN') === this.link.busy) throw new Error(mark === 'BEGIN' ? 'cannot start a transaction within a transaction' : `cannot ${mark.toLowerCase()} - no transaction is active`); try { this.send(mark) } catch (e) { if (mark === 'ROLLBACK') this.link.busy = false; throw e } this.link.busy = mark === 'BEGIN'; return }
    const rest: string[] = []
    for (const s of statements(sql)) {
      const text = s.join('').trim(), v = /^PRAGMA user_version = (\d+)$/.exec(text)
      if (v) rest.push(`INSERT INTO nr_meta (key, value) VALUES ('version', ${v[1]}) ON CONFLICT (key) DO UPDATE SET value = excluded.value`)
      // Alle anderen betreffen nur die Datei von SQLite.
      else if (!text.startsWith('PRAGMA')) rest.push(...script(text, TRIGGERS))
    }
    if (rest.length) this.send(rest.join(';\n'))
  }
  prepare(sql: string): ReturnType<Raw['prepare']> {
    if (sql === 'VACUUM INTO ?') return { all: () => [], get: () => undefined, run: (file) => { toFile(this, this.version(), file as string); return { lastInsertRowid: 0 } } }
    if (sql === 'PRAGMA user_version') return { all: () => [{ user_version: this.version() }], get: () => ({ user_version: this.version() }), run: () => ({ lastInsertRowid: 0 }) }
    if (/^\s*(PRAGMA|CREATE|ALTER|DROP)\b/.test(sql)) return { all: () => [], get: () => undefined, run: () => { this.exec(sql); return { lastInsertRowid: 0 } } }
    const q = translate(sql)
    return { all: (...p) => this.ask(q.sql, p), get: (...p) => this.ask(q.sql, p)[0], run: (...p) => { const r = this.ask(q.sql, p); return { lastInsertRowid: q.id ? Number(r.at(-1)?.id ?? 0) : 0 } } }
  }
  /** Ersetzt den ganzen Bestand durch den einer Sicherung und zählt danach jede Tabelle nach. Gelingt ganz oder gar nicht. Nennt die Zahl der Zeilen. */
  load(file: string): number {
    if (this.link.busy) throw new Error('cannot start a transaction within a transaction')
    this.owner = true
    try {
      this.exec('BEGIN')
      this.send(`DROP SCHEMA "${this.schema}" CASCADE`); this.create()
      for (const m of MIGRATIONS) this.exec(m)
      this.exec(`PRAGMA user_version = ${MIGRATIONS.length}`)
      const want = fromFile(file, (sql, p) => { this.send(sql, p) }); let all = 0
      for (const [t, n] of Object.entries(want)) { const got = Number(this.ask(`SELECT count(*) n FROM ${t}`, [])[0].n); if (got !== n) throw new Error(`${t}: ${got} statt ${n} Zeilen übertragen`); all += n }
      // Die Rechte gehören noch in denselben Vorgang. Bräche die Verbindung danach ab, käme sonst niemand mehr an die Daten.
      this.grant(); this.exec('COMMIT'); this.owner = false; return all
    } catch (e) { if (this.link.busy) this.exec('ROLLBACK'); this.owner = false; throw e }
  }
  /** Entfernt den ganzen Bestand dieser Firma. */
  drop(): void { this.owner = true; this.send(`DROP SCHEMA "${this.schema}" CASCADE`); this.close() }
  close(): void { this.isOpen = false }
}
