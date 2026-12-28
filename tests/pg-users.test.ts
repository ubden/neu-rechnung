import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Db, MIGRATIONS } from '../src/db/db.ts'
import { Bridge, PgRaw } from '../src/db/pg.ts'
import { verifier } from '../src/db/pg-worker.ts'
import { toApiError } from '../src/service/api.ts'
import { App } from '../src/service/app.ts'
import { company, doc, newValidator } from './helpers.ts'
import { freshUrl, place, realUrl } from './pg-real.ts'
import { wireServer } from './pg-wire.ts'

const v = newValidator(), dir = () => mkdtempSync(join(tmpdir(), 'nr-pg-')), open: Bridge[] = []
let wire: Awaited<ReturnType<typeof wireServer>>, at: Awaited<ReturnType<typeof place>>, count = 0
beforeAll(async () => { [wire, at] = await Promise.all([wireServer(), place()]) })
afterAll(async () => { await Promise.all(open.map((b) => b.stop())); await wire.stop(); await at.stop() })
const bridge = (url?: string) => { const b = new Bridge(url); open.push(b); return b }
const ask = (b: Bridge, sql: string, schema = 'public') => b.call({ sql, params: [], schema }).rows![0][0]
const app = (b: Bridge) => { const s = `f${++count}`; return new App({ dataDir: dir(), fontsDir: 'resources/fonts', secrets: { encrypt: async (x) => x, decrypt: async (x) => x }, validate: (x, n) => v.validate(x, n), database: () => new PgRaw(b, s) }) }

