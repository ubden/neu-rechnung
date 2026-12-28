/** Spricht in einem eigenen Faden mit PostgreSQL. Der Hauptfaden wartet auf jede Antwort, deshalb bleiben die Dienste so einfach wie mit SQLite. */
import { createHash, createHmac, pbkdf2Sync, randomBytes } from 'node:crypto'
import { Duplex } from 'node:stream'
import { isMainThread, workerData, type MessagePort } from 'node:worker_threads'
import pg from 'pg'
import { parseIntoClientConfig } from 'pg-connection-string'
import { SUPPORT } from './pg-sql.ts'

export interface Setup { port: MessagePort; signal: Int32Array; /** Verbindung zum Server, leer für die eingebaute Testdatenbank */ url?: string; /** Nur ein Programm darf mit diesen Daten arbeiten */ lock?: boolean; readOnly?: boolean }
export interface Task {
  sql: string; params?: unknown[]; schema: string
  /** Anlegen, umstellen und wiederherstellen darf nur, wem die Tabellen gehören. */ owner?: boolean
  /** Gibt die Tabellen dieses Schemas für die tägliche Arbeit frei: lesen und schreiben, aber keine Sperre entfernen */ grant?: boolean
}
export interface Reply { fields?: string[]; rows?: unknown[][]; error?: string; code?: string }
/** Frage und Antwort tragen dieselbe Nummer. */
export type Asked = [n: number, task: Task]
export type Answered = [n: number, reply: Reply]

/** Zahlen kommen als Zahl zurück, Ja und Nein wie in SQLite als 1 und 0. */
const PARSE: Record<number, (v: string) => unknown> = { 16: (v) => (v === 't' ? 1 : 0), 20: Number, 21: Number, 23: Number, 700: Number, 701: Number, 1700: Number }
const types = { getTypeParser: ((id: number, format: string) => (format === 'binary' ? (v: unknown) => v : PARSE[id] ?? pg.types.getTypeParser(id))) as never }
const fault = (code: string, text: string) => Object.assign(new Error(text), { code }), codeOf = (e: unknown) => (e as { code?: string }).code
const name = (s: string) => `"${s.replaceAll('"', '""')}"`

/** Verbindet denselben Treiber statt mit einem Server mit der eingebauten Testdatenbank. */
async function wire(): Promise<Duplex> {
  const { PGlite } = await import('@electric-sql/pglite'), db = await PGlite.create()
  let greeted = false
  const send = (l: { chunk: Buffer }[], done: (e?: Error) => void) => {
    // Auf die Begrüßung antwortet sonst der Server: angemeldet und bereit.
    if (!greeted) { greeted = true; s.push(Buffer.from([82, 0, 0, 0, 8, 0, 0, 0, 0, 90, 0, 0, 0, 5, 73])); done(); return }
    db.execProtocolRaw(Buffer.concat(l.map((x) => x.chunk))).then((r) => { s.push(Buffer.from(r)); done() }, done)
  }
  const s = new Duplex({ read() {}, write: (chunk: Buffer, _, done) => send([{ chunk }], done), writev: send as never })
  const self = () => s
  return Object.assign(s, { setNoDelay: self, setKeepAlive: self, ref: self, unref: self, connect: () => { setImmediate(() => s.emit('connect')); return s } })
}

/** So legt PostgreSQL ein Passwort selbst ab. Als Klartext stünde es womöglich im Protokoll des Servers. */
export function verifier(password: string, salt: Buffer = randomBytes(16), rounds = 4096): string {
  const salted = pbkdf2Sync(password, salt, rounds, 32, 'sha256'), mac = (k: Buffer, s: string) => createHmac('sha256', k).update(s).digest()
  return `SCRAM-SHA-256$${rounds}:${salt.toString('base64')}$${createHash('sha256').update(mac(salted, 'Client Key')).digest('base64')}:${mac(salted, 'Server Key').toString('base64')}`
}

