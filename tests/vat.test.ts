import { describe, expect, it } from 'vitest'
import Big from 'big.js'
import { readReceipt } from '../src/core/receipt.ts'
import { findTaxNo, toElster, validTaxNo, type Land } from '../src/core/taxno.ts'
import type { DocData, DocKind } from '../src/core/types.ts'
import { dueOf, easter, guessVat, nextPeriod, periodOf, prevPeriod, rangeOf, VAT_FIELDS, vatFigures, vatXml, type VatRule } from '../src/core/vat.ts'
import { AppError } from '../src/core/errors.ts'
import { bankChoices, bankState, importBank } from '../src/service/bank.ts'
import { getEntry, saveEntry, suppliers, voidEntry } from '../src/service/entries.ts'
import type { EntryInput, VatReport } from '../src/service/types.ts'
import { dropVatOwn, fileVat, ruleOf, saveVatOwn, saveVatRule, saveVatSpecial, unfileVat, vatDue, vatExport, vatPage } from '../src/service/vat.ts'
import { camt } from './bank-samples.ts'
import { company, doc, line, partner } from './helpers.ts'
import { newApp, older, tempDir } from './service-helpers.ts'

type A = ReturnType<typeof newApp>
const code = async (f: () => unknown): Promise<string> => { try { await f(); return 'ok' } catch (e) { return e instanceof AppError ? e.code : (e as Error).message } }
const start = (rule: Partial<VatRule> = {}, since = '2026-Q1'): A => { const app = newApp(); saveVatRule(app, { year: 2026, rule: { period: 'quarter', basis: 'soll', extended: false, ...rule }, since }); return app }
const data = (o: Partial<DocData> = {}): DocData => doc({ eformat: 'pdf', date: '2026-02-10', serviceDate: '2026-02-08', dueDate: '2026-02-24', lines: [line({ qty: '1', unitPrice: '1000' })], ...o })
const later = (d: string) => new Date(Date.parse(d) + 14 * 864e5).toISOString().slice(0, 10)
const mk = (app: A, o: Partial<DocData> = {}) => { const d = data(o); return app.finalize(app.saveDraft({ ...d, dueDate: d.kind === 'credit_note' ? undefined : later(d.date) })) }
const follow = (app: A, id: number, kind: DocKind, o: Partial<DocData> = {}) => { const n = app.createFollowUp(id, kind, [], []); return app.finalize(app.saveDraft({ ...app.getDoc(n).data, eformat: 'pdf', ...o }, n)) }
const pay = (app: A, docId: number, date: string, amount: string, type: 'payment' | 'skonto' | 'writeoff' = 'payment') => app.addPayment({ docId, date, amount, type })
const buy = (app: A, o: Partial<EntryInput> = {}) => saveEntry(app, { supplier: 'Papier Müller', number: 'P-1', date: '2026-02-04', category: 'office', gross: '119', taxes: [{ rate: '19', tax: '19' }], ...o })
const rep = (app: A, p: string): VatReport => vatPage(app, p).report!
const kz = (app: A, p: string) => ({ ...rep(app, p).kz, sum: rep(app, p).result })
const at = (o: Partial<DocData['partner']>) => ({ ...partner, name: 'Wiener Handels GmbH', street: 'Ring 1', zip: '1010', city: 'Wien', country: 'AT', vatId: 'ATU12345678', ...o })

