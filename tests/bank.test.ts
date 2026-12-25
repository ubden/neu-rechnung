import { describe, expect, it } from 'vitest'
import { readBankFile } from '../src/bank/read.ts'
import { AppError } from '../src/core/errors.ts'
import { zip } from '../src/service/zip.ts'
import { acceptBank, assignBank, bankChoices, bankOpen, bankState, importBank, numberMatcher, releaseBank, sameParty, undoImport } from '../src/service/bank.ts'
import { getEntry, listEntries, saveEntry } from '../src/service/entries.ts'
import { camt, csvs, CUST, LANDLORD, mt940, OWN, SHOP, type T } from './bank-samples.ts'
import { doc, line, partner } from './helpers.ts'
import { newApp } from './service-helpers.ts'

const enc = (s: string) => new TextEncoder().encode(s)
const code = async (f: () => unknown): Promise<string> => { try { await f(); return 'ok' } catch (e) { return e instanceof AppError ? e.code : (e as Error).message } }
type A = ReturnType<typeof newApp>
const mk = async (app: A, o = {}) => app.finalize(app.saveDraft(doc({ eformat: 'pdf', date: '2026-12-01', serviceDate: '2026-12-01', dueDate: '2026-12-15', partner: { ...partner, isPrivate: true }, ...o })))
const one = (net: string, o = {}) => ({ lines: [line({ qty: '1', unitPrice: net })], ...o })
const load = async (app: A, l: T[], name = 'auszug.xml') => (await importBank(app, [{ name, bytes: camt(l) }]))[0]
const row = (app: A, i = 0) => { const s = bankState(app); return [...s.rows].reverse()[i] }

const L: T[] = [
  { date: '2026-12-03', amount: '341.05', name: 'Käufer Test AG', iban: CUST, text: 'Rechnung RE-2026-0001 vielen Dank', ref: 'E2E-1' },
  { date: '2026-12-04', amount: '-49.95', name: 'Telekom Deutschland GmbH', iban: SHOP, text: 'Festnetz Vertragskonto 123456789' },
  { date: '2026-12-31', amount: '-1234.56', name: 'Finanzamt München', text: 'Umsatzsteuer November 2026' },
]
describe('Kontoauszüge lesen', () => {
  for (const [name, make] of Object.entries(csvs)) it(`CSV ${name}`, async () => {
    const r = await readBankFile(name === 'sparkasse' ? new Uint8Array(Buffer.from(make(L), 'latin1')) : enc(make(L)))
    expect(r.tx.map((t) => [t.date, t.amount])).toEqual(L.map((t) => [t.date, t.amount]))
    expect(`${r.tx[0].name} ${r.tx[0].purpose}`).toContain('RE-2026-0001')
    if (name !== 'ohne_kopf' && name !== 'commerzbank') { expect(r.tx.map((t) => t.name)).toEqual(L.map((t) => t.name)); if (name !== 'n26') expect(r.tx[0].account).toBe(OWN) }
    if (!['ing', 'commerzbank', 'ohne_kopf'].includes(name)) expect(r.tx[0].iban).toBe(CUST)
  })
  it('liest CAMT in alter und neuer Fassung, auch als ZIP', async () => {
    for (const o of [{ version: '02' }, { version: '08' }, { version: '08', kind: '052' as const }]) {
      const r = await readBankFile(camt([...L, { date: '2026-12-24', amount: '5.00', status: 'PDNG' }, { date: '2026-12-24', amount: '5.00', ccy: 'USD' }], o))
      expect(r).toMatchObject({ format: 'camt', pending: 1, foreign: 1 })
      expect(r.tx[0]).toEqual({ account: OWN, date: '2026-12-03', amount: '341.05', name: 'Käufer Test AG', iban: CUST, purpose: 'Rechnung RE-2026-0001 vielen Dank', ref: 'E2E-1' })
      expect(r.tx[2]).toMatchObject({ amount: '-1234.56', name: 'Finanzamt München', ref: '' })
    }
    const z = await readBankFile(zip([{ name: '2026-12-03.xml', data: camt([L[0]]) }, { name: '2026-12-04.xml', data: camt([L[1]], { version: '08' }) }]))
    expect(z.tx).toHaveLength(2)
  })
  it('teilt eine Sammelbuchung nur, wenn die Teile aufgehen', async () => {
    const parts = [{ amount: '100.00', name: 'A', text: 'RE-1' }, { amount: '50.00', name: 'B', text: 'RE-2' }]
    expect((await readBankFile(camt([{ date: '2026-12-03', amount: '150.00', parts }]))).tx.map((t) => [t.name, t.amount])).toEqual([['A', '100.00'], ['B', '50.00']])
    expect((await readBankFile(camt([{ date: '2026-12-03', amount: '149.00', parts }]))).tx.map((t) => t.amount)).toEqual(['149.00'])
  })
  it('liest MT940 mit Umbruch mitten im Wort und Jahreswechsel', async () => {
    const r = await readBankFile(mt940(L))
    expect(r.tx.map((t) => [t.date, t.amount, t.name])).toEqual(L.map((t) => [t.date, t.amount, t.name]))
    expect(r.tx[0]).toMatchObject({ account: OWN, iban: CUST, purpose: 'Rechnung RE-2026-0001 vielen Dank', ref: 'E2E-1' })
    const turn = await readBankFile(enc(':20:X\r\n:25:12030000/202051\r\n:60F:C261231EUR0,\r\n:61:2701021231D10,5NMSC\r\n:86:Text\r\n-'))
    expect(turn.tx[0]).toMatchObject({ date: '2026-12-31', amount: '-10.50', purpose: 'Text' })
  })
  it('weist fremde Dateien ab', async () => {
    for (const b of [enc('<xml/>'), enc('Hallo Welt'), enc('a;b;c\n1;2;3\n4;5;6'), new Uint8Array([1, 2, 3]), enc('<Document><BkToCstmrStmt>')]) expect(await code(() => readBankFile(b))).toBe('bank_format')
  })
})

