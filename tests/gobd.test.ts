import { readFileSync } from 'node:fs'
import { DtdValidator, XmlDocument, XmlDtd } from 'libxml2-wasm'
import { describe, expect, it } from 'vitest'
import { AppError } from '../src/core/errors.ts'
import { Db, sha256 } from '../src/db/db.ts'
import { assignBank, bankOpen, bankState, importBank, releaseBank, undoImport } from '../src/service/bank.ts'
import { cashStart, cashState, cashUndo } from '../src/service/cashbook.ts'
import { closedUntil, closeMonth, closingInfo, lateness, openMonths } from '../src/service/closing.ts'
import { deleteContact } from '../src/service/contacts.ts'
import { dropFile, entryFile, getEntry, listEntries, saveEntry, voidEntry } from '../src/service/entries.ts'
import { DEFAULT_MAIL } from '../src/service/defaults.ts'
import { saveMailSettings } from '../src/service/mailer.ts'
import { archiveExport } from '../src/service/exports.ts'
import { profit } from '../src/service/profit.ts'
import { deleteRecurring, listRecurring, saveRecurring } from '../src/service/recurring.ts'
import { camt, CUST, SHOP, type T } from './bank-samples.ts'
import { company, doc, line, partner } from './helpers.ts'
import { newApp, older, tempDir, unzip } from './service-helpers.ts'

type A = ReturnType<typeof newApp>
const code = async (f: () => unknown): Promise<string> => { try { await f(); return 'ok' } catch (e) { return e instanceof AppError ? e.code : (e as Error).message } }
const pdf = (s: string) => ({ name: `${s}.pdf`, bytes: new TextEncoder().encode(`%PDF-1.4 ${s}`) })
const audit = (app: A, where = '1=1') => app.db.all<{ id: number; action: string; entity: string; entity_id: string | null; detail: string; actor: string | null }>(`SELECT * FROM audit WHERE ${where} ORDER BY id`)
const last = (app: A) => audit(app).at(-1)!
const history = (app: A, entity: string) => app.db.all<{ id: number; was: string; now: string | null }>('SELECT id, was, now FROM history WHERE entity = ? ORDER BY id', entity)
const sound = (app: A) => expect(app.db.verify()).toMatchObject({ ok: true, problems: [] })
const mk = async (app: A, o = {}) => app.getDoc(await app.finalize(app.saveDraft(doc({ eformat: 'pdf', date: '2026-10-05', serviceDate: '2026-10-05', dueDate: '2026-10-19', partner: { ...partner, isPrivate: true }, lines: [line({ qty: '1', unitPrice: '100' })], ...o }))))
const load = async (app: A, l: T[]) => (await importBank(app, [{ name: 'auszug.xml', bytes: camt(l) }]))[0]
const cost = (o = {}) => ({ supplier: 'Papier Krause', number: 'K-1', date: '2026-10-08', category: 'office' as const, gross: '119.00', taxes: [{ rate: '19' as const, tax: '19.00' }], ...o })

