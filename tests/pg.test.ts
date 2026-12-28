import { mkdtempSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterAll, describe, expect, it } from 'vitest'
import { Db, MIGRATIONS } from '../src/db/db.ts'
import { PgRaw } from '../src/db/pg.ts'
import { query, script, statements } from '../src/db/pg-sql.ts'
import { App } from '../src/service/app.ts'
import { accountSave } from '../src/service/accounts.ts'
import { bankState, importBank } from '../src/service/bank.ts'
import { closeMonth } from '../src/service/closing.ts'
import { deleteContact } from '../src/service/contacts.ts'
import { saveEntry } from '../src/service/entries.ts'
import { profit } from '../src/service/profit.ts'
import { stockMoves } from '../src/service/stock.ts'
import { saveTime } from '../src/service/times.ts'
import { vatPage } from '../src/service/vat.ts'
import { camt } from './bank-samples.ts'
import { company, doc, line, newValidator, partner } from './helpers.ts'
import { newBridge } from './pg-real.ts'

const link = newBridge(), v = newValidator(), dir = () => mkdtempSync(join(tmpdir(), 'nr-pg-'))
let count = 0
const pg = () => { const name = `p${process.pid}_${++count}`; return () => new PgRaw(link, name) }
const app = (database?: () => PgRaw) => new App({ dataDir: dir(), fontsDir: 'resources/fonts', secrets: { encrypt: async (s) => s, decrypt: async (s) => s }, validate: (b, n) => v.validate(b, n), database })
afterAll(() => link.stop())

describe('Beschädigte Texte', () => {
  it('sperren keine Liste und bleiben lesbar', () => {
    const d = new Db('', pg()()), put = (o: object) => d.run("INSERT INTO contacts (name, data, updated_at) VALUES ('x', ?, '')", JSON.stringify(o)), name = (id: number) => d.get<{ n: string }>("SELECT json_extract(data, '$.name') n FROM contacts WHERE id = ?", id)?.n
    const ids = ['hoch \ud83d', 'tief \ude00', 'null \0', 'ganz 😀', 'wörtlich \\u0000 und \\ud83d'].map((s, i) => put({ name: s, customerNo: String(i + 1), tags: [s] }))
    expect(ids.map(name)).toEqual(['hoch ?', 'tief ?', 'null ?', 'ganz 😀', 'wörtlich \\u0000 und \\ud83d'])
    expect(d.all("SELECT id FROM contacts WHERE json_extract(data, '$.customerNo') = ?", '4')).toEqual([{ id: ids[3] }])
    expect(d.all<{ value: string }>("SELECT t.value FROM contacts c, json_each(c.data, '$.tags') t ORDER BY c.id").map((r) => r.value)).toEqual(ids.map(name))
    d.run("UPDATE contacts SET data = json_remove(data, '$.tags')"); expect(d.all("SELECT 1 x FROM contacts WHERE json_type(data, '$.tags') IS NOT NULL")).toEqual([]); expect(name(ids[0])).toBe('hoch ?')
  })
  it('halten einen Umzug nicht auf', () => {
    const file = join(dir(), 'm.db'), lite = new Db(file); lite.run("INSERT INTO incoming (name, source, sha256, bytes, report, received_at, sender) VALUES ('a','imap','x', x'00', '{}', '', ?)", 'Max\0 Muster'); lite.raw.close()
    const raw = pg()(); new Db('', raw); raw.load(file); expect(new Db('', raw).get('SELECT name, sender FROM incoming')).toEqual({ name: 'a', sender: 'Max Muster' })
  })
})

