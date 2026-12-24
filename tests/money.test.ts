import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CATEGORIES, effectiveYear, guessCategory, rowIn, type CategoryId } from '../src/core/categories.ts'
import { findDate, readReceipt } from '../src/core/receipt.ts'
import { AppError } from '../src/core/errors.ts'
import type { Host } from '../src/service/api.ts'
import { acceptBank, assignBank, bankState, importBank } from '../src/service/bank.ts'
import { Companies } from '../src/service/companies.ts'
import { bookWaiting, draftFromIncoming, entryFile, gaps, getEntry, knownFile, learned, listEntries, saveEntry, suppliers, voidEntry, waiting } from '../src/service/entries.ts'
import { archiveExport } from '../src/service/exports.ts'
import { getIncoming, importFiles, setIncomingStatus } from '../src/service/incoming.ts'
import { profit, profitExport } from '../src/service/profit.ts'
import type { EntryInput } from '../src/service/types.ts'
import { camt } from './bank-samples.ts'
import { company, doc, line, newValidator, partner } from './helpers.ts'
import { newApp, secrets, tempDir, unzip } from './service-helpers.ts'

const code = async (f: () => unknown): Promise<string> => { try { await f(); return 'ok' } catch (e) { return e instanceof AppError ? e.code : (e as Error).message } }
type A = ReturnType<typeof newApp>
const priv = { ...partner, isPrivate: true }
const mk = async (app: A, o = {}) => app.finalize(app.saveDraft(doc({ eformat: 'pdf', date: '2026-03-01', serviceDate: '2026-03-01', dueDate: '2026-03-15', partner: priv, ...o })))
const e = (o: Partial<EntryInput> = {}): EntryInput => ({ supplier: 'Papier Müller', number: 'P-1', date: '2026-05-04', category: 'office', gross: '119', taxes: [{ rate: '19', tax: '19' }], paidDate: '2026-05-04', ...o })
const PNG = { name: 'bon.png', bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]) }
const rows = (l: { row: number | null; amount: string }[]) => l.map((r) => [r.row, r.amount])
const pay = (app: A, docId: number, date: string, amount: string, type: 'payment' | 'skonto' = 'payment') => app.addPayment({ docId, date, amount, type })

describe('Belege lesen', () => {
  it('liest Betrag, Steuer, Datum, Nummer und Lieferant aus einer Rechnung', () => {
    expect(readReceipt(['Muster Bürobedarf GmbH - Hauptstr. 1 - 10115 Berlin', 'Yıldız & Söhne GmbH', 'Musterstraße 12', 'Rechnungsnummer: 2026-4711', 'Rechnungsdatum: 04.05.2026', 'Pos Bezeichnung Menge Preis', '1 Papier A4 10 5,00 50,00', '2 Ordner 5 10,00 50,00', 'Summe netto 100,00 €', 'zzgl. 19 % MwSt 19,00 €', 'Gesamtbetrag 119,00 €', 'Zahlbar bis 18.05.2026', 'IBAN DE89 3704 0044 0532 0130 00'], 'Yıldız & Söhne GmbH'))
      .toEqual({ supplier: 'Muster Bürobedarf GmbH', number: '2026-4711', date: '2026-05-04', dueDate: '2026-05-18', gross: '119.00', taxes: [{ rate: '19', tax: '19.00' }], iban: 'DE89370400440532013000' })
  })
  it('liest gemischte Steuersätze und Kassenbons', () => {
    expect(readReceipt(['REWE Markt GmbH', 'Datum: 03.02.26 18:22', 'SUMME EUR 22,60', 'Geg. EC-Cash EUR 22,60', 'Steuer % Netto Steuer Brutto', 'A= 19,0% 10,00 1,90 11,90', 'B= 7,0% 10,00 0,70 10,70', 'Gesamtbetrag 20,00 2,60 22,60'])).toMatchObject({ supplier: 'REWE Markt GmbH', date: '2026-02-03', gross: '22.60', taxes: [{ rate: '19', tax: '1.90' }, { rate: '7', tax: '0.70' }] })
  })
  it('rät nichts, wenn nichts zu erkennen ist', () => {
    expect(readReceipt(['Hallo Welt'])).toEqual({}); expect(readReceipt([])).toEqual({})
    expect(readReceipt(['Gesamt 1.234,56 €', 'inkl. Steuer']).taxes).toBeUndefined()
    expect(readReceipt(['Total 1,234.56'])).toMatchObject({ gross: '1234.56' })
    expect([findDate('5. März 2026'), findDate('31.02.2026'), findDate('2026-12-24'), findDate('v1.2.3')]).toEqual(['2026-03-05', undefined, '2026-12-24', undefined])
  })
  it('kennt die Zeilen beider Vordrucke und häufige Lieferanten', () => {
    expect([27, 29, 36, 57, 70, 15].map((r) => rowIn(2025, r))).toEqual([27, 29, 36, 57, 70, 15])
    expect([27, 29, 36, 57, 70, 15].map((r) => rowIn(2026, r))).toEqual([29, 30, 37, 58, 71, 15])
    const g = (s: string, i = false) => guessCategory(s, i)?.category
    expect([g('Telekom Deutschland GmbH'), g('ARAL AG'), g('Finanzamt Köln', true), g('Hetzner Online'), g('Müller KG'), g('Entgeltabschluss 12/2026')]).toEqual(['telecom', 'car', 'vat_refund', 'it', undefined, 'other'])
    for (const c of Object.values(CATEGORIES)) for (const l of ['de', 'tr', 'en'] as const) expect(c.label[l]).toBeTruthy()
  })
})