describe('Einlesen ohne Doppelte', () => {
  it('erkennt bekannte Umsätze über Zeiträume und Formate hinweg', async () => {
    const app = newApp()
    expect(await load(app, L)).toMatchObject({ added: 3, known: 0 })
    expect(await load(app, L)).toMatchObject({ added: 0, known: 3 })
    for (const [name, bytes] of [['a.sta', mt940(L)], ['b.csv', enc(csvs.volksbank(L))], ['c.csv', enc(csvs.n26(L))], ['d.csv', enc(csvs.commerzbank(L))]] as const) expect((await importBank(app, [{ name, bytes }]))[0]).toMatchObject({ added: 0, known: 3 })
    expect(bankState(app)).toMatchObject({ open: 3, accounts: [{ iban: OWN, main: true, open: 3 }] })
    expect(bankState(app).imports).toHaveLength(1)
  })
  it('behält gleiche Beträge am selben Tag, wenn sie wirklich verschieden sind', async () => {
    const app = newApp(), twin = (n: number): T => ({ date: '2026-12-05', amount: '-10.00', name: `Laden Nummer${n}`, text: `Einkauf Filiale${n}` })
    expect(await load(app, [twin(1), twin(1)])).toMatchObject({ added: 2 })
    expect(await load(app, [twin(1), twin(1), twin(1)])).toMatchObject({ added: 1, known: 2 })
    expect(await load(app, [twin(7)])).toMatchObject({ added: 1, known: 0 })
  })
  it('nimmt einen Import zurück, solange nichts zugeordnet ist', async () => {
    const app = newApp()
    await load(app, L)
    const [imp] = bankState(app).imports, id = row(app).id
    assignBank(app, id, [], { category: 'private', taxRate: '0' })
    expect(await code(() => undoImport(app, imp.id))).toBe('bank_used')
    releaseBank(app, id); undoImport(app, imp.id)
    expect(bankState(app).rows).toEqual([]); expect(listEntries(app)).toEqual([]); expect(app.db.verify().problems).toEqual([])
    await load(app, L); expect(row(app).id).toBeGreaterThan(3)
  })
})