describe('Übersetzung', () => {
  it('nummeriert Platzhalter und lässt Text in Ruhe', () => {
    expect(query("SELECT '?' q, x FROM t WHERE a = ? AND b LIKE '%?' AND c = ?")).toBe("SELECT '?' q, x FROM t WHERE a = $1 AND b ILIKE '%?' AND c = $2")
    expect(query('SELECT 1 WHERE a = ?2 AND b = ?1 AND c = ?')).toBe('SELECT 1 WHERE a = $2 AND b = $1 AND c = $3')
  })
  it('kennt die Eigenheiten von SQLite', () => {
    expect(query('SELECT product_id productId FROM t WHERE a IS ? AND b IS NOT NULL').replace(/\s+/g, ' ')).toBe('SELECT product_id "productId" FROM t WHERE a IS NOT DISTINCT FROM $1 AND b IS NOT NULL')
    expect(query("SELECT CAST(x AS INTEGER) FROM t WHERE json_extract(data, '$.sale') = 1 AND n = 1")).toBe("SELECT CAST(x AS BIGINT) FROM t WHERE json_extract(data, '$.sale') = '1' AND n = 1")
    expect(query("UPDATE t SET b = x'00ff'")).toBe("UPDATE t SET b = '\\x00ff'::bytea")
  })
  it('zerlegt Skripte, ohne an Triggern, Texten oder Bemerkungen zu scheitern', () => {
    expect(statements("-- a; b\nCREATE TABLE t (x TEXT DEFAULT ';'); CREATE TRIGGER a BEFORE DELETE ON t BEGIN SELECT RAISE(ABORT, 'LOCKED'); END; DELETE FROM t;")).toHaveLength(3)
    expect(() => script('CREATE TRIGGER a AFTER DELETE ON t BEGIN DELETE FROM u; END')).toThrow(/nicht übersetzbar/)
  })
})

describe('Schutz in der Datenbank', () => {
  it('sperrt dieselben Tabellen wie SQLite, auch gegen TRUNCATE', () => {
    const raw = pg()(), db = new Db('', raw), lite = new Db(join(dir(), 'neu-rechnung.db'))
    const names = (lite.raw.prepare("SELECT name FROM sqlite_master WHERE type = 'trigger' ORDER BY name").all() as { name: string }[]).map((r) => r.name)
    const own = db.all<{ name: string }>("SELECT tgname name FROM pg_trigger WHERE NOT tgisinternal AND tgrelid::regclass::text NOT LIKE '%.%' AND tgname <> 'aa_id' AND tgname NOT LIKE '%no_truncate' ORDER BY tgname").map((r) => r.name)
    expect(own).toEqual(names)
    for (const [, table] of MIGRATIONS.join('\n').matchAll(/BEFORE DELETE ON (\w+)/g)) expect(() => db.raw.exec(`TRUNCATE ${table} CASCADE`), table).toThrow('permission denied')
  })
  it('vergibt Nummern ohne Lücke und nach dem Löschen eines Kontoumsatzes keine zweimal', () => {
    const db = new Db('', pg()()), add = () => db.run("INSERT INTO bank_tx (import_id, account, date, amount, name, iban, purpose, ref) VALUES (1, 'a', '2026-01-01', '1', '', '', '', '')")
    expect([db.audit('a', 'b', null), db.audit('a', 'b', null)]).toEqual([1, 2])
    db.run("INSERT INTO bank_imports (name, format, sha256, created_at) VALUES ('a', 'camt', '', '')"); expect([add(), add()]).toEqual([1, 2]); db.run('DELETE FROM bank_tx WHERE id = 2'); expect(add()).toBe(3)
    // Ein gescheiterter Vorgang verbraucht keine Nummer.
    expect(() => db.tx(() => { db.audit('a', 'b', null); throw new Error('halt') })).toThrow('halt'); expect(db.audit('a', 'b', null)).toBe(3); expect(db.verify().ok).toBe(true)
  })
  it('hebt vor einer Umstellung den alten Stand auf', () => {
    const open = pg(), d = dir(), path = join(d, 'neu-rechnung.db'), last = MIGRATIONS.pop()!
    try { const old = new Db(path, open()); old.audit('a', 'b', null, { ä: 'ß' }); old.raw.close(); expect(readdirSync(d)).toEqual([]) } finally { MIGRATIONS.push(last) }
    const db = new Db(path, open()), [name] = readdirSync(join(d, 'Vor dem Update')), keep = new DatabaseSync(join(d, 'Vor dem Update', name), { readOnly: true })
    expect((keep.prepare('PRAGMA user_version').get() as { user_version: number }).user_version).toBe(MIGRATIONS.length - 1); expect((keep.prepare('SELECT detail FROM audit').all() as { detail: string }[]).map((r) => r.detail)).toEqual(['{"ä":"ß"}']); keep.close()
    expect(db.get('SELECT count(*) n FROM times WHERE once IS NULL')).toEqual({ n: 0 }); expect(db.verify().ok).toBe(true)
    new Db(path, open()); expect(readdirSync(join(d, 'Vor dem Update'))).toHaveLength(1)
  })
  it('nimmt keinen Vorgang im Vorgang an und meldet, wenn nichts gespeichert wurde', () => {
    const db = new Db('', pg()())
    for (const d of [db, new Db(join(dir(), 'neu-rechnung.db'))]) {
      expect(() => d.tx(() => { d.audit('a', 'b', null); d.tx(() => 1) })).toThrow('within a transaction'); expect(d.head()).toBeUndefined()
      expect(d.tx(() => [d.audit('a', 'b', null), d.audit('a', 'b', null)])).toEqual([1, 2]); expect(d.verify()).toMatchObject({ ok: true, entries: 2 })
    }
    // Ein verschluckter Fehler darf nicht als gespeichert durchgehen.
    expect(() => db.tx(() => { db.audit('a', 'b', null); try { db.run('DELETE FROM audit') } catch { /* verschluckt */ } })).toThrow('rolled back'); expect(db.head()!.id).toBe(2); expect(db.tx(() => db.audit('a', 'b', null))).toBe(3); expect(db.verify().ok).toBe(true)
  })
})