describe('Steuernummer für ELSTER', () => {
  // Beispiele aus der Beschreibung der Steuerverwaltung
  const OK: [Land, string, string][] = [
    ['BW', '66815/08156', '2866081508156'], ['BY', '198/815/08152', '9198081508152'], ['BE', '97/815/08154', '1197081508154'], ['BB', '098/815/08157', '3098081508157'], ['HB', '97 123 01233', '2497012301233'], ['HH', '93/815/08150', '2293081508150'],
    ['HE', '053 815 08158', '2653081508158'], ['MV', '098/815/08157', '4098081508157'], ['NI', '88/815/08158', '2388081508158'], ['NW', '400/8150/8159', '5400081508159'], ['NW', '133/8150/8159', '5133081508159'], ['RP', '99/815/08152', '2799081508152'],
    ['SL', '096/815/08187', '1096081508187'], ['SN', '248/815/08156', '3248081508156'], ['ST', '198/815/08152', '3198081508152'], ['SH', '38/815/08154', '2138081508154'], ['TH', '198/815/08152', '4198081508152'],
  ]
  it('setzt die amtlichen Beispiele aller Länder um', () => {
    for (const [land, from, to] of OK) { expect(toElster(from, land), land).toBe(to); expect(validTaxNo(to), land).toBe(true); expect(toElster(to, land), land).toBe(to) }
    expect(toElster('53 815 08158', 'HE')).toBe('2653081508158')
  })
  it('erkennt Tippfehler', () => {
    for (const [land, from] of OK) { const bad = from.slice(0, -1) + ((Number(from.at(-1)) + 1) % 10); expect(toElster(bad, land), land).toBeUndefined() }
    expect([toElster('12/345', 'BE'), toElster('', 'BY'), validTaxNo('123')]).toEqual([undefined, undefined, false])
  })
  it('findet das Land über die Postleitzahl', () => {
    const zip: Partial<Record<Land, string>> = { BW: '70173', BY: '80331', BE: '10115', BB: '14467', HB: '28195', HH: '20095', HE: '60311', MV: '19053', NI: '30159', NW: '40213', RP: '55116', SL: '66111', SN: '01067', ST: '39104', SH: '24103', TH: '99084' }
    for (const [land, from, to] of OK) expect(findTaxNo(from, zip[land]), land).toEqual({ number: to, land })
    expect(findTaxNo('198/815/08152', '10115')).toBeUndefined(); expect(findTaxNo('198/815/08152', '10115', 'TH')?.number).toBe('4198081508152')
  })
})

describe('Fristen und Vordruck', () => {
  it('kennt Zeiträume und ihre Grenzen', () => {
    expect([periodOf('2026-11-30', 'month'), periodOf('2026-11-30', 'quarter'), nextPeriod('2026-Q4'), nextPeriod('2026-12'), prevPeriod('2026-01'), prevPeriod('2027-Q1')]).toEqual(['2026-11', '2026-Q4', '2027-Q1', '2027-01', '2025-12', '2026-Q4'])
    expect([rangeOf('2026-02'), rangeOf('2028-02'), rangeOf('2026-Q4')]).toEqual([{ from: '2026-02-01', to: '2026-02-28' }, { from: '2028-02-01', to: '2028-02-29' }, { from: '2026-10-01', to: '2026-12-31' }])
  })
  it('verschiebt die Frist auf den nächsten Werktag', () => {
    expect([easter(2026), easter(2027), easter(2038)]).toEqual(['2026-04-05', '2027-03-28', '2038-04-25'])
    // 10.01.2027 ist ein Sonntag, 10.10.2026 ein Samstag, 10.04.2026 ein gewöhnlicher Freitag
    expect([dueOf('2026-Q4', false), dueOf('2026-Q3', false), dueOf('2026-Q1', false), dueOf('2026-Q4', true), dueOf('2026-12', true), dueOf('2026-01', true)]).toEqual(['2027-01-11', '2026-10-12', '2026-04-10', '2027-02-10', '2027-02-10', '2026-03-10'])
    // Karfreitag, 10.04.2020, danach Ostern
    expect(dueOf('2020-03', false)).toBe('2020-04-14')
  })
  it('rechnet wie der Vordruck: volle Euro, Steuer daraus, § 13b hebt sich auf', () => {
    const f = vatFigures(new Map([['81', new Big('1000.99')], ['86', new Big('-50.50')], ['46', new Big('200.75')], ['89', new Big('99.99')], ['66', new Big('12.345')]]), true)
    expect(f.kz).toEqual({ 81: '1000', 86: '-50', 89: '99', 46: '200', 47: '38.00', 66: '12.35', 61: '18.81', 67: '38.00' })
    expect(f.result).toBe('174.15')
    expect(vatFigures(new Map([['46', new Big('200')]]), false)).toMatchObject({ kz: { 46: '200', 47: '38.00' }, result: '38.00' })
    expect(VAT_FIELDS.map((x) => x.line)).toEqual([...VAT_FIELDS.map((x) => x.line)].sort((a, b) => a - b))
  })
  it('schreibt die Datei für Mein ELSTER', () => {
    const b = vatXml({ period: '2026-Q2', taxNo: '5133081508159', name: 'Yıldız & Söhne € GmbH', made: '2026-07-08', kz: { 66: '38.00', 81: '1037', 86: '1000' }, corrected: true }), s = Buffer.from(b).toString('latin1')
    expect(s).toContain('<?xml version="1.0" encoding="ISO-8859-15" standalone="no"?>'); expect(s).toContain('xmlns="http://finkonsens.de/elster/elsteranmeldung/ustva/v2026" version="2026"')
    expect(s).toContain('<Name>Yildiz &amp; S\u00f6hne \u00a4 GmbH</Name>')
    expect(s.replace(/\s+/g, '')).toContain('<Jahr>2026</Jahr><Zeitraum>42</Zeitraum><Steuernummer>5133081508159</Steuernummer><Kz10>1</Kz10><Kz66>38.00</Kz66><Kz81>1037</Kz81><Kz86>1000</Kz86></Umsatzsteuervoranmeldung>')
    expect(Buffer.from(vatXml({ period: '2026-03', taxNo: '1', name: 'x', made: '2026-04-01', kz: {}, corrected: false })).toString()).toContain('<Zeitraum>03</Zeitraum>')
  })
})