describe('Ausgaben', () => {
  it('speichert mit Beleg, ändert nachvollziehbar und löscht nie wirklich', () => {
    const app = newApp(), id = saveEntry(app, e({ files: [PNG] }))
    expect(getEntry(app, id)).toMatchObject({ gross: '119.00', tax: '19.00', status: 'paid', open: '0.00', hasFile: true, files: [{ name: 'bon.png', mime: 'image/png', size: 7 }], payments: [{ amount: '119.00', bank: false }] })
    expect(knownFile(app, PNG.bytes)).toBe(id)
    saveEntry(app, e({ id, gross: '238', taxes: [{ rate: '19', tax: '38' }], paidDate: undefined }))
    expect(getEntry(app, id)).toMatchObject({ gross: '238.00', status: 'paid', payments: [{ amount: '238.00' }] })
    expect(app.db.get<{ detail: string }>("SELECT detail FROM audit WHERE entity = 'entry' AND action = 'update'")!.detail).toContain('"gross":{"from":"119.00","to":"238.00"}')
    saveEntry(app, e({ id, gross: '238', taxes: [{ rate: '19', tax: '38' }], paidDate: '' })); expect(getEntry(app, id).status).toBe('open')
    expect(() => app.db.run('DELETE FROM entries')).toThrow(/LOCKED/); expect(() => app.db.run('DELETE FROM entry_files')).toThrow(/LOCKED/); expect(() => app.db.run("UPDATE entry_files SET bytes = x'00'")).toThrow(/LOCKED/)
    voidEntry(app, id); expect([listEntries(app), knownFile(app, PNG.bytes)]).toEqual([[], null]); expect(app.db.all('SELECT id FROM entry_files')).toHaveLength(1)
    expect(app.db.verify().problems).toEqual([])
  })
  it('prüft Pflichtfelder und unmögliche Steuer', async () => {
    const app = newApp(), t = (o: Partial<EntryInput>) => code(() => saveEntry(app, e(o)))
    expect(await Promise.all([t({ supplier: ' ' }), t({ date: '' }), t({ gross: '0' }), t({ taxes: [{ rate: '19', tax: '60' }] }), t({ taxes: [{ rate: '19', tax: '-19' }] }), t({ category: 'asset' }), t({ category: 'quatsch' as CategoryId }), t({ files: [{ name: 'x.exe', bytes: new Uint8Array(3) }] })])).toEqual(['required', 'required', 'amount_zero', 'entry_tax', 'entry_tax', 'entry_years', 'required', 'entry_file'])
    expect(listEntries(app)).toEqual([])
    saveEntry(app, e({ category: 'staff' })); expect(listEntries(app)[0].taxes).toEqual([])
  })
  it('lernt vom letzten Beleg eines Lieferanten', () => {
    const app = newApp()
    saveEntry(app, e({ iban: 'DE89 3704 0044 0532 0130 00' })); saveEntry(app, e({ supplier: 'PAPIER MÜLLER GmbH', category: 'ads', number: 'P-2' }))
    expect(learned(suppliers(app), 'papier mueller')).toMatchObject({ category: 'ads', taxRate: '19', count: 2, iban: 'DE89370400440532013000' })
    expect(learned(suppliers(app), 'Papier Meier')).toBeUndefined()
  })
  it('macht aus geprüften E-Rechnungen Ausgaben', async () => {
    const seller = newApp(); seller.saveCompany({ ...company, name: 'Lieferant Nord KG', vatId: 'DE136695976', iban: 'DE89370400440532013000' })
    const bytes = async (o = {}) => { const id = await seller.finalize(seller.saveDraft(doc({ partner: { ...partner, name: company.name, vatId: company.vatId }, lines: [line({ qty: '1', unitPrice: '100' }), line({ qty: '1', unitPrice: '50', taxCase: 'S7' })], ...o }))); return seller.artifact(seller.getDoc(id).artifacts[0].id).bytes }
    const app = newApp(), [a, b] = await importFiles(app, [{ name: 'a.xml', bytes: await bytes() }, { name: 'b.xml', bytes: await bytes({ kind: 'credit_note' }) }])
    setIncomingStatus(app, a.id!, 'checked')
    const x = getIncoming(app, a.id!); expect(getEntry(app, x.entryId!)).toMatchObject({ supplier: 'Lieferant Nord KG', gross: '172.50', taxes: [{ rate: '19', tax: '19.00' }, { rate: '7', tax: '3.50' }], status: 'open', hasFile: true, dueDate: '2027-01-29', iban: 'DE89370400440532013000' })
    setIncomingStatus(app, a.id!, 'checked'); expect(listEntries(app)).toHaveLength(1)
    setIncomingStatus(app, a.id!, 'rejected'); expect(listEntries(app)).toHaveLength(0)
    expect(draftFromIncoming(app, b.id!)).toMatchObject({ gross: '-172.50', taxes: [{ tax: '-19.00' }, { tax: '-3.50' }] })
    app.savePrefs({ modules: [] }); setIncomingStatus(app, b.id!, 'checked'); expect(listEntries(app)).toHaveLength(0)
    expect(waiting(app)).toEqual([b.id]); expect(bookWaiting(app)).toBe(1); expect(waiting(app)).toEqual([])
  })
  it('hängt später eingereichte Belege an die Zahlung vom Konto, statt doppelt zu buchen', async () => {
    const seller = newApp(); seller.saveCompany({ ...company, name: 'Lieferant Nord KG', vatId: 'DE136695976', iban: 'DE89370400440532013000' })
    const sid = await seller.finalize(seller.saveDraft(doc({ partner: { ...partner, name: company.name, vatId: company.vatId }, lines: [line({ qty: '1', unitPrice: '100' })] }))), day = seller.getDoc(sid).date, xml = seller.artifact(seller.getDoc(sid).artifacts[0].id).bytes
    const app = newApp()
    await importBank(app, [{ name: 'k.xml', bytes: camt([{ date: day, amount: '-119.00', name: 'Lieferant Nord', text: 'Danke' }, { date: day, amount: '-119.00', name: 'Andere AG', text: 'Danke' }, { date: day, amount: '-49.95', name: 'Telekom Deutschland GmbH', text: '1' }]) }])
    for (const r of bankState(app).rows) assignBank(app, r.id, [], { category: 'telecom', taxRate: '0' })
    expect(gaps(app, { supplier: 'Telekom', gross: '49.95', date: day }).map((g) => [g.supplier, g.sure])[0]).toEqual(['Telekom Deutschland GmbH', true])
    expect(gaps(app, { supplier: 'Neu', gross: '119', date: day }).some((g) => g.sure)).toBe(false)
    const [a] = await importFiles(app, [{ name: 'a.xml', bytes: xml }]); setIncomingStatus(app, a.id!, 'checked')
    const l = listEntries(app); expect(l).toHaveLength(3)
    expect(l.find((x) => x.incomingId === a.id)).toMatchObject({ supplier: 'Lieferant Nord KG', category: 'telecom', tax: '19.00', status: 'paid', bank: true, hasFile: true })
    expect(gaps(app, {})).toHaveLength(2); expect(app.db.verify().problems).toEqual([])
    expect(() => app.db.run('UPDATE entries SET incoming_id = NULL')).toThrow(/LOCKED/)
  })
  it('zieht Kleinunternehmern keine Vorsteuer und bucht Zahlungen vom Konto', async () => {
    const app = newApp(); app.saveCompany({ ...company, smallBusiness: true })
    await importBank(app, [{ name: 'k.xml', bytes: camt([{ date: '2026-05-06', amount: '-119.00', name: 'Hetzner Online GmbH', text: 'R0012345678' }]) }])
    acceptBank(app, [bankState(app).rows[0].id])
    expect(listEntries(app)[0]).toMatchObject({ category: 'it', gross: '119.00', tax: '0.00', bank: true })
  })
})