/** Ein Querschnitt durch das Programm. Auf beiden Datenbanken muss dasselbe herauskommen. */
async function use(a: App) {
  a.saveCompany({ ...company, legalForm: 'Einzelunternehmen', registerId: undefined, registerCourt: undefined, managers: undefined }); a.savePrefs({ modules: [...a.prefs().modules, 'expenses', 'bank', 'vat', 'stock', 'time'] })
  const p = a.saveProduct({ name: 'Äpfel', unit: 'C62', price: '10.00', taxCase: 'S19', stock: true } as never); a.saveProduct({ name: 'Zange', unit: 'C62', price: '5', taxCase: 'S19' } as never); a.saveProduct({ name: 'apfelmus', unit: 'C62', price: '5', taxCase: 'S7' } as never)
  const c = a.saveContact({ ...partner }), gone = a.saveContact({ ...partner, name: 'Weg damit', customerNo: undefined }); a.saveContact({ ...c, city: 'Ulm' }); deleteContact(a, gone.id)
  const mk = async (x = {}) => a.finalize(a.saveDraft(doc({ eformat: 'pdf', date: '2026-10-05', serviceDate: '2026-10-05', dueDate: '2026-10-19', contactId: c.id, lines: [line({ id: 'l1', qty: '2', unitPrice: '50', productId: p.id })], ...x })))
  const one = await mk(), two = await mk({ date: '2026-11-03', serviceDate: '2026-11-03', dueDate: '2026-11-17' }); a.saveDraft(doc())
  a.addPayment({ docId: one, date: '2026-10-10', amount: '19.00', type: 'payment' }); await a.finalize(a.createFollowUp(two, 'cancellation'))
  accountSave(a, { id: 'k1', iban: company.iban, name: 'Giro' })
  await importBank(a, [{ name: 'a.xml', bytes: camt([{ date: '2026-10-12', amount: '100.00', name: partner.name, text: `Rechnung ${a.getDoc(one).number}` }, { date: '2026-10-13', amount: '-49.95', name: 'Telekom', text: 'Handy' }]) }])
  const cost = saveEntry(a, { supplier: 'Papier Krause', number: 'K-1', date: '2026-10-08', category: 'office', gross: '119.00', taxes: [{ rate: '19', tax: '19.00' }], paidDate: '2026-10-09', files: [{ name: 'ä.pdf', bytes: new Uint8Array([0, 1, 255, 92, 39]) }] })
  saveTime(a, { contactId: c.id, minutes: 95, rate: '50', date: '2026-10-07' }); closeMonth(a, '2026-10')
  return { one, cost }
}
const view = (a: App) => ({
  docs: a.listDocs({}).map((d) => ({ ...d, sentAt: null })), one: { ...a.getDoc(1), artifacts: a.getDoc(1).artifacts.map((x) => x.name) }, contacts: a.listContacts(), products: a.listProducts().map((p) => p.name), profit: profit(a, 2026), vat: vatPage(a), stock: stockMoves(a).map((m) => ({ ...m, at: '' })),
  bank: ((b) => ({ ...b, imports: b.imports.map((i) => ({ ...i, at: '' })) }))(bankState(a)), log: a.db.all('SELECT id, action, entity, entity_id FROM audit ORDER BY id'),
})
/** Alle Tabellen Zeile für Zeile, wie sie gespeichert sind */
const dump = (db: Db) => {
  const names = [...MIGRATIONS.join('\n').matchAll(/CREATE TABLE (\w+)/g)].map((m) => m[1])
  return Object.fromEntries(names.map((n) => [n, db.all(`SELECT * FROM ${n}`).map((r) => JSON.stringify(Object.fromEntries(Object.entries(r).map(([k, x]) => [k, x instanceof Uint8Array ? Buffer.from(x).toString('base64') : x])))).sort()]))
}