describe('Voranmeldung aus Rechnungen', () => {
  it('zählt bei Soll-Versteuerung zum Tag der Leistung', async () => {
    const app = start(); await mk(app); await mk(app, { serviceDate: '2026-03-31', date: '2026-04-02', lines: [line({ qty: '1', unitPrice: '100', taxCase: 'S7' })] }); buy(app)
    expect(kz(app, '2026-Q1')).toEqual({ 81: '1000', 86: '100', 66: '19.00', sum: '178.00' }); expect(kz(app, '2026-Q2')).toEqual({ sum: '0.00' })
    expect(rep(app, '2026-Q1').lines.map((l) => [l.kz, l.line, l.value, l.tax, l.items.length])).toEqual([['81', 13, '1000', '190.00', 1], ['86', 14, '100', '7.00', 1], ['66', 38, '19.00', null, 1]])
  })
  it('zählt bei Ist-Versteuerung mit dem Geldeingang', async () => {
    const app = start({ basis: 'ist' }), id = await mk(app); expect(kz(app, '2026-Q1')).toEqual({ sum: '0.00' })
    pay(app, id, '2026-04-20', '595'); pay(app, id, '2026-07-05', '583.10'); pay(app, id, '2026-07-05', '11.90', 'skonto')
    expect([kz(app, '2026-Q2'), kz(app, '2026-Q3')]).toEqual([{ 81: '500', sum: '95.00' }, { 81: '490', sum: '93.10' }])
  })
  it('mindert den Umsatz um Skonto und nennt Forderungsausfälle', async () => {
    const app = start(), a = await mk(app), b = await mk(app)
    pay(app, a, '2026-04-02', '1166.20'); pay(app, a, '2026-04-02', '23.80', 'skonto'); pay(app, b, '2026-07-01', '1190', 'writeoff')
    expect([kz(app, '2026-Q1'), kz(app, '2026-Q2'), kz(app, '2026-Q3')]).toEqual([{ 81: '2000', sum: '380.00' }, { 81: '-20', sum: '-3.80' }, { 81: '-1000', 50: '1000', sum: '-190.00' }])
  })
  it('versteuert Abschläge bei Zahlung und den Rest mit der Schlussrechnung', async () => {
    const app = start(), a = await mk(app, { kind: 'partial', lines: [line({ qty: '1', unitPrice: '400' })], serviceDate: undefined })
    expect(kz(app, '2026-Q1')).toEqual({ sum: '0.00' }); pay(app, a, '2026-03-05', '476')
    const n = app.getDoc(a).number!; await mk(app, { kind: 'final', date: '2026-05-10', serviceDate: '2026-05-08', preceding: [{ id: a, number: n, date: '2026-02-10' }], lines: [line({ qty: '1', unitPrice: '1000' }), line({ qty: '-1', unitPrice: '400', name: `Abzug ${n}` })] })
    expect([kz(app, '2026-Q1'), kz(app, '2026-Q2')]).toEqual([{ 81: '400', sum: '76.00' }, { 81: '600', sum: '114.00' }])
  })
  it('nimmt einen unbezahlten Abschlag erst mit der Leistung auf', async () => {
    const app = start(), a = await mk(app, { kind: 'partial', lines: [line({ qty: '1', unitPrice: '400' })], serviceDate: undefined }), n = app.getDoc(a).number!
    await mk(app, { kind: 'final', date: '2026-05-10', serviceDate: '2026-05-08', preceding: [{ id: a, number: n, date: '2026-02-10' }], lines: [line({ qty: '1', unitPrice: '1000' }), line({ qty: '-1', unitPrice: '400', name: `Abzug ${n}` })] })
    expect([kz(app, '2026-Q1'), kz(app, '2026-Q2')]).toEqual([{ sum: '0.00' }, { 81: '1000', sum: '190.00' }])
  })
  it('ordnet Ausland, § 13b und steuerfreie Umsätze zu', async () => {
    const app = start(), l = (taxCase: DocData['lines'][number]['taxCase'], unitPrice: string) => ({ lines: [line({ qty: '1', unitPrice, taxCase })] }), ch = { ...partner, country: 'CH', zip: '8001', city: 'Zürich', vatId: undefined }
    await mk(app, { ...l('RC13B', '100') }); await mk(app, { ...l('IC', '200'), partner: at({}) }); await mk(app, { ...l('RC_EU', '300'), partner: at({}) }); await mk(app, { ...l('TRIANGLE', '400'), partner: at({}) }); await mk(app, { ...l('EX', '500'), partner: ch }); await mk(app, { ...l('E4', '600') }); await mk(app, { ...l('O', '700'), partner: ch }); await mk(app, { ...l('Z0', '800') })
    await mk(app, { prices: 'gross', partner: { name: 'Josef Beispiel', street: 'Ring 1', zip: '1010', city: 'Wien', country: 'AT', isPrivate: true }, lines: [line({ qty: '1', gross: '120', unitPrice: '100', taxCase: 'OSS:AT:20' })] })
    expect(kz(app, '2026-Q1')).toEqual({ 60: '100', 41: '200', 21: '300', 42: '400', 43: '500', 48: '600', 45: '800', 87: '800', sum: '0.00' }); expect(rep(app, '2026-Q1').hints).toMatchObject({ recap: true, margin: '0.00' })
  })
  it('nimmt EU-Lieferungen mit der Rechnung auf, spätestens im Folgemonat', async () => {
    const app = start({ period: 'month' }, '2026-01'), l = { partner: at({}), lines: [line({ qty: '1', unitPrice: '200', taxCase: 'IC' })], serviceDate: '2026-02-20' }
    await mk(app, { ...l, date: '2026-03-02' }); await mk(app, { ...l, date: '2026-05-15' })
    expect([kz(app, '2026-02'), kz(app, '2026-03'), kz(app, '2026-05')]).toEqual([{ sum: '0.00' }, { 41: '400', sum: '0.00' }, { sum: '0.00' }])
  })
  it('lässt Differenzbesteuerung weg und sagt es', async () => {
    const app = start(); await mk(app, { lines: [line({ qty: '1', unitPrice: '300', taxCase: 'MARGIN_USED' })] })
    expect(kz(app, '2026-Q1')).toEqual({ sum: '0.00' }); expect(rep(app, '2026-Q1').hints.margin).toBe('300.00')
  })
  it('macht aus einer Gutschrift an einen Lieferanten Vorsteuer', async () => {
    const app = start(); await mk(app, { kind: 'self_billing', partner: { ...partner, iban: 'DE02120300000000202051' } })
    expect(kz(app, '2026-Q1')).toEqual({ 66: '190.00', sum: '-190.00' })
  })
})