describe('Einnahmen und Ausgaben (EÜR)', () => {
  it('trennt nach Zahlungsdatum, Steuersatz und Vordruckzeile', async () => {
    const app = newApp()
    const a = await mk(app, { lines: [line({ qty: '1', unitPrice: '100' }), line({ qty: '1', unitPrice: '50', taxCase: 'S7' })] })
    pay(app, a, '2026-04-01', '100'); pay(app, a, '2027-01-20', '72.50')
    const p26 = profit(app, 2026), p27 = profit(app, 2027)
    expect([p26.form, p26.exactForm, p27.form, p27.exactForm]).toEqual([2026, true, 2026, false])
    // Beide Jahre zusammen ergeben auf den Cent die Rechnung.
    const total = (r: number) => [p26, p27].map((p) => Number(p.income.find((x) => x.row === r)!.amount)).reduce((s, x) => s + x, 0).toFixed(2)
    expect([total(15), total(17), p26.incomeTotal, p27.incomeTotal]).toEqual(['150.00', '22.50', '100.00', '72.50'])
    expect(p26.months[3].in).toBe('100.00')
  })
  it('berücksichtigt Skonto, Storno mit Rückzahlung und spätere Korrekturen', async () => {
    const app = newApp(), a = await mk(app, { lines: [line({ qty: '1', unitPrice: '100' })] })
    pay(app, a, '2026-04-01', '116.62'); pay(app, a, '2026-04-01', '2.38', 'skonto')
    expect(rows(profit(app, 2026).income)).toEqual([[15, '98.00'], [17, '18.62']])
    await app.finalize(app.createFollowUp(a, 'cancellation')); pay(app, a, '2026-05-01', '-116.62')
    expect(profit(app, 2026).incomeTotal).toBe('0.00')
    const b = await mk(app, { lines: [line({ qty: '1', unitPrice: '100' }), line({ qty: '1', unitPrice: '100', taxCase: 'S7' })] })
    pay(app, b, '2026-06-01', '226')
    const before = rows(profit(app, 2026).income)
    // Erstattung nur der Position mit 7 Prozent im nächsten Jahr: 2026 bleibt unverändert, 2027 sinkt genau um diesen Teil.
    const c = app.createFollowUp(b, 'credit_note'), d = app.getDoc(c).data
    app.saveDraft({ ...d, date: '2027-02-01', lines: d.lines.filter((l) => l.taxCase === 'S7') }, c); await app.finalize(c); pay(app, b, '2027-02-02', '-107')
    expect(rows(profit(app, 2026).income)).toEqual(before); expect(rows(profit(app, 2027).income)).toEqual([[15, '-100.00'], [17, '-7.00']])
  })
  it('ordnet Ausgaben, Abschreibung, Bewirtung und Privates richtig ein', () => {
    const app = newApp()
    saveEntry(app, e()); saveEntry(app, e({ category: 'meals', gross: '119', number: 'B-1' }))
    saveEntry(app, e({ category: 'asset', date: '2026-10-05', gross: '4284', taxes: [{ rate: '19', tax: '684' }], years: 3, paidDate: '2027-02-01', number: 'L-1' }))
    saveEntry(app, e({ category: 'private', gross: '500', number: '' })); saveEntry(app, e({ category: 'nondeduct', supplier: 'Stadt', gross: '80' })); saveEntry(app, e({ category: 'homeoffice', supplier: 'Homeoffice', gross: '60' }))
    saveEntry(app, e({ category: 'income', supplier: 'Verkauf', gross: '119' })); saveEntry(app, e({ paidDate: '', number: 'P-9' }))
    const p = profit(app, 2026)
    // Bei einem Jahr Nutzungsdauer zählt der ganze Betrag im Jahr der Anschaffung.
    const pc = newApp(); saveEntry(pc, e({ category: 'asset', date: '2026-10-05', gross: '1190', taxes: [{ rate: '19', tax: '190' }], years: 1 })); expect([rows(profit(pc, 2026).expense), profit(pc, 2027).expense]).toEqual([[[34, '1000.00'], [58, '190.00']], []])
    // 3.600 € auf 36 Monate, 2026 sind Oktober bis Dezember dabei. Vorsteuer kommt erst mit der Zahlung.
    expect(rows(p.expense)).toEqual([[34, '300.00'], [52, '100.00'], [58, '38.00'], [64, '70.00'], [67, '60.00']])
    expect(p.notDeductible.map((r) => [r.label.de, r.amount])).toEqual([['Bewirtung von Geschäftspartnern', '30.00'], ['Gewerbesteuer, Bußgelder (nicht abziehbar)', '80.00']])
    expect([p.incomeTotal, p.expenseTotal, p.profit, p.hints.unpaid, p.hints.noFile.length]).toEqual(['119.00', '568.00', '-449.00', 1, 4])
    expect(rows(profit(app, 2027).expense)).toEqual([[34, '1200.00'], [58, '684.00']]); expect(rows(profit(app, 2029).expense)).toEqual([[34, '900.00']]); expect(profit(app, 2030).expense).toEqual([])
    expect(p.months[9].out).toBe('0.00')
  })
  it('zählt Umsatzsteuer Anfang Januar zum Vorjahr', () => {
    const app = newApp()
    const id = saveEntry(app, e({ category: 'vat_paid', supplier: 'Finanzamt', gross: '900', date: '2027-01-08', paidDate: '2027-01-08' }))
    expect(rows(profit(app, 2026).expense)).toEqual([[59, '900.00']]); expect(profit(app, 2027).expense).toEqual([])
    saveEntry(app, { ...e({ category: 'vat_paid', supplier: 'Finanzamt', gross: '900', date: '2027-01-08', paidDate: undefined }), id, taxYear: 2027 }); expect(profit(app, 2026).expense).toEqual([])
    expect([effectiveYear('2026-12-25', 2027), effectiveYear('2026-12-10', 2027), effectiveYear('2027-01-09', 2026), effectiveYear('2027-01-11', 2026)]).toEqual([2027, 2026, 2026, 2027])
  })
  it('behandelt Gutschriften an Lieferanten als Fremdleistung und Kleinunternehmer in Zeile 12', async () => {
    const app = newApp(), a = await mk(app, { kind: 'self_billing', eformat: 'xrechnung-cii', partner: { ...partner, phone: '+49 89 1', iban: 'DE89370400440532013000' }, lines: [line({ qty: '1', unitPrice: '100' })] }); pay(app, a, '2026-04-01', '119')
    expect(rows(profit(app, 2026).expense)).toEqual([[30, '100.00'], [58, '19.00']])
    const ku = newApp(); ku.saveCompany({ ...company, smallBusiness: true }); const b = await mk(ku, { lines: [line({ qty: '1', unitPrice: '100', taxCase: 'KU' })] }); pay(ku, b, '2026-04-01', '100')
    saveEntry(ku, e({ category: 'income', gross: '50', taxes: [] })); expect(rows(profit(ku, 2026).income)).toEqual([[12, '150.00']])
  })
  it('gibt PDF und Tabelle aus und nimmt alles ins Archiv auf', async () => {
    const app = newApp(); saveEntry(app, e({ files: [PNG] }))
    await importBank(app, [{ name: 'k.xml', bytes: camt([{ date: '2026-05-06', amount: '-10.00', name: 'Bank', text: 'Entgelt' }]) }])
    assignBank(app, bankState(app).rows[0].id, [], { category: 'other', taxRate: '0' })
    const pdf = await profitExport(app, 2026, 'pdf'), c = await profitExport(app, 2026, 'csv')
    expect(new TextDecoder('latin1').decode(pdf.bytes.slice(0, 5))).toBe('%PDF-'); if (process.env.NR_OUT) writeFileSync(join(process.env.NR_OUT, 'euer.pdf'), pdf.bytes)
    expect(new TextDecoder().decode(c.bytes)).toContain('"52";"Bürobedarf, Porto, Fachliteratur";"2026-05-04";"Papier Müller";"P-1";"100,00"')
    const z = unzip(archiveExport(app, '2026-05-01', '2026-05-31').zip), text = (n: string) => new TextDecoder().decode(z[n])
    expect(Object.keys(z)).toEqual(expect.arrayContaining(['Ausgaben/1_1_bon.png', 'ausgaben.csv', 'kontoumsaetze.csv'])); expect(text('ausgaben.csv')).toContain('Papier Müller'); expect(text('kontoumsaetze.csv')).toContain('Ausgabe 2')
    expect(entryFile(app, 1).bytes).toHaveLength(7)
  })
})