/** Jede Abfrage wird nur einmal zerlegt und geplant. Nach Änderungen am Aufbau der Tabellen beginnt die Liste neu. */
const KEEP = 500
/** Meldet die Datenbank einen Fehler, steht die Verbindung noch. Alles andere und jedes FATAL heißt: weg. */
const broken = (e: unknown): boolean => { const s = (e as { severity?: string }).severity; return (!s || s === 'FATAL' || s === 'PANIC') && codeOf(e) !== 'NR_ROLLBACK' }

/** Eine Anmeldung bei der Datenbank. Nach einem Abbruch verbindet sich der nächste Aufruf neu. */
class Line {
  /** Ein Vorgang läuft. */ open = false
  /** Der Aufbau der Tabellen hat sich geändert. */ stale = false
  /** Die Verbindung brach mitten im Vorgang ab, der Server hat ihn also verworfen. */ private lost = false
  private names = new Map<string, string>(); private round = 0; private schema = ''; private role: string | null = null
  private link?: Promise<pg.Client>; private current?: pg.Client; private config: () => Promise<pg.ClientConfig>; private start: (c: pg.Client) => Promise<void>; private real: boolean
  constructor(config: () => Promise<pg.ClientConfig>, start: (c: pg.Client) => Promise<void>, real: boolean) { this.config = config; this.start = start; this.real = real }

  private drop(c: pg.Client): void { if (!this.real || c !== this.current) return; this.link = this.current = undefined; if (this.open) this.lost = true; this.open = false; c.end().catch(() => undefined) }
  private async connect(): Promise<pg.Client> {
    const c = new pg.Client({ ...await this.config(), types })
    c.on('error', () => { this.drop(c) }); c.on('end', () => { this.drop(c) })
    this.current = c; this.names = new Map(); this.round++; this.schema = this.role = ''
    try { await c.connect(); await this.start(c); return c } catch (e) { this.drop(c); throw e }
  }
  /** Meldet sich an, falls das noch nicht geschehen ist. */
  async client(): Promise<pg.Client> { try { return await (this.link ??= this.connect()) } catch (e) { this.link = undefined; throw e } }
  close(): void { if (this.current && !this.open) this.drop(this.current) }
  private async forget(c: pg.Client): Promise<void> { this.stale = false; if (!this.names.size) return; this.names = new Map(); this.round++; await c.query('DEALLOCATE ALL') }