describe('Gleiches Ergebnis', () => {
  it('rechnet auf PostgreSQL wie auf SQLite', async () => {
    const lite = app(), post = app(pg()); await use(lite); await use(post)
    expect(view(post)).toEqual(view(lite)); expect(post.db.verify()).toMatchObject({ ok: true, problems: [] })
  })
  it('zieht vom Rechner auf den Server und zurück, ohne ein Zeichen zu verlieren', async () => {
    const lite = app(), post = app(pg()), file = join(dir(), 'a.nrbackup'), back = join(dir(), 'b.nrbackup'); await use(lite); lite.snapshot(file)
    post.saveCompany(company); post.restore(file); const before = dump(lite.db), there = dump(post.db)
    // Der Einzug selbst steht im Protokoll, sonst ist alles gleich.
    expect(there.audit.length).toBe(before.audit.length + 1); expect({ ...there, audit: [] }).toEqual({ ...before, audit: [] }); expect(there.audit).toEqual(expect.arrayContaining(before.audit)); expect(post.db.verify().ok).toBe(true)
    expect(() => post.db.run('DELETE FROM payments')).toThrow('LOCKED'); expect(() => post.db.run("UPDATE documents SET net = '1' WHERE id = 1")).toThrow('LOCKED')
    post.snapshot(back); Db.check(back); const home = app(); home.saveCompany(company); home.restore(back); expect({ ...dump(home.db), audit: [] }).toEqual({ ...before, audit: [] }); expect(home.db.verify().ok).toBe(true); expect(() => home.db.run('DELETE FROM payments')).toThrow('LOCKED')
    // Auf beiden Seiten geht es mit der nächsten Nummer weiter.
    const next = async (a: App) => a.getDoc(await a.finalize(a.saveDraft(doc({ eformat: 'pdf' })))).number; expect(await next(post)).toBe(await next(home))
  })
  it('lässt beim Einspielen einer unbrauchbaren Sicherung alles, wie es war', async () => {
    const post = app(pg()); await use(post); const before = dump(post.db), newer = join(dir(), 'neuer.nrbackup'); post.snapshot(newer); const d = new DatabaseSync(newer); d.exec(`PRAGMA user_version = ${MIGRATIONS.length + 1}`); d.close()
    expect(() => post.restore(newer)).toThrow('db_newer'); expect(dump(post.db)).toEqual(before); expect(post.db.verify().ok).toBe(true)
  })
})