describe('Storno, Korrektur und Erstattung', () => {
  const change = { reason: 'Falscher Betrag' }
  it('wirken zurück, solange nichts gesendet ist', async () => {
    const app = start(), a = await mk(app), b = await mk(app); await follow(app, a, 'cancellation', { date: '2026-05-02' }); await follow(app, b, 'correction', { ...change, date: '2026-05-02', lines: [line({ qty: '1', unitPrice: '900' })] })
    expect([kz(app, '2026-Q1'), kz(app, '2026-Q2')]).toEqual([{ 81: '900', sum: '171.00' }, { sum: '0.00' }])
  })
  it('zählen nach dem Senden ab ihrem Tag, wenn die Steuer sinkt', async () => {
    const app = start(), a = await mk(app), b = await mk(app); fileVat(app, '2026-Q1')
    await follow(app, a, 'cancellation', { date: '2026-05-02' }); await follow(app, b, 'correction', { ...change, date: '2026-05-02', lines: [line({ qty: '1', unitPrice: '900' })] })
    expect([kz(app, '2026-Q1'), kz(app, '2026-Q2')]).toEqual([{ 81: '2000', sum: '380.00' }, { 81: '-1100', sum: '-209.00' }]); expect(rep(app, '2026-Q1')).toMatchObject({ state: 'filed', changes: [] })
  })
  it('verlangen eine berichtigte Voranmeldung, wenn die Steuer zu niedrig war', async () => {
    const app = start(), a = await mk(app); fileVat(app, '2026-Q1'); const c = await follow(app, a, 'correction', { ...change, date: '2026-05-02', lines: [line({ qty: '1', unitPrice: '1500' })] })
    expect(kz(app, '2026-Q1')).toEqual({ 81: '1500', sum: '285.00' }); expect(rep(app, '2026-Q1')).toMatchObject({ state: 'changed' }); expect(rep(app, '2026-Q1').changes.map((x) => [x.kz, x.docId, x.was, x.now])).toEqual(expect.arrayContaining([['81', c, null, '1500.00'], ['81', a, '1000.00', null]]))
    fileVat(app, '2026-Q1'); expect(rep(app, '2026-Q1')).toMatchObject({ state: 'filed', filed: [{ corrected: false }, { corrected: true, result: '285.00' }] })
  })
  it('behandeln Storno mit neuer Rechnung als eine Berichtigung', async () => {
    const app = start(), a = await mk(app); fileVat(app, '2026-Q1'); await follow(app, a, 'cancellation', { date: '2026-05-02' }); await mk(app, { date: '2026-05-03', lines: [line({ qty: '1', unitPrice: '800' })] })
    expect([kz(app, '2026-Q1'), kz(app, '2026-Q2')]).toEqual([{ 81: '1000', sum: '190.00' }, { 81: '-200', sum: '-38.00' }])
  })
  it('zählen Erstattungen am Tag der Erstattung, mit und ohne Bezug', async () => {
    const app = start(), a = await mk(app); await follow(app, a, 'credit_note', { date: '2026-05-02', reason: 'Mangel', lines: [line({ qty: '1', unitPrice: '100' })] }); await mk(app, { kind: 'credit_note', reason: 'Bonus', date: '2026-07-02', serviceDate: '2026-07-02', projectRef: 'P-9', lines: [line({ qty: '1', unitPrice: '50' })] })
    expect(['Q1', 'Q2', 'Q3'].map((q) => kz(app, `2026-${q}`))).toEqual([{ 81: '1000', sum: '190.00' }, { 81: '-100', sum: '-19.00' }, { 81: '-50', sum: '-9.50' }])
  })
  it('verteilen bei Ist-Versteuerung zurückgezahltes Geld', async () => {
    const app = start({ basis: 'ist' }), a = await mk(app); pay(app, a, '2026-02-20', '1190'); const c = await follow(app, a, 'credit_note', { date: '2026-05-02', reason: 'Mangel' }); pay(app, a, '2026-05-05', '-1190'); void c
    expect([kz(app, '2026-Q1'), kz(app, '2026-Q2')]).toEqual([{ 81: '1000', sum: '190.00' }, { 81: '-1000', sum: '-190.00' }])
  })
})