  private async run(c: pg.Client, m: Task, role: string): Promise<Reply> {
    const mark = m.params ? undefined : /^(BEGIN|COMMIT|ROLLBACK)$/.exec(m.sql)?.[1], end = mark === 'COMMIT' || mark === 'ROLLBACK'
    // In einem gescheiterten Vorgang nimmt die Datenbank nur noch dessen Ende an.
    if (!end && role !== this.role) { await c.query(role ? `SET ROLE ${name(role)}` : 'RESET ROLE'); this.role = role }
    // Temporäre Tabellen stehen zuletzt, damit keine eine echte verdeckt.
    if (!end && m.schema !== this.schema) { await c.query(`SET search_path TO ${name(m.schema)}, nr, pg_temp`); this.schema = m.schema }
    if (!m.params) {
      const r = await c.query(m.sql); if (mark) this.open = mark === 'BEGIN'
      // Beim Zurücknehmen gilt auch wieder die Einstellung von vorher.
      if (end && r.command === 'ROLLBACK') { this.schema = ''; this.role = null }
      // Nach einem Fehler macht PostgreSQL aus COMMIT ohne ein Wort ein ROLLBACK. Das darf nicht als gespeichert gelten.
      if (mark === 'COMMIT' && r.command === 'ROLLBACK') throw fault('NR_ROLLBACK', 'transaction was rolled back')
      if (!mark || mark === 'ROLLBACK') await this.forget(c)
      return {}
    }
    if (this.stale || this.names.size >= KEEP) await this.forget(c)
    const key = `${m.schema} ${m.sql}`; let q = this.names.get(key); if (!q) this.names.set(key, (q = `q${this.round}_${this.names.size}`))
    const r = await c.query({ name: q, text: m.sql, values: m.params.map((p) => (p instanceof Uint8Array ? Buffer.from(p.buffer, p.byteOffset, p.byteLength) : p)), rowMode: 'array' })
    return { fields: r.fields.map((f) => f.name), rows: r.rows as unknown[][] }
  }
  async work(m: Task, role = ''): Promise<Reply> {
    if (this.lost) { if (m.sql !== 'ROLLBACK') throw fault('NR_LOST', 'connection to the database was lost'); this.lost = false; return {} }
    // Was noch nichts geändert haben kann, darf es nach einem Abbruch einmal neu versuchen.
    const again = !this.open && (m.sql === 'BEGIN' || (!!m.params && /^\s*SELECT\b/i.test(m.sql)))
    for (let i = 0; ; i++) {
      const c = await this.client()
      try { return await this.run(c, m, role) } catch (e) {
        if (!this.real || !broken(e)) throw e
        this.drop(c)
        // Ohne Verbindung verwirft der Server den Vorgang von selbst. Beim Speichern weiß dagegen niemand, ob es noch geklappt hat.
        if (m.sql === 'ROLLBACK') { this.lost = false; return {} }
        if (m.sql === 'COMMIT') throw fault('NR_UNSURE', 'connection was lost while saving')
        if (i || !again) throw e
      }
    }
  }
}

/** Wer die Tabellen besitzt, und wer damit arbeitet. Auf der eingebauten Testdatenbank teilen sich beide eine Verbindung. */
interface Lines { owner: Line; work: Line; /** Eingeschränkter Benutzer, leer, wenn die Datenbank keinen erlaubt */ role: string; shared: boolean }
/** Mehrere Programme zugleich dürfen sich beim Einrichten nicht in die Quere kommen. */
const ALONE = 'SELECT pg_advisory_xact_lock(727401, 2);'

const nothing = async () => undefined
function access(url: string): { base: pg.ClientConfig; role: string; password: string } {
  const base: pg.ClientConfig = { ...parseIntoClientConfig(url), keepAlive: true, connectionTimeoutMillis: 10_000, query_timeout: 170_000, application_name: 'neu-rechnung' }
  const role = `${base.database ?? base.user ?? 'neurechnung'}_arbeit`.slice(0, 63), secret = typeof base.password === 'string' && base.password ? base.password : randomBytes(32)
  return { base, role, password: createHmac('sha256', secret).update(`neu-rechnung ${role}`).digest('base64url') }
}
/**
 * Die tägliche Arbeit läuft unter einem Benutzer, dem nichts gehört: Er kann keine Sperre abschalten, keine Tabelle leeren und nichts am Aufbau ändern.
 * Er entsteht beim ersten Start von selbst. Sein Passwort ergibt sich aus dem des Eigentümers und steht deshalb nirgends.
 */