describe('Protokoll', () => {
  it('nennt die Person, wenn es mehrere gibt', () => {
    let who: string | null = null
    const app = newApp({ actor: () => who })
    who = 'b7'; app.saveContact({ ...partner, name: 'Meier' })
    expect(last(app)).toMatchObject({ action: 'create', entity: 'contact', actor: 'b7' })
    expect(audit(app)[0].actor).toBeNull()
    sound(app)
    // Auch die Person ist Teil der Prüfsumme.
    app.db.raw.exec('DROP TRIGGER audit_locked_u'); app.db.raw.exec("UPDATE audit SET actor = 'x' WHERE actor = 'b7'")
    expect(app.db.verify().ok).toBe(false)
  })
  it('hält Änderungen an Stammdaten mit altem und neuem Stand fest', () => {
    const app = newApp(), c = app.saveContact({ ...partner, name: 'Meier' })
    app.saveContact({ ...c }); expect(history(app, 'contact')).toHaveLength(0)
    app.saveContact({ ...c, city: 'Köln' })
    const [h] = history(app, 'contact')
    expect(JSON.parse(h.was).city).toBe('München'); expect(JSON.parse(h.now!).city).toBe('Köln')
    // Im Protokoll selbst stehen nur Feldnamen, keine Angaben zur Person.
    expect(JSON.parse(last(app).detail)).toMatchObject({ fields: ['city'] }); expect(last(app).detail).not.toMatch(/Köln|Meier/)
    app.archiveContact(c.id); expect(last(app)).toMatchObject({ action: 'archive', entity: 'contact' })
    const p = app.saveProduct({ name: 'Stuhl', unit: 'C62', price: '50', taxCase: 'S19' }); app.saveProduct({ ...p, price: '55' })
    expect(JSON.parse(history(app, 'product')[0].was).price).toBe('50')
    app.saveCompany({ ...company, city: 'Hamburg' }); expect(JSON.parse(last(app).detail).fields).toEqual(['city'])
    const t = app.saveTemplate({ name: 'Eigene', accent: '#123456' }); app.saveTemplate({ ...t, accent: '#654321' }); app.deleteTemplate(t.id)
    expect(last(app)).toMatchObject({ action: 'delete', entity: 'template' }); expect(history(app, 'template').at(-1)!.now).toBeNull()
    sound(app)
  })
  it('zeichnet Einstellungen auf, die etwas entscheiden, und schweigt zum Rest', () => {
    const app = newApp(), n = () => audit(app).length, start = n()
    app.savePrefs({ theme: 'dark' }); app.savePrefs({ uiLanguage: 'tr' }); app.savePrefs({ lastBackup: { at: '2026-12-01', path: 'x' } } as never)
    expect(n()).toBe(start)
    app.savePrefs({ modules: [...app.prefs().modules, 'cashbook'] })
    expect(last(app)).toMatchObject({ action: 'update', entity: 'prefs' }); expect(JSON.parse(last(app).detail).fields).toEqual(['modules'])
    sound(app)
  })
  it('kennt nach dem Löschen eines Kunden nichts mehr von ihm und bleibt prüfbar', () => {
    const app = newApp(), c = app.saveContact({ ...partner, name: 'Zyxel Unikat' }), keep = app.saveContact({ ...partner, name: 'Bleibt' })
    app.saveContact({ ...c, street: 'Unikatweg 7' }); app.saveContact({ ...keep, city: 'Ulm' })
    expect(() => app.db.run("DELETE FROM history WHERE entity = 'contact'")).toThrow(/LOCKED/)
    deleteContact(app, c.id)
    expect(history(app, 'contact')).toHaveLength(1); sound(app)
    app.db.raw.exec('PRAGMA wal_checkpoint(TRUNCATE)')
    const file = readFileSync(app.db.path).toString('latin1')
    for (const s of ['Zyxel', 'Unikatweg']) expect(file.includes(s), s).toBe(false)
  })
  it('bemerkt fehlende und veränderte Verläufe', () => {
    const app = newApp(), p = app.saveProduct({ name: 'Stuhl', unit: 'C62', price: '50', taxCase: 'S19' }); app.saveProduct({ ...p, price: '55' })
    expect(() => app.db.run("UPDATE history SET was = '{}'")).toThrow(/LOCKED/); expect(() => app.db.run('DELETE FROM history')).toThrow(/LOCKED/)
    const id = history(app, 'product')[0].id
    app.db.raw.exec('DROP TRIGGER history_locked_u; DROP TRIGGER history_locked_d')
    app.db.run("UPDATE history SET was = replace(was, '50', '49')"); expect(app.db.verify().problems).toEqual([`history:${id}`])
    app.db.run('DELETE FROM history'); expect(app.db.verify().problems).toEqual([`history:${id}`])
  })
  it('merkt sich ein neues Passwort, aber nie seinen Inhalt', async () => {
    const app = newApp()
    await saveMailSettings(app, { ...DEFAULT_MAIL, fromAddress: 'a@b.de' }, { smtp: 'sehr-geheim' })
    expect(last(app)).toMatchObject({ action: 'password', entity: 'mail', detail: '{"for":["smtp"]}' })
    expect(JSON.stringify([audit(app), app.db.all('SELECT * FROM history')])).not.toContain('sehr-geheim'); sound(app)
  })
  it('verfolgt wiederkehrende Rechnungen und gelöschte Entwürfe ohne Namen', () => {
    const app = newApp(), d = doc({ partner: { ...partner, name: 'Zyxel Unikat' } }), id = saveRecurring(app, { name: 'Miete', data: d, interval: 'monthly', next_date: '2027-02-01', end_date: null, active: 1 } as never)
    saveRecurring(app, { ...listRecurring(app)[0], interval: 'quarterly' }); deleteRecurring(app, id)
    app.deleteDraft(app.saveDraft(d))
    expect(audit(app, "entity = 'recurring'").map((a) => a.action)).toEqual(['create', 'update', 'delete']); expect(last(app)).toMatchObject({ action: 'delete', entity: 'draft' })
    expect(JSON.stringify([audit(app), app.db.all('SELECT * FROM history')])).not.toContain('Zyxel'); sound(app)
  })
  it('übernimmt eine ältere Datenbank unverändert', async () => {
    const dataDir = tempDir(), a = newApp({ dataDir }); await mk(a); saveEntry(a, cost({ paidDate: '2026-10-09' })); older(a, 10)
    const b = newApp({ dataDir, setup: false }); sound(b); expect(listEntries(b)[0]).toMatchObject({ status: 'paid', closed: false, late: false })
    b.saveCompany({ ...company, city: 'Bonn' }); sound(b)
  })
})