describe('Einkäufe', () => {
  it('berechnet Steuer und Vorsteuer für Leistungen aus dem Ausland selbst', () => {
    const app = start(); buy(app, { supplier: 'Google Ireland Limited', category: 'ads', gross: '100.40', taxes: [], vat: 'eu_service' }); buy(app, { supplier: 'Zoom Inc.', category: 'it', gross: '50', taxes: [], vat: 'rc' }); buy(app, { supplier: 'Boeken B.V.', category: 'goods', gross: '200', taxes: [], vat: 'eu_goods7' }); buy(app, { supplier: 'Mebel Sp. z o.o.', category: 'gwg', gross: '300', taxes: [], vat: 'eu_goods' })
    expect(kz(app, '2026-Q1')).toEqual({ 46: '100', 47: '19.00', 84: '50', 85: '9.50', 89: '300', 93: '200', 61: '71.00', 67: '28.50', sum: '0.00' })
  })
  it('nimmt Einfuhrumsatzsteuer auf, auch wenn die Rechnung nur daraus besteht', async () => {
    const app = start(); buy(app, { supplier: 'DHL', category: 'goods', gross: '57', taxes: [{ rate: 'import', tax: '57' }] }); expect(kz(app, '2026-Q1')).toEqual({ 62: '57.00', sum: '-57.00' })
    expect(await code(() => buy(app, { gross: '50', taxes: [{ rate: 'import', tax: '51' }] }))).toBe('entry_tax'); expect(suppliers(app)[0].taxRate).toBe('mix')
  })
  it('mindert die Vorsteuer um Skonto', () => {
    const app = start(), id = buy(app, { gross: '1190', taxes: [{ rate: '19', tax: '190' }] }); app.db.run("INSERT INTO payments (entry_id, date, amount, type, bank_made, cash, created_at) VALUES (?, '2026-04-02', '1166.20', 'payment', 0, 0, 'x'), (?, '2026-04-02', '23.80', 'skonto', 0, 0, 'x')", id, id)
    expect([kz(app, '2026-Q1'), kz(app, '2026-Q2')]).toEqual([{ 66: '190.00', sum: '-190.00' }, { 66: '-3.80', sum: '3.80' }])
  })
  it('versteuert andere Einnahmen und fragt bei Einnahmen ohne Steuer nach', () => {
    const app = start(); buy(app, { supplier: 'Autohaus', category: 'asset_sale', gross: '2380', taxes: [{ rate: '19', tax: '380' }] }); buy(app, { supplier: 'Alt', category: 'income', gross: '116', taxes: [{ rate: '16', tax: '16' }] }); buy(app, { supplier: 'Unklar', category: 'income', gross: '80', taxes: [] })
    expect(kz(app, '2026-Q1')).toEqual({ 81: '2000', 35: '100', 36: '16.00', sum: '396.00' }); expect(rep(app, '2026-Q1').hints.untaxed).toEqual({ count: 1, sum: '80.00' })
  })
  it('behält die Steuerart beim Ändern und lernt sie für den nächsten Beleg', () => {
    const app = start(), id = buy(app, { supplier: 'Meta Platforms Ireland', category: 'ads', taxes: [], vat: 'eu_service' }); buy(app, { id, supplier: 'Meta Platforms Ireland', category: 'ads', gross: '130', taxes: [] })
    expect(getEntry(app, id)).toMatchObject({ gross: '130.00', vat: 'eu_service' }); expect(suppliers(app)[0]).toMatchObject({ vat: 'eu_service', taxRate: '0' })
    buy(app, { id, supplier: 'Meta', category: 'ads', gross: '119' }); expect(getEntry(app, id).vat).toBe(''); expect(() => buy(app, { category: 'staff', taxes: [], vat: 'rc' })).not.toThrow(); expect(suppliers(app)[0].vat).toBe('')
  })
  it('rät am Namen, ob die Steuer hier geschuldet wird', () => {
    expect(['Google Ireland Limited', 'Meta Platforms Ireland Ltd.', 'Amazon Web Services EMEA SARL', 'OpenAI Ireland Ltd', 'Zoom Video Communications, Inc.', 'GitHub, Inc.', 'Telekom Deutschland GmbH', 'Microsoft Deutschland GmbH', 'Müller KG', 'Papier Müller', 'bol.com B.V.'].map((n) => guessVat(n))).toEqual(['eu_service', 'eu_service', 'eu_service', 'eu_service', 'rc', 'rc', '', '', '', '', 'eu_service'])
    expect(guessVat('Mebel Sp. z o.o.', 'goods')).toBe('eu_goods')
  })
  it('schlägt es beim Kontoumsatz vor', async () => {
    const app = start(); await importBank(app, [{ name: 'a.xml', bytes: camt([{ date: '2026-02-03', amount: '-50.00', name: 'Google Ireland Limited', text: 'Google Ads 123' }]) }])
    const r = bankState(app).rows[0]; expect(r.suggestion?.create).toMatchObject({ category: 'ads', taxRate: '0', vat: 'eu_service' }); expect(bankChoices(app, r.id).create).toMatchObject({ vat: 'eu_service' })
  })
  it('liest den Hinweis auf dem Beleg', () => {
    const l = (...x: string[]) => readReceipt(['Beispiel Ltd', 'Total EUR 100,00', ...x]).vat
    expect([l('VAT ID IE3206488LH', 'Reverse charge'), l('Steuerschuldnerschaft des Leistungsempfängers', 'USt-IdNr. DE123456788'), l('Steuerfreie innergemeinschaftliche Lieferung', 'NL123456789B01'), l()]).toEqual(['eu_service', 'rc', 'eu_goods', undefined])
  })
})