describe('Vorschläge', () => {
  it('findet Rechnungsnummern in jeder üblichen Schreibweise', () => {
    const m = numberMatcher('RE-2026-0025')
    for (const s of ['RE-2026-0025', 'Rechnung re 2026 0025 vom 3.12.', 'RE2026-0025', 'Rg. 2026-0025', 'RE-2026-00 25 Danke', 'Kd 10025 RE-2026-0025/12.12.2026']) expect(m(s), s).toBe(true)
    for (const s of ['RE-2026-00251', 'RE-2025-0025', '0025', 'Kunde 2026', 'ARE-2026-0026']) expect(m(s), s).toBe(false)
    expect(numberMatcher('125')('Rechnung Nr. 125 danke')).toBe(true); expect(numberMatcher('125')('Betrag 125 Euro')).toBe(false); expect(numberMatcher('-')('x')).toBe(false)
  })
  it('vergleicht Namen ohne Rechtsform und Reihenfolge', () => {
    expect([sameParty('Müller, Max', 'Max Mueller'), sameParty('Käufer GmbH', 'KAEUFER GMBH & CO. KG'), sameParty('Max Müller', 'Max Schmidt'), sameParty('', 'x')]).toEqual([true, true, false, false])
  })
  it('ordnet mit einem Klick alles Sichere zu', async () => {
    const app = newApp()
    const a = await mk(app, one('100')), b = await mk(app, one('200')), c = await mk(app, one('300', { skonto: { days: 10, percent: '2' } })), d = await mk(app, one('50', { partner: { ...partner, name: 'Petra Klein', isPrivate: true } })), e = await mk(app, one('70')), f = await mk(app, one('80'))
    await load(app, [
      { date: '2026-12-05', amount: '119.00', name: 'Irgendwer', text: 'Rechnung RE-2026-0001' },
      { date: '2026-12-06', amount: '349.86', name: 'Käufer Test AG', iban: CUST, text: 'RE 2026-0003 abzgl. Skonto' },
      { date: '2026-12-07', amount: '59.50', name: 'KLEIN, PETRA', text: 'danke' },
      { date: '2026-12-08', amount: '178.50', name: 'Käufer Test AG', iban: CUST, text: 'RE-2026-0005 und RE-2026-0006' },
      { date: '2026-12-09', amount: '100.00', name: 'Käufer Test AG', iban: CUST, text: 'Anzahlung RE-2026-0002' },
    ])
    const s = bankState(app)
    expect([...s.rows].reverse().map((r) => [r.suggestion?.level, r.suggestion?.why])).toEqual([['sure', 'number'], ['sure', 'skonto'], ['sure', 'name'], ['sure', 'number'], ['likely', 'number']])
    expect([s.sure, acceptBank(app), bankOpen(app)]).toEqual([4, 4, 1])
    const st = (id: number) => { const x = app.listDocs().find((y) => y.id === id)!; return [x.payStatus, x.open] }
    expect([a, b, c, d, e, f].map(st)).toEqual([['paid', '0.00'], ['overdue', '238.00'], ['paid', '0.00'], ['paid', '0.00'], ['paid', '0.00'], ['paid', '0.00']])
    expect(app.getDoc(c).payments).toMatchObject([{ amount: '349.86', type: 'payment', date: '2026-12-06', bank: 1 }, { amount: '7.14', type: 'skonto' }])
    expect(acceptBank(app, [row(app, 4).id])).toBe(1); expect(st(b)[1]).toBe('138.00')
    // Ein gelöster Umsatz macht auch das Skonto rückgängig.
    releaseBank(app, row(app, 1).id); expect(st(c)).toEqual(['overdue', '357.00']); expect(app.db.verify().problems).toEqual([])
  })
  it('schlägt einen Beleg nie zweimal vor und warnt bei zu frühen Zahlungen', async () => {
    const app = newApp()
    await mk(app, one('100'))
    await load(app, [{ date: '2026-12-05', amount: '119.00', text: 'RE-2026-0001' }, { date: '2026-12-06', amount: '119.00', text: 'RE-2026-0001 nochmal' }, { date: '2026-11-01', amount: '119.00', text: 'RE-2026-0001' }])
    const l = [...bankState(app).rows].reverse()
    expect(l.map((r) => r.suggestion?.level ?? null)).toEqual([null, 'sure', null])
  })
  it('verknüpft von Hand eingetragene Zahlungen, statt sie zu verdoppeln', async () => {
    const app = newApp(), a = await mk(app, one('100'))
    app.addPayment({ docId: a, date: '2026-12-04', amount: '119', type: 'payment' })
    const e = saveEntry(app, { supplier: 'Telekom', date: '2026-12-01', category: 'telecom', gross: '49.95', taxes: [{ rate: '19', tax: '7.98' }], paidDate: '2026-12-02' })
    await load(app, L.map((t) => (t.amount === '341.05' ? { ...t, amount: '119.00' } : t)))
    expect(acceptBank(app)).toBe(2)
    expect(app.getDoc(a).payments).toHaveLength(1); expect(getEntry(app, e)).toMatchObject({ status: 'paid', bank: true, payments: [{ amount: '49.95' }] })
    releaseBank(app, row(app, 0).id); expect(app.getDoc(a)).toMatchObject({ payStatus: 'paid', payments: [{ bank: 0, voided: 0 }] })
  })
  it('lernt Kategorien, erkennt eigene Konten und bucht Gleiches gemeinsam', async () => {
    const app = newApp(), rent = (m: string): T => ({ date: `2026-${m}-01`, amount: '-800.00', name: 'Hausverwaltung Berg', iban: LANDLORD, text: `Miete ${m}` })
    await load(app, [rent('09'), rent('10'), rent('11'), L[1], { date: '2026-11-20', amount: '-500.00', name: 'Yıldız', iban: OWN, text: 'Übertrag' }, { date: '2026-11-21', amount: '-12.00', name: 'Unbekannt 4711' }])
    expect([...bankState(app).rows].reverse().map((r) => [r.suggestion?.level, r.suggestion?.create?.category])).toEqual([['likely', 'rent'], ['likely', 'rent'], ['likely', 'rent'], ['sure', 'transfer'], [undefined, undefined], ['likely', 'telecom']])
    const c = bankChoices(app, row(app, 0).id)
    expect(c).toMatchObject({ create: { category: 'rent', taxRate: '0', supplier: 'Hausverwaltung Berg' } }); expect(c.alike).toHaveLength(2)
    expect(assignBank(app, row(app, 0).id, [], c.create, c.alike)).toBe(3)
    expect(listEntries(app).map((e) => [e.category, e.gross, e.status, e.date])).toEqual([['rent', '800.00', 'paid', '2026-11-01'], ['rent', '800.00', 'paid', '2026-10-01'], ['rent', '800.00', 'paid', '2026-09-01']])
    await load(app, [rent('12')]); expect(bankState(app).rows[1].suggestion).toMatchObject({ level: 'sure', why: 'learned' })
    acceptBank(app, [row(app, 6).id]); expect(listEntries(app).find((e) => e.category === 'telecom')).toMatchObject({ supplier: 'Telekom Deutschland GmbH', tax: '7.98', hasFile: false })
  })
  it('teilt einen Umsatz auf Rechnung und Gebühr auf und verteilt nie zu viel', async () => {
    const app = newApp(), a = await mk(app, one('100'))
    await load(app, [{ date: '2026-12-05', amount: '116.62', name: 'SumUp', text: 'Auszahlung' }])
    const id = row(app).id
    expect(await code(() => assignBank(app, id, [{ docId: a, amount: '119' }]))).toBe('bank_amount')
    const fee = saveEntry(app, { supplier: 'SumUp', date: '2026-12-05', category: 'other', gross: '2.38' })
    assignBank(app, id, [{ docId: a, amount: '119' }, { entryId: fee, amount: '-2.38' }])
    expect([bankOpen(app), app.getDoc(a).payStatus, getEntry(app, fee).status]).toEqual([0, 'paid', 'paid'])
    expect(await code(() => assignBank(app, id, [{ docId: a, amount: '1' }]))).toBe('bank_amount')
  })
  it('zahlt Stornos und Überzahlungen zurück', async () => {
    const app = newApp(), a = await mk(app, one('100'))
    app.addPayment({ docId: a, date: '2026-12-05', amount: '119', type: 'payment' })
    expect(app.listDocs().find((d) => d.id === a)!.refund).toBe('0.00')
    await app.finalize(app.createFollowUp(a, 'cancellation'))
    expect(app.listDocs().find((d) => d.id === a)).toMatchObject({ payStatus: 'cancelled', refund: '119.00' })
    await load(app, [{ date: '2026-12-20', amount: '-119.00', name: 'Käufer Test AG', iban: CUST, text: 'Erstattung RE-2026-0001' }])
    expect(row(app).suggestion).toMatchObject({ level: 'sure', items: [{ docId: a, kind: 'refund', amount: '-119.00' }] })
    acceptBank(app); expect(app.listDocs().find((d) => d.id === a)!.refund).toBe('0.00')
    expect(app.getDoc(a).payments.map((p) => p.amount)).toEqual(['119.00', '-119.00'])
  })
  it('trennt Käufe über PayPal nach Händler', async () => {
    const app = newApp(), pp = (shop: string, d: string): T => ({ date: d, amount: '-20.00', name: 'PayPal Europe S.a.r.l.', iban: SHOP, text: `1034 ${shop}, Ihr Einkauf bei ${shop}` })
    await load(app, [pp('Papierladen', '2026-12-01'), pp('Blumenhaus', '2026-12-02')])
    assignBank(app, row(app, 0).id, [], { ...bankChoices(app, row(app, 0).id).create, category: 'office' })
    expect(bankChoices(app, row(app, 1).id)).toMatchObject({ alike: [], create: { supplier: 'Blumenhaus', category: 'other' } })
  })
  it('bleibt auch mit vielen Umsätzen schnell', async () => {
    const app = newApp()
    for (let i = 0; i < 40; i++) app.db.run("INSERT INTO documents (status, kind, number, series, date, partner, net, tax, gross, data, created_at) VALUES ('final','invoice',?,'invoice','2026-01-01',?,?,?,?,?,'x')", `RE-2026-${String(i).padStart(4, '0')}`, `Kunde ${i}`, '100.00', '19.00', '119.00', JSON.stringify(doc({ date: '2026-01-01' })))
    await load(app, Array.from({ length: 1500 }, (_, i) => ({ date: `2026-${String((i % 12) + 1).padStart(2, '0')}-15`, amount: i % 2 ? '-10.00' : `${100 + i}.00`, name: `Partner Nr${i}`, text: `Zahlung ${i}` })))
    const t = performance.now(); bankState(app); expect(performance.now() - t).toBeLessThan(1500)
  })
})