describe('Monat abschließen', () => {
  it('schließt nur vergangene Monate, der Reihe nach und endgültig', async () => {
    const app = newApp(); await mk(app); await mk(app, { date: '2026-11-03', serviceDate: '2026-11-03', dueDate: '2026-11-17' })
    expect(openMonths(app)).toEqual(['2026-10', '2026-11'])
    expect(await code(() => closeMonth(app, new Date().toISOString().slice(0, 7)))).toBe('month_running'); expect(await code(() => closeMonth(app, '2026-13'))).toBe('month_running')
    closeMonth(app, '2026-10'); expect(closedUntil(app)).toBe('2026-10'); expect(openMonths(app)).toEqual(['2026-11'])
    expect(await code(() => closeMonth(app, '2026-10'))).toBe('month_done'); expect(await code(() => closeMonth(app, '2026-09'))).toBe('month_done')
    for (const s of ["DELETE FROM closings", "UPDATE closings SET at = '2020'", "INSERT INTO closings (month, at, data) VALUES ('2026-01', 'x', '{}')"]) expect(() => app.db.run(s)).toThrow(/LOCKED/)
    sound(app)
    app.db.raw.exec('DROP TRIGGER closings_locked_d'); app.db.run('DELETE FROM closings'); expect(app.db.verify().problems).toEqual(['month:count'])
  })
  it('zeigt vorher, was fehlt', async () => {
    const app = newApp(); saveEntry(app, cost()); saveEntry(app, cost({ number: 'K-2', files: [pdf('b')] })); app.saveDraft(doc({ date: '2026-10-20' }))
    await load(app, [{ date: '2026-10-12', amount: '-9.99', name: 'Irgendwer', text: 'x' }, { date: '2026-11-12', amount: '-9.99', name: 'Irgendwer', text: 'x' }])
    expect(closingInfo(app, '2026-10')).toMatchObject({ drafts: 1, noFile: 1, bankOpen: 1 })
    expect(closingInfo(app, '2026-11')).toMatchObject({ bankOpen: 2 })
    closeMonth(app, '2026-10'); expect(closingInfo(app, '2026-11')).toMatchObject({ drafts: 0, noFile: 0, bankOpen: 1 })
  })
  it('ersetzt eine geänderte Ausgabe durch Storno und neuen Eintrag', () => {
    const app = newApp(), id = saveEntry(app, cost({ files: [pdf('a')], paidDate: '2026-10-09' })); closeMonth(app, '2026-10')
    expect(getEntry(app, id)).toMatchObject({ closed: true, late: false })
    // Notiz und Fälligkeit dürfen sich weiter ändern.
    expect(saveEntry(app, { ...cost(), id, note: 'nachgesehen', dueDate: '2026-11-01' })).toBe(id)
    const now = saveEntry(app, { ...cost({ gross: '238.00', taxes: [{ rate: '19', tax: '38.00' }] }), id })
    expect(now).not.toBe(id); expect(listEntries(app)).toHaveLength(1)
    const e = getEntry(app, now)
    expect(e).toMatchObject({ gross: '238.00', status: 'paid', closed: true, late: true, paidDate: '2026-10-09' }); expect(e.files).toHaveLength(1); expect(new TextDecoder().decode(entryFile(app, e.files[0].id).bytes)).toContain('a')
    // Das Alte steht unverändert da, die Gegenbuchung hebt es genau auf.
    const rows = app.db.all<{ gross: string; voided: number; undoes: number | null }>('SELECT gross, voided, undoes FROM entries ORDER BY id')
    expect(rows).toEqual([{ gross: '119.00', voided: 0, undoes: null }, { gross: '-119.00', voided: 0, undoes: id }, { gross: '238.00', voided: 0, undoes: null }])
    expect(app.db.all<{ amount: string }>('SELECT amount FROM payments ORDER BY id').map((p) => p.amount)).toEqual(['119.00', '-119.00', '238.00'])
    expect(profit(app, 2026).expenseTotal).toBe(profit(newWith({ gross: '238.00', taxes: [{ rate: '19', tax: '38.00' }], files: [pdf('a')], paidDate: '2026-10-09' }), 2026).expenseTotal)
    sound(app)
  })
  it('hebt eine entfernte Ausgabe mit einer Gegenbuchung auf', async () => {
    const app = newApp(), id = saveEntry(app, cost({ files: [pdf('a')], paidDate: '2026-10-09' })); closeMonth(app, '2026-10')
    expect(await code(() => dropFile(app, getEntry(app, id).files[0].id))).toBe('month_file')
    voidEntry(app, id); expect(listEntries(app)).toEqual([]); expect(await code(() => voidEntry(app, id))).toBe('not_found')
    expect(profit(app, 2026).expenseTotal).toBe('0.00'); sound(app)
    for (const s of ['UPDATE entries SET voided = 1', "UPDATE entries SET gross = '1.00'", "UPDATE entries SET date = '2026-12-01'", 'UPDATE payments SET voided = 1', 'UPDATE entry_files SET voided = 1', 'UPDATE entries SET undoes = NULL']) expect(() => app.db.run(s), s).toThrow(/LOCKED/)
  })
  it('kennzeichnet Nachgereichtes und warnt beim Schreiben', async () => {
    const app = newApp(); await mk(app); closeMonth(app, '2026-10')
    const id = saveEntry(app, cost()); expect(getEntry(app, id)).toMatchObject({ closed: true, late: true })
    expect(lateness(app)('2026-11-05', new Date().toISOString())).toBe(false)
    expect(app.check(doc({ date: '2026-10-30' })).issues).toContainEqual({ field: 'date', code: 'month_closed', severity: 'warning' }); expect(app.check(doc({ date: '2026-11-30' })).issues.some((i) => i.code === 'month_closed')).toBe(false)
    // In einen abgeschlossenen Monat verschieben geht nur mit neuem Eintrag.
    const open = saveEntry(app, cost({ number: 'K-9', date: '2026-11-02' })), moved = saveEntry(app, { ...cost({ number: 'K-9', date: '2026-10-31' }), id: open })
    expect(moved).not.toBe(open); expect(getEntry(app, moved)).toMatchObject({ late: true }); sound(app)
  })
  it('storniert eine Zahlung zur Rechnung, ohne sie zu verändern', async () => {
    const app = newApp(), d = await mk(app); const p = app.addPayment({ docId: d.id, date: '2026-10-10', amount: '119.00', type: 'payment' }); closeMonth(app, '2026-10')
    expect(app.getDoc(d.id).payStatus).toBe('paid'); app.voidPayment(p)
    const x = app.getDoc(d.id); expect(x.open).toBe('119.00'); expect(x.payments).toHaveLength(1); expect(x.payments[0]).toMatchObject({ id: p, amount: '119.00', voided: 1 })
    app.voidPayment(p); expect(app.db.all('SELECT id FROM payments')).toHaveLength(2)
    app.addPayment({ docId: d.id, date: '2026-10-10', amount: '119.00', type: 'payment' }); expect(app.getDoc(d.id).payStatus).toBe('paid'); sound(app)
  })
  it('löst Bankzuordnungen und ordnet neu zu', async () => {
    const app = newApp(), d = await mk(app), other = await mk(app)
    const imp = await load(app, [{ date: '2026-10-12', amount: '119.00', name: 'Käufer Test AG', iban: CUST, text: d.number! }, { date: '2026-10-13', amount: '-49.95', name: 'Telekom Deutschland GmbH', iban: SHOP, text: 'Festnetz' }])
    expect(imp.added).toBe(2)
    const [phone, money] = bankState(app).rows.sort((a, b) => Number(a.amount) - Number(b.amount)).map((r) => r.id)
    assignBank(app, money, [{ docId: d.id, amount: '119.00' }]); assignBank(app, phone, [], { category: 'telecom', taxRate: '19' }); closeMonth(app, '2026-10')
    expect(bankOpen(app)).toBe(0)
    releaseBank(app, money); releaseBank(app, phone)
    expect(bankOpen(app)).toBe(2); expect(listEntries(app)).toEqual([]); expect(app.getDoc(d.id).open).toBe('119.00')
    assignBank(app, money, [{ docId: other.id, amount: '119.00' }]); expect(app.getDoc(other.id).payStatus).toBe('paid'); expect(bankOpen(app)).toBe(1)
    releaseBank(app, money); expect(await code(() => undoImport(app, bankState(app).imports[0].id))).toBe('month_import'); sound(app)
  })
  it('trennt eine von Hand eingetragene Zahlung vom Umsatz, ohne sie zu verlieren', async () => {
    const app = newApp(), d = await mk(app); app.addPayment({ docId: d.id, date: '2026-10-12', amount: '119.00', type: 'payment' })
    await load(app, [{ date: '2026-10-12', amount: '119.00', name: 'Käufer Test AG', iban: CUST, text: d.number! }]); closeMonth(app, '2026-10')
    const s = bankState(app).rows[0]; assignBank(app, s.id, s.suggestion!.items); expect(bankOpen(app)).toBe(0)
    releaseBank(app, s.id); expect(app.getDoc(d.id).payStatus).toBe('paid'); expect(bankOpen(app)).toBe(1)
    expect(app.getDoc(d.id).payments.filter((p) => !p.voided)).toHaveLength(1); sound(app)
  })
  it('hält Kassenbuch und Ausgaben zusammen', () => {
    const app = newApp(); app.savePrefs({ modules: [...app.prefs().modules, 'cashbook'] }); cashStart(app, '500', '2026-10-01')
    const id = saveEntry(app, cost({ paidDate: '2026-10-09', paidWith: 'cash' })); closeMonth(app, '2026-10'); expect(cashState(app).balance).toBe('381.00')
    const now = saveEntry(app, { ...cost({ gross: '59.50', taxes: [{ rate: '19', tax: '9.50' }] }), id }); expect(cashState(app).balance).toBe('440.50'); expect(getEntry(app, now)).toMatchObject({ status: 'paid', way: { id: 'cash' } })
    cashUndo(app, getEntry(app, now).cashNo!); expect(cashState(app).balance).toBe('500.00'); expect(listEntries(app)).toEqual([]); sound(app)
  })
  it('hängt einen späten Beleg nur an, wenn die Beträge stimmen', () => {
    const app = newApp(), id = saveEntry(app, cost({ supplier: 'KRAUSE SAGT DANKE', number: '' })); closeMonth(app, '2026-10')
    const inc = app.db.run("INSERT INTO incoming (name, sha256, bytes, status, source, report, received_at) VALUES ('r.xml', 'x', x'00', 'checked', 'file', '{}', '2026-11-02')")
    expect(saveEntry(app, { ...cost({ date: '2026-10-07' }), id, incomingId: inc })).toBe(id); expect(getEntry(app, id)).toMatchObject({ supplier: 'KRAUSE SAGT DANKE', date: '2026-10-08', incomingId: inc })
  })
})
const newWith = (o: object): A => { const a = newApp(); saveEntry(a, cost(o)); return a }