describe('Festlegen und senden', () => {
  it('fragt erst nach den Regeln und schlägt den Beginn vor', async () => {
    const app = newApp(); expect(vatPage(app)).toMatchObject({ setup: { ready: false }, report: null }); expect([await code(() => fileVat(app, '2026-Q1')), await code(() => vatExport(app, '2026-Q1', 'xml')), vatDue(app)]).toEqual(['vat_setup', 'vat_setup', null])
    saveVatRule(app, { year: 2026, rule: { period: 'month', basis: 'soll', extended: false } }); expect(vatPage(app).setup).toMatchObject({ ready: true, since: expect.stringMatching(/^\d{4}-\d\d$/) })
  })
  it('gilt mit neuen Regeln erst ab dem Jahr', () => {
    const c = { years: { 2026: { period: 'quarter', basis: 'soll', extended: false }, 2028: { period: 'month', basis: 'ist', extended: true } } } as const
    expect([ruleOf(c, 2025).period, ruleOf(c, 2027).period, ruleOf(c, 2028).basis, ruleOf(undefined, 2026).period]).toEqual(['quarter', 'quarter', 'ist', 'quarter'])
  })
  it('erinnert an den ersten offenen Zeitraum', () => {
    const app = start(); expect(vatDue(app)).toMatchObject({ period: '2026-Q1', due: '2026-04-10' }); expect(vatDue(app)!.days).toBeLessThan(0)
    fileVat(app, '2026-Q1'); expect(vatDue(app)?.period).toBe('2026-Q2'); expect(app.state().vat).toMatchObject({ shown: true, due: { period: '2026-Q2' } })
    unfileVat(app, rep(app, '2026-Q1').filed[0].id); expect(vatDue(app)?.period).toBe('2026-Q1')
    app.savePrefs({ modules: ['bank'] }); expect(app.state().vat).toEqual({ shown: false, due: null })
  })
  it('sperrt Gesendetes und nicht abgelaufene Zeiträume', async () => {
    const app = start(); fileVat(app, '2026-Q1'); expect(() => app.db.run("UPDATE vat_returns SET data = '{}'")).toThrow(/LOCKED/); expect(() => app.db.run('DELETE FROM vat_returns')).toThrow(/LOCKED/)
    expect([await code(() => fileVat(app, '2099-Q1')), await code(() => fileVat(app, 'quatsch')), await code(() => unfileVat(app, 99))]).toEqual(['vat_running', 'not_found', 'not_found']); expect(app.db.verify().problems).toEqual([])
  })
  it('meldet jede spätere Änderung mit Beleg', () => {
    const app = start(), id = buy(app); fileVat(app, '2026-Q1'); const n = buy(app, { number: 'P-2', gross: '238', taxes: [{ rate: '19', tax: '38' }] }); voidEntry(app, id)
    expect(vatPage(app).periods[0]).toMatchObject({ period: '2026-Q1', state: 'changed' }); expect(rep(app, '2026-Q1').changes).toEqual([{ kz: '66', party: 'Papier Müller', number: 'P-1', was: '19.00', now: null, entryId: id }, { kz: '66', party: 'Papier Müller', number: 'P-2', was: null, now: '38.00', entryId: n }])
  })
  it('nimmt eigene Beträge auf und beendet Wiederholungen nur für die Zukunft', async () => {
    const app = start(); saveVatOwn(app, { kz: '81', amount: '300', note: 'Privatnutzung Firmenwagen', from: '2026-Q1', each: true }); saveVatOwn(app, { kz: '66', amount: '10.55', note: 'Fahrkarten', from: '2026-Q2', each: false })
    expect(['Q1', 'Q2', 'Q3'].map((q) => kz(app, `2026-${q}`).sum)).toEqual(['57.00', '46.45', '57.00'])
    dropVatOwn(app, 1, '2026-Q3'); expect(['Q1', 'Q2', 'Q3'].map((q) => kz(app, `2026-${q}`).sum)).toEqual(['57.00', '46.45', '0.00'])
    expect([await code(() => saveVatOwn(app, { kz: '46', amount: '1', note: 'x', from: '2026-Q1', each: false })), await code(() => saveVatOwn(app, { kz: '81', amount: '0', note: 'x', from: '2026-Q1', each: false })), await code(() => saveVatOwn(app, { kz: '81', amount: '5', note: ' ', from: '2026-Q1', each: false }))]).toEqual(['required', 'amount_zero', 'required'])
  })
  it('zieht die Sondervorauszahlung im Dezember ab und schlägt sie vor', () => {
    const app = start({ period: 'month', extended: true }, '2026-01'); for (let m = 1; m <= 12; m++) saveVatOwn(app, { kz: '65', amount: '110', note: 'x', from: `2026-${String(m).padStart(2, '0')}`, each: false })
    expect(rep(app, '2027-01').hints.special).toBe('120.00'); saveVatSpecial(app, 2026, '100'); expect(rep(app, '2026-01').hints.special).toBeNull(); expect(kz(app, '2026-12')).toEqual({ 65: '110.00', 39: '100.00', sum: '10.00' }); expect(kz(app, '2026-11')).toEqual({ 65: '110.00', sum: '110.00' })
    // Die abgezogene Sondervorauszahlung zählt für den Vorschlag wieder mit.
    expect(rep(app, '2027-01').hints.special).toBe('120.00')
  })
  it('verlangt von Kleinunternehmern nur dann etwas, wenn sie Steuer schulden', async () => {
    const app = start(); app.saveCompany({ ...company, smallBusiness: true }); expect([app.state().vat.shown, vatDue(app), vatPage(app).periods]).toEqual([false, null, []])
    await mk(app, { lines: [line({ qty: '1', unitPrice: '500', taxCase: 'KU' })] }); buy(app, { supplier: 'Google Ireland', category: 'ads', gross: '100', taxes: [], vat: 'eu_service', date: '2026-05-05' })
    expect(app.state().vat).toMatchObject({ shown: true, due: { period: '2026-Q2' } }); expect(kz(app, '2026-Q2')).toEqual({ 46: '100', 47: '19.00', sum: '19.00' })
  })
  it('kommt zu vorhandenen Daten dazu, ohne sie zu ändern', () => {
    const dir = tempDir(), app = newApp({ dataDir: dir }); app.savePrefs({ modules: ['bank', 'expenses'] }); const id = buy(app), before = getEntry(app, id).gross
    older(app, 8)
    const next = newApp({ dataDir: dir, setup: false }); expect(next.prefs().modules).toEqual(['bank', 'expenses', 'vat']); expect(getEntry(next, id)).toMatchObject({ gross: before }); expect(next.db.verify().ok).toBe(true); expect(next.setting('vat')).toBeUndefined()
    next.savePrefs({ modules: ['bank', 'expenses'] }); next.db.raw.close(); expect(newApp({ dataDir: dir, setup: false }).prefs().modules).toEqual(['bank', 'expenses'])
  })
  it('gibt Datei, PDF und Tabelle aus', async () => {
    const app = start(); app.saveCompany({ ...company, taxNumber: '97/815/08154' }); await mk(app); buy(app)
    const x = await vatExport(app, '2026-Q1', 'xml'), s = Buffer.from(x.bytes).toString('latin1'); expect(x.name).toBe('UStVA_2026-Q1_Yıldız & Söhne GmbH.xml'); expect(s).toContain('<Steuernummer>1197081508154</Steuernummer>'); expect(s).toContain('<Kz66>19.00</Kz66>'); expect(s).toContain('<Kz81>1000</Kz81>'); expect(s).not.toContain('Kz10')
    fileVat(app, '2026-Q1'); expect(Buffer.from((await vatExport(app, '2026-Q1', 'xml')).bytes).toString('latin1')).toContain('<Kz10>1</Kz10>')
    expect(Buffer.from((await vatExport(app, '2026-Q1', 'pdf')).bytes.slice(0, 5)).toString()).toBe('%PDF-'); expect(new TextDecoder().decode((await vatExport(app, '2026-Q1', 'csv')).bytes)).toContain('Papier Müller')
    expect(await code(() => vatExport(app, '2025-Q4', 'xml'))).toBe('vat_year'); app.saveCompany({ ...company, taxNumber: '97/815/08155' }); expect(rep(app, '2026-Q1').hints).toMatchObject({ badTaxNo: true, noTaxNo: false }); expect(await code(() => vatExport(app, '2026-Q1', 'xml'))).toBe('vat_taxno')
  })
})