describe('Zwei Benutzer in der Datenbank', () => {
  it('legt Passwörter genauso ab wie PostgreSQL selbst', () => {
    const b = bridge(); b.call({ sql: "CREATE ROLE probe LOGIN PASSWORD 'Übung 1'", schema: 'public', owner: true })
    const own = b.call({ sql: "SELECT rolpassword FROM pg_authid WHERE rolname = 'probe'", params: [], schema: 'public', owner: true }).rows![0][0] as string, [, rounds, salt] = /^SCRAM-SHA-256\$(\d+):([^$]+)\$/.exec(own)!
    expect(verifier('Übung 1', Buffer.from(salt, 'base64'), Number(rounds))).toBe(own)
  })

  // Steht am Anfang, weil danach das gemeinsame Schema dem Eigentümer gehört.
  it('kommt mit einer Datenbank zurecht, die keinen zweiten Benutzer erlaubt', () => {
    const b = bridge(wire.url('gast')); expect(ask(b, 'SELECT current_user::text')).toBe('gast'); expect(ask(b, "SELECT has_schema_privilege('nr', 'CREATE')")).toBe(1)
    const db = new Db('', new PgRaw(b, 'x')); db.audit('a', 'b', null); expect(() => db.run('DELETE FROM audit')).toThrow('LOCKED'); b.call({ sql: 'DROP SCHEMA x CASCADE; DROP SCHEMA nr CASCADE', schema: 'public', owner: true })
  })

  for (const [where, url] of [['eingebaut', () => undefined], ['über das Netz', () => (realUrl ? freshUrl() : wire.url())]] as const) it(`lässt das Programm keine Sperre entfernen (${where})`, () => {
    const b = bridge(url()), s = `s${process.pid}_${++count}`, db = new Db('', new PgRaw(b, s)), no = (sql: string) => { expect(() => b.call({ sql, schema: s }), sql).toThrow(/permission denied|must be owner/) }
    expect(String(ask(b, 'SELECT current_user::text'))).toMatch(/arbeit$/); expect(ask(b, 'SELECT rolsuper FROM pg_roles WHERE rolname = current_user')).toBe(0)
    db.audit('a', 'b', null)
    const locks = db.all<{ name: string; t: string }>(`SELECT tgname AS name, relname AS t FROM pg_trigger JOIN pg_class c ON c.oid = tgrelid WHERE NOT tgisinternal AND relnamespace = '${s}'::regnamespace`); expect(locks.length).toBeGreaterThan(60)
    for (const { name, t } of locks) { no(`DROP TRIGGER ${name} ON ${t}`); no(`ALTER TABLE ${t} DISABLE TRIGGER ${name}`) }
    for (const t of new Set(locks.map((l) => l.t))) { no(`TRUNCATE ${t} CASCADE`); no(`DROP TABLE ${t} CASCADE`); no(`ALTER TABLE ${t} ADD COLUMN x TEXT`); no(`CREATE TRIGGER x BEFORE INSERT ON ${t} EXECUTE FUNCTION nr.nr_locked()`) }
    no(`DROP SCHEMA ${s} CASCADE`); no('DROP SCHEMA nr CASCADE'); no('CREATE TABLE x (y TEXT)'); no('CREATE OR REPLACE FUNCTION nr.nr_locked() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NULL; END $$'); no('SET session_replication_role = replica')
    for (const sql of ['DELETE FROM audit', "UPDATE audit SET action = 'x'"]) expect(() => db.run(sql)).toThrow('LOCKED')
    expect(db.audit('a', 'b', null)).toBe(2); expect(db.verify()).toMatchObject({ ok: true, entries: 2 })
    // Der Eigentümer stößt trotzdem auf die Sperren in den Tabellen.
    for (const [, t] of MIGRATIONS.join('\n').matchAll(/BEFORE DELETE ON (\w+)/g)) expect(() => b.call({ sql: `TRUNCATE ${t} CASCADE`, schema: s, owner: true }), t).toThrow('LOCKED')
    b.call({ sql: `DROP SCHEMA ${s} CASCADE`, schema: 'public', owner: true })
  })

  it('arbeitet mit dem eingeschränkten Benutzer, stellt wieder her und löscht', async () => {
    const b = bridge(wire.url()), a = app(b), file = join(dir(), 'a.nrbackup'); a.saveCompany(company); const no = a.getDoc(await a.finalize(a.saveDraft(doc({ eformat: 'pdf' })))).number
    a.snapshot(file); a.saveContact({ ...(a.getDoc(1).data as { partner: object }).partner, name: 'Nur kurz' } as never); a.restore(file)
    expect(a.listContacts().some((c) => c.name === 'Nur kurz')).toBe(false); expect(a.getDoc(1).number).toBe(no); expect(() => a.db.run('DELETE FROM artifacts')).toThrow('LOCKED'); expect(() => a.db.raw.exec('ALTER TABLE audit DISABLE TRIGGER USER')).toThrow('must be owner')
    await a.finalize(a.saveDraft(doc({ eformat: 'pdf' }))); expect(a.db.verify().ok).toBe(true)
    const log = await wire.log(), of = (who: string) => log.filter((l) => l.startsWith(`${who}: `)).map((l) => l.slice(who.length + 2))
    expect(of('besitzer').some((l) => l.startsWith('CREATE SCHEMA'))).toBe(true); expect(of('postgres_arbeit').some((l) => /^(CREATE|ALTER|DROP|GRANT)/.test(l))).toBe(true); expect(log.join('\n')).not.toContain('geheim')
    ;(a.db.raw as PgRaw).drop(); expect(() => a.listContacts()).toThrow('not open')
  })

  it('nennt ein falsches Passwort beim Namen', () => { let code = ''; try { ask(bridge(wire.url('besitzer', 'falsch')), 'SELECT 1') } catch (e) { code = (e as { code: string }).code } expect(code).toBe('28P01') })
})