/** Liest das Archiv nur mit dem, was in der index.xml steht, wie ein Prüfprogramm */
const readArchive = (bytes: Uint8Array) => {
  const z = unzip(bytes), text = (n: string) => new TextDecoder().decode(z[n])
  using x = XmlDocument.fromString(text('index.xml')); const v = new DtdValidator(XmlDtd.fromString(text('gdpdu-01-09-2004.dtd'))); v.validate(x)
  const tables: Record<string, { types: Record<string, string>; rows: Record<string, string>[] }> = {}
  for (const t of x.find('//Table')) {
    const get = (n: unknown, q: string) => (n as { get(p: string): { content: string } | null }).get(q)?.content, find = (n: unknown, q: string) => (n as { find(p: string): unknown[] }).find(q)
    const cols = find(t, 'VariableLength/VariableColumn').map((c) => ({ name: get(c, 'Name')!, type: get(c, 'MaxLength') ? `A${get(c, 'MaxLength')}` : get(c, 'Date/Format') ?? `N${get(c, 'Numeric/Accuracy') ?? ''}` })), url = get(t, 'URL')!
    const [head, ...lines] = text(url).replace(/^\ufeff/, '').split('\r\n').slice(0, -1), cells = (l: string) => { const out: string[] = []; for (let p = 0; p <= l.length;) { const m = /("(?:[^"]|"")*"|[^;]*)(;|$)/y; m.lastIndex = p; const r = m.exec(l)!; out.push(r[1]); p = m.lastIndex; if (r[2] === '') break } return out }
    expect(cells(head).map((c) => c.slice(1, -1)), url).toEqual(cols.map((c) => c.name))
    const rows = lines.map((l) => { const c = cells(l); expect(c.length, `${url}: ${l}`).toBe(cols.length); return Object.fromEntries(c.map((raw, i) => {
      const { name, type } = cols[i]
      if (type[0] === 'A') { if (raw) expect(raw, `${url} ${name}`).toMatch(/^".*"$/); const s = raw.slice(1, -1).replaceAll('""', '"'); expect(s.length, `${url} ${name}`).toBeLessThanOrEqual(Number(type.slice(1))); return [name, s] }
      if (raw) expect(raw, `${url} ${name}`).toMatch(type === 'YYYY-MM-DD' ? /^\d{4}-\d\d-\d\d$/ : type === 'N' ? /^-?\d+$/ : new RegExp(`^-?\\d+,\\d{${type.slice(1)}}$`))
      return [name, raw]
    })) })
    tables[url] = { types: Object.fromEntries(cols.map((c) => [c.name, c.type])), rows }
  }
  return { z, tables, rows: (n: string) => tables[n]?.rows ?? [] }
}
describe('Archiv für die Prüfung', () => {
  it('beschreibt jede Liste und lässt sich ohne das Programm nachrechnen', async () => {
    const app = newApp({ actor: () => 'b1' }), c = app.saveContact({ ...partner, name: 'Käufer "Süd"; GmbH' }), stranger = app.saveContact({ ...partner, name: 'Ohne Beleg' })
    const d = await mk(app, { contactId: c.id, partner: { ...partner, name: 'Käufer "Süd"; GmbH', isPrivate: true }, lines: [line({ qty: '1.5', unitPrice: '10.123', name: 'Kabel\n3 m' }), line({ name: 'Buch', unitPrice: '5', taxCase: 'S7' })] })
    const pay = app.addPayment({ docId: d.id, date: '2026-10-10', amount: d.totals.gross, type: 'payment' }), e = saveEntry(app, cost({ note: 'Zeile 1\nZeile 2', files: [pdf('a')], paidDate: '2026-10-09' }))
    app.saveContact({ ...c, name: 'Käufer "Süd"; GmbH', city: 'Köln' }); app.saveContact({ ...stranger, city: 'Köln' }); app.saveProduct({ name: 'Stuhl', unit: 'C62', price: '50.125', taxCase: 'S19' })
    await load(app, [{ date: '2026-10-12', amount: '-9.99', name: 'Irgendwer', text: 'x' }]); closeMonth(app, '2026-10'); app.voidPayment(pay); saveEntry(app, { ...cost({ gross: '100.00', taxes: [] }), id: e }); await mk(app, { date: '2026-10-30', dueDate: '2026-11-13' })
    const { z, tables, rows } = readArchive(archiveExport(app, '2026-01-01', '2026-12-31').zip)
    // Alles, was als CSV im Paket liegt, ist auch beschrieben.
    expect(Object.keys(z).filter((n) => n.endsWith('.csv')).sort()).toEqual(Object.keys(tables).sort()); expect(Object.keys(z)).toContain('LIESMICH.txt')
    expect(rows('positionen.csv').slice(0, 2)).toMatchObject([{ Position: '1', Bezeichnung: 'Kabel 3 m', Menge: '1,5', Einzelpreis: '10,123', Steuersatz: '19' }, { Position: '2', Steuersatz: '7' }])
    expect(rows('ausgangsbelege.csv').map((r) => r.Nacherfasst)).toEqual(expect.arrayContaining(['', 'ja'])); expect(rows('ausgangsbelege.csv').find((r) => r.Nummer === d.number)).toMatchObject({ Partner: 'Käufer "Süd"; GmbH', Datum: '2026-10-05' })
    const money = rows('zahlungen.csv'), undo = money.find((r) => r['Hebt auf'] === String(pay))!; expect(undo).toMatchObject({ Betrag: `-${d.totals.gross.replace('.', ',')}`, Nacherfasst: 'ja' })
    expect(rows('ausgaben.csv').map((r) => [r.Brutto, r.Steuerbetrag, r['Hebt auf'], r.Nacherfasst])).toEqual([['119,00', '19,00', '', ''], ['-119,00', '-19,00', String(e), 'ja'], ['100,00', '0,00', '', 'ja']]); expect(rows('ausgaben.csv')[0].Notiz).toBe('Zeile 1 Zeile 2')
    // Wer im Zeitraum keinen Beleg hat, steht auch nicht im Archiv.
    expect(rows('kunden.csv').map((r) => r.Name)).toEqual(['Käufer "Süd"; GmbH']); expect(JSON.stringify(tables)).not.toContain('Ohne Beleg'); expect(rows('abschluesse.csv').map((r) => r.Monat)).toEqual(['2026-10']); expect(rows('einstellungen.csv').find((r) => r.Einstellung === 'name')!.Wert).toBe(company.name)
    // Kette und Verlauf nach der Anleitung in LIESMICH.txt
    let prev = '0'.repeat(64)
    for (const r of rows('protokoll.csv')) { expect(r['Vorherige Pruefsumme']).toBe(prev); prev = sha256([prev, r.Zeit, r.Aktion, r.Objekt, r.ID, r.Details, ...(r.Person ? [r.Person] : [])].join('\n')); expect(r.Pruefsumme, r.Nr).toBe(prev) }
    const log = new Map(rows('protokoll.csv').map((r) => [r.Nr, r])); expect(rows('verlauf.csv').length).toBeGreaterThan(0)
    for (const h of rows('verlauf.csv')) expect((JSON.parse(log.get(h.Nr)!.Details) as { state: string }).state).toBe(sha256([h.Zusatz, h.Vorher, h.Nachher].join('\n')))
  })
  it('kommt auch ohne Daten zurecht', async () => {
    const r = readArchive(archiveExport(newApp(), '2020-01-01', '2020-12-31').zip); expect(r.rows('ausgangsbelege.csv')).toEqual([]); expect(r.rows('protokoll.csv').length).toBeGreaterThan(0)
    expect(await code(() => archiveExport(newApp(), '2021-01-01', '2020-12-31'))).toBe('period_order')
  })
})

describe('Kopf des Protokolls', () => {
  it('lässt sich auch aus einer Sicherung lesen', () => {
    const app = newApp(); app.saveContact({ ...partner }); const h = app.db.head()!
    app.db.raw.exec('PRAGMA wal_checkpoint(TRUNCATE)'); expect(Db.headOf(app.db.path)).toEqual(h)
  })
})