describe('Mehrere Firmen', () => {
  const host = {} as Host, v = newValidator(), opt = (dataDir: string) => ({ dataDir, fontsDir: 'resources/fonts', secrets, validate: (b: Uint8Array, n?: string) => v.validate(b, n) })
  it('hält Daten, Nummern und Sicherungen getrennt', async () => {
    const dir = tempDir(), bak = tempDir(), hub = new Companies(opt(dir), host)
    hub.app.saveCompany(company); hub.app.savePrefs({ uiLanguage: 'tr', theme: 'dark', backupDir: bak }); expect(existsSync(join(dir, 'firmen.json'))).toBe(false)
    await mk(hub.app); hub.api.companyAdd()
    expect(hub.api.state()).toMatchObject({ setup: false, prefs: { uiLanguage: 'tr', theme: 'dark' }, companies: [{ name: company.name, active: false }, { name: '', active: true }] })
    hub.app.saveCompany({ ...company, name: 'Zweite Firma' }); hub.app.savePrefs({ backupDir: bak }); expect(hub.app.listDocs()).toEqual([])
    const n = await mk(hub.app); expect(hub.app.getDoc(n).number).toBe('RE-2026-0001')
    for (const a of hub.all()) expect(a.autoBackup()).toBeTruthy()
    expect(readdirSync(bak)).toHaveLength(2)
    const [one, two] = hub.list(); hub.api.companySelect(one.id); expect(hub.app.company().name).toBe(company.name); hub.close()
    const again = new Companies(opt(dir), host); expect(again.list()).toEqual([{ ...one, active: true }, { ...two, active: false, name: 'Zweite Firma' }]); expect(JSON.parse(readFileSync(join(dir, 'firmen.json'), 'utf8')).active).toBe('haupt')
    expect(await code(() => again.api.companySelect('../x'))).toBe('not_found'); again.close()
    // Ohne Verzeichnisdatei zählen die vorhandenen Ordner.
    writeFileSync(join(dir, 'firmen.json'), '{kaputt'); const third = new Companies(opt(dir), host); expect(third.list()).toHaveLength(2); third.close()
  })
  it('verwirft nur eine unfertige Firma', async () => {
    const dir = tempDir(), hub = new Companies(opt(dir), host)
    hub.app.saveCompany(company); hub.api.companyAdd(); hub.api.companySelect('haupt'); hub.api.companyAdd(); expect(hub.list()).toHaveLength(2)
    hub.api.companyDiscard(); expect(hub.list()).toHaveLength(1); expect(readdirSync(join(dir, 'Firmen'))).toEqual([])
    expect(await code(() => hub.api.companyDiscard())).toBe('locked'); expect(hub.app.company().name).toBe(company.name); hub.close()
  })
})