describe('Abgerissene Verbindung', () => {
  const db = () => new Db('', new PgRaw(bridge(at.url), `r${++count}`))
  it('verbindet sich vor dem nächsten Vorgang von selbst neu', () => {
    const d = db(); d.audit('a', 'b', null); at.cut(); expect(d.head()!.id).toBe(1); at.cut(); expect(d.tx(() => d.audit('a', 'b', null))).toBe(2); expect(d.verify().ok).toBe(true)
  })
  it('speichert einen Vorgang, der mittendrin abreißt, gar nicht', () => {
    const d = db(); d.audit('a', 'b', null)
    expect(() => d.tx(() => { d.audit('a', 'b', null); at.cut(); d.audit('a', 'b', null) })).toThrow(); expect(d.head()!.id).toBe(1)
    // Reißt sie erst beim Abschluss ab, gilt der Vorgang als gescheitert.
    expect(() => d.tx(() => { d.audit('a', 'b', null); at.cut() })).toThrow(); expect(d.tx(() => d.audit('a', 'b', null))).toBe(2); expect(d.verify()).toMatchObject({ ok: true, entries: 2 })
  })
  it('bleibt benutzbar, wenn die Verbindung beim Zurücknehmen abreißt', () => {
    const b = bridge(wire.url()), d = new Db('', new PgRaw(b, `r${++count}`)), other = new Db('', new PgRaw(b, `r${++count}`)); d.audit('a', 'b', null); other.audit('a', 'b', null)
    wire.trap('ROLLBACK'); expect(() => d.tx(() => { d.audit('a', 'b', null); throw new Error('Kunde fehlt') })).toThrow('Kunde fehlt')
    expect(b.busy).toBe(false); expect(d.head()!.id).toBe(1); expect(other.tx(() => other.audit('a', 'b', null))).toBe(2); expect(d.tx(() => d.audit('a', 'b', null))).toBe(2)
  })
  it('sagt beim Speichern ehrlich, wenn niemand weiß, ob es geklappt hat', () => {
    const d = new Db('', new PgRaw(bridge(wire.url()), `r${++count}`)); d.audit('a', 'b', null)
    const code = (f: () => unknown) => { try { f(); return '' } catch (e) { return toApiError(e).code } }
    wire.trap('COMMIT', true); expect(code(() => d.tx(() => d.audit('a', 'b', null)))).toBe('maybe_saved'); expect(d.head()!.id).toBe(2)
    wire.trap('COMMIT'); expect(code(() => d.tx(() => d.audit('a', 'b', null)))).toBe('maybe_saved'); expect(d.head()!.id).toBe(2); expect(d.verify().ok).toBe(true)
  })
  it('findet nach einem gescheiterten Vorgang über zwei Firmen wieder in die richtige', () => {
    const b = bridge(wire.url()), d = new Db('', new PgRaw(b, `r${++count}`)), other = new Db('', new PgRaw(b, `r${++count}`)); d.audit('a', 'b', null)
    expect(() => d.tx(() => { other.head(); throw new Error('x') })).toThrow('x'); expect(other.head()).toBeUndefined(); expect(d.head()!.id).toBe(1)
    expect(() => d.tx(() => { other.get('SELECT * FROM gibt_es_nicht') })).toThrow('gibt_es_nicht'); expect(d.head()!.id).toBe(1); expect(other.head()).toBeUndefined()
  })
  it('spielt eine Sicherung ganz oder gar nicht ein, auch wenn die Verbindung am Ende abreißt', () => {
    const raw = new PgRaw(bridge(wire.url()), `r${++count}`), d = new Db('', raw), f = join(dir(), 'a.db'); d.audit('a', 'b', null); raw.prepare('VACUUM INTO ?').run(f); d.audit('a', 'b', null)
    wire.trap('GRANT USAGE ON SCHEMA "r'); expect(() => raw.load(f)).toThrow(); expect(d.head()!.id).toBe(2); raw.load(f); expect(d.head()!.id).toBe(1); expect(d.audit('a', 'b', null)).toBe(2)
  })
  it('meldet einen Ausfall und arbeitet danach weiter', () => {
    const d = db(); d.audit('a', 'b', null); at.down(); expect(() => d.head()).toThrow(); expect(() => d.tx(() => d.audit('a', 'b', null))).toThrow(); at.up()
    expect(d.head()!.id).toBe(1); expect(d.audit('a', 'b', null)).toBe(2); expect(d.verify().ok).toBe(true)
  })
  it.runIf(realUrl)('lässt kein zweites Programm an dieselben Daten', () => {
    const url = freshUrl(), one = new Bridge(url, { lock: true }), two = new Bridge(url, { lock: true }); open.push(one, two); let code = ''
    ask(one, 'SELECT 1'); try { ask(two, 'SELECT 1') } catch (e) { code = (e as { code: string }).code } expect(code).toBe('NR_LOCK')
  })
})