async function server(url: string, lock?: boolean): Promise<Lines> {
  const { base, password, ...a } = access(url), hold = async (c: pg.Client) => {
    // Nach einem Abbruch hält der Server die alte Sperre manchmal noch einen Moment.
    if (lock) for (let i = 0; ; i++) { if ((await c.query<{ ok: number }>('SELECT pg_try_advisory_lock(727401, 1) ok')).rows[0].ok) break; if (i >= 5) throw fault('NR_LOCK', 'another instance is running'); await new Promise((ok) => { setTimeout(ok, 1000) }) }
  }
  let role = a.role, work: Line
  const owner = new Line(async () => base, nothing, true), limited = new Line(async () => ({ ...base, user: role, password }), hold, true)
  try { await limited.client(); work = limited } catch (e) {
    // 28: kein Zugang mit diesem Namen oder Passwort. Dann legt der Eigentümer ihn an oder gibt ihm das neue Passwort.
    if (!codeOf(e)?.startsWith('28')) throw e
    const c = await owner.client()
    try {
      await c.query(`${ALONE} DO $nr$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${role.replaceAll("'", "''")}') THEN CREATE ROLE ${name(role)}; END IF; END $nr$; ALTER ROLE ${name(role)} LOGIN PASSWORD '${verifier(password)}'`)
      await limited.client(); work = limited
    } catch (x) {
      // Manche Anbieter erlauben keine weiteren Benutzer. Dann schützen nur die Sperren in den Tabellen selbst.
      if (codeOf(x) !== '42501' && !codeOf(x)?.startsWith('28')) throw x
      role = ''; work = new Line(async () => base, hold, true); await work.client()
    }
  }
  const line = role ? owner : work
  await (await line.client()).query(`${ALONE} ${SUPPORT} ${role ? `GRANT USAGE ON SCHEMA nr TO ${name(role)}` : ''}`)
  return { owner: line, work, role, shared: !role }
}
function builtIn(): Lines {
  const role = 'nr_arbeit', line = new Line(async () => { const stream = await wire(); return { stream: () => stream as never, user: 'postgres' } }, async (c) => { await c.query(`${SUPPORT} CREATE ROLE ${role}; GRANT USAGE ON SCHEMA nr TO ${role}`) }, false)
  return { owner: line, work: line, role, shared: true }
}

/** Zweite Verbindung neben der des Programms, das schon alles eingerichtet hat. Sie kann nichts ändern, und in einem Vorgang bleibt der Stand gleich. */
async function reader(url: string): Promise<Lines> {
  const { base, role, password } = access(url), config = { ...base, options: '-c default_transaction_read_only=on -c default_transaction_isolation=repeatable\\ read' }
  let line = new Line(async () => ({ ...config, user: role, password }), nothing, true)
  try { await line.client() } catch (e) { if (!codeOf(e)?.startsWith('28')) throw e; line = new Line(async () => config, nothing, true) }
  return { owner: line, work: line, role: '', shared: true }
}

function serve({ port, signal, url, lock, readOnly }: Setup): void {
  let lines: Promise<Lines> | undefined, idle: NodeJS.Timeout | undefined
  const work = async (m: Task): Promise<Reply> => {
    const l = await (lines ??= url ? readOnly ? reader(url) : server(url, lock) : Promise.resolve(builtIn())).catch((e: unknown) => { lines = undefined; throw e })
    const mine = m.owner ? l.owner : l.work, other = m.owner ? l.work : l.owner
    if (m.grant) { if (!l.role) return {}; m = { ...m, sql: `GRANT USAGE ON SCHEMA ${name(m.schema)} TO ${name(l.role)}; GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA ${name(m.schema)} TO ${name(l.role)}` } }
    // Zwei offene Vorgänge zugleich wüssten nichts voneinander.
    if (!l.shared && other.open) throw fault('NR_MIX', 'cannot change the user within a transaction')
    if (m.owner && !m.params) l.work.stale = true
    try { return await mine.work(m, l.shared && l.role && !m.owner ? l.role : '') } finally {
      // Der Eigentümer bleibt nur so lange angemeldet, wie er gebraucht wird.
      if (m.owner && !l.shared) { clearTimeout(idle); idle = setTimeout(() => { l.owner.close() }, 5000) }
    }
  }
  port.on('message', ([n, m]: Asked) => { void work(m).catch((e: unknown): Reply => ({ error: (e as Error).message || String(e), code: codeOf(e) })).then((r) => { port.postMessage([n, r] satisfies Answered); Atomics.store(signal, 0, n); Atomics.notify(signal, 0) }) })
}
if (!isMainThread && (workerData as Setup | null)?.signal) serve(workerData as Setup)
