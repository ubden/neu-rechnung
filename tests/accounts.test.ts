import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { readBankFile } from '../src/bank/read.ts'
import { bankOf } from '../src/core/accounts.ts'
import { addDays, localToday } from '../src/core/calc.ts'
import { AppError } from '../src/core/errors.ts'
import type { App } from '../src/service/app.ts'
import { accountBack, accountDrop, accountMain, accountSave, accounts, docAccount } from '../src/service/accounts.ts'
import { acceptBank, assignBank, bankState, importBank, releaseBank } from '../src/service/bank.ts'
import { cashCount, cashMove, cashPay, cashSheet, cashStart, cashState, cashUndo } from '../src/service/cashbook.ts'
import { previewDunning } from '../src/service/dunning.ts'
import { getEntry, saveEntry, voidEntry } from '../src/service/entries.ts'
import { archiveExport, datevExport } from '../src/service/exports.ts'
import { saleQr } from '../src/service/sale.ts'
import { tillSetup } from '../src/service/till.ts'
import { camt, csvs, CUST, LANDLORD, mt940, OWN, SHOP, type T } from './bank-samples.ts'
import { fakeFiskaly, type FakeTse } from './fake-fiskaly.ts'
import { company, doc, line, partner } from './helpers.ts'
import { newApp, older, tempDir, unzip, tamper } from './service-helpers.ts'

const today = localToday(), day = (n: number) => addDays(today, n), enc = (s: string) => new TextEncoder().encode(s), dec = (b: Uint8Array) => new TextDecoder().decode(b)
const code = async (f: () => unknown): Promise<string> => { try { await f(); return 'ok' } catch (e) { return e instanceof AppError ? e.code : (e as Error).message } }
const text = async (b: Uint8Array) => { const d = await getDocument({ data: new Uint8Array(b), verbosity: 0 }).promise, out: string[] = []; for (let i = 1; i <= d.numPages; i++) out.push(...(await (await d.getPage(i)).getTextContent()).items.map((x) => ('str' in x ? x.str : ''))); return out.join(' ').replace(/\s+/g, ' ') }
const mk = async (app: App, o = {}) => app.finalize(app.saveDraft(doc({ eformat: 'pdf', partner: { ...partner, isPrivate: true }, lines: [line({ qty: '1', unitPrice: '100' })], ...o })))
const load = async (app: App, l: T[], o: Parameters<typeof camt>[1] = {}, into?: string) => (await importBank(app, [{ name: 'k.xml', bytes: camt(l, o) }], into))[0]
/** Die Musterfirma hat das Konto OWN, das zweite ist ein anderes. */
const MAIN = OWN, TWO = SHOP, group = (s: string) => s.match(/.{1,4}/g)!.join(' ')
const pdf = async (app: App, id: number) => text(app.artifact(app.getDoc(id).artifacts.find((a) => a.role === 'pdf')!.id).bytes)
/** Zweites Konto, das nicht Standard ist */
const second = (app: App) => accountSave(app, { iban: TWO, bic: 'COBADEFFXXX', bankName: 'Commerzbank', name: 'Rücklagen' })
const ok = (app: App) => expect(app.db.verify().problems).toEqual([])

describe('Konten', () => {
  it('macht die IBAN aus der Einrichtung zum Standardkonto', () => {
    const app = newApp(); expect(app.state().accounts).toEqual([expect.objectContaining({ id: 'k1', kind: 'bank', iban: MAIN })])
    app.saveCompany({ ...app.company(), iban: SHOP, bankName: 'Commerzbank' }); expect(accounts(app)).toEqual([expect.objectContaining({ id: 'k1', iban: SHOP, bankName: 'Commerzbank' })])
    // Ändert jemand nur die Anschrift, bleibt das Konto, wie es ist.
    accountSave(app, { id: 'k1', iban: OWN, name: 'Giro' }); app.saveCompany({ ...app.company(), city: 'Bonn' }); expect(accounts(app)[0]).toMatchObject({ iban: OWN, name: 'Giro' }); expect(app.company()).toMatchObject({ iban: OWN, city: 'Bonn' })
  })
  it('übernimmt vorhandene Daten einer älteren Fassung', async () => {
    const dir = tempDir(), app = newApp({ dataDir: dir }), id = await mk(app), g = app.getDoc(id).open
    await load(app, [{ date: today, amount: '50.00', name: 'X', text: 'y' }], { account: TWO }); app.addPayment({ docId: id, date: today, amount: '10', type: 'payment' }); older(app, 9)
    const next = newApp({ dataDir: dir, setup: false }); expect(accounts(next).map((a) => [a.id, a.iban])).toEqual([['k1', MAIN], ['k2', TWO]])
    expect(next.getDoc(id)).toMatchObject({ gross: g, payments: [{ amount: '10.00', account: null, cashNo: null }] }); expect(bankState(next).accounts.map((a) => [a.iban, a.main, a.count])).toEqual([[MAIN, true, 0], [TWO, false, 1]]); ok(next)
  })
  it('prüft Eingaben und verhindert doppelte Konten', async () => {
    const app = newApp(), id = second(app)
    expect(await code(() => accountSave(app, { iban: 'DE00123' }))).toBe('account_iban'); expect(await code(() => accountSave(app, { iban: LANDLORD, bic: 'x' }))).toBe('account_bic'); expect(await code(() => accountSave(app, { iban: TWO }))).toBe('account_twice')
    const pp = accountSave(app, { kind: 'wallet', name: 'PayPal' }); expect(await code(() => accountSave(app, { kind: 'wallet', name: 'paypal' }))).toBe('account_twice'); expect(await code(() => accountSave(app, { kind: 'wallet' }))).toBe('required')
    expect(await code(() => accountMain(app, pp))).toBe('not_found'); expect(await code(() => accountDrop(app, 'k1'))).toBe('account_main'); expect(accountDrop(app, pp)).toBe('gone'); expect(accounts(app).map((a) => a.id)).toEqual(['k1', id])
  })
  it('blendet benutzte Konten nur aus und ändert keine IBAN mit Umsätzen', async () => {
    const app = newApp(), id = second(app); await load(app, [{ date: today, amount: '5.00', name: 'X', text: 'y' }], { account: TWO })
    expect(await code(() => accountSave(app, { id, iban: LANDLORD }))).toBe('account_used'); expect(accountDrop(app, id)).toBe('off'); expect(accounts(app).at(-1)).toMatchObject({ id, off: true }); accountBack(app, id); expect(accounts(app).at(-1)!.off).toBeFalsy()
  })
  it('schlägt den Namen der Bank vor', () => expect([bankOf(OWN), bankOf('DE89370400440532013000'), bankOf('DE12345178901234567890')]).toEqual(['DKB', 'Commerzbank', '']))
})

describe('Konto auf der Rechnung', () => {
  it('druckt das gewählte Konto in PDF, E-Rechnung und QR-Code', async () => {
    const app = newApp(), k2 = second(app), a = await mk(app), b = await mk(app, { accountId: k2 }), x = await mk(app, { accountId: k2, eformat: 'xrechnung', partner })
    expect(await pdf(app, a)).toContain(group(MAIN)); expect(await pdf(app, a)).not.toContain(group(TWO))
    const p = await pdf(app, b); expect(p).toContain(group(TWO)); expect(p).toContain('COBADEFFXXX'); expect(p).not.toContain(group(MAIN))
    const xml = dec(app.artifact(app.getDoc(x).artifacts.find((f) => f.name.endsWith('.xml'))!.id).bytes); expect(xml).toContain(TWO); expect(xml).not.toContain(MAIN)
    expect(saleQr(app, b)!.path).not.toBe(saleQr(app, a)!.path); expect([docAccount(app, a)?.id, docAccount(app, b)?.id]).toEqual(['k1', k2])
  })
  it('ändert mit dem Standardkonto neue Rechnungen und lässt geschriebene, wie sie sind', async () => {
    const app = newApp(), a = await mk(app), draft = app.saveDraft(doc({ eformat: 'pdf', lines: [line({ qty: '1', unitPrice: '100' })], partner: { ...partner, isPrivate: true } })), k2 = second(app); accountMain(app, k2)
    expect(app.state().accounts[0].id).toBe(k2); expect(app.company()).toMatchObject({ iban: TWO, bic: 'COBADEFFXXX', bankName: 'Commerzbank' })
    const b = await app.finalize(draft); expect(await pdf(app, b)).toContain(group(TWO)); expect(await pdf(app, a)).toContain(group(MAIN)); expect(docAccount(app, a)?.id).toBe('k1'); ok(app)
    // Der Name nur fürs Programm bleibt im Programm.
    expect(await pdf(app, b)).not.toContain('Rücklagen')
  })
  it('nennt in der Mahnung das Konto der Rechnung und fällt zurück, wenn es das nicht mehr gibt', async () => {
    const app = newApp(), k2 = second(app), id = await mk(app, { accountId: k2, date: day(-40), serviceDate: day(-40), dueDate: day(-26) }), dun = () => previewDunning(app, { docIds: [id], level: 1, date: today, newDue: day(10), withInterest: false, fee: '0' })
    expect(await text(await dun())).toContain(group(TWO)); accountDrop(app, k2); const t = await text(await dun()); expect(t).toContain(group(MAIN)); expect(t).not.toContain(group(TWO))
  })
  it('zeigt die Vorschau eines Entwurfs mit seinem Konto', async () => { const app = newApp(), k2 = second(app); expect(await text(await app.preview(doc({ accountId: k2 })))).toContain(group(TWO)) })
})

describe('Zahlungen und Kontoauszüge', () => {
  it('merkt sich, wo das Geld einging', async () => {
    const app = newApp(), k2 = second(app), pp = accountSave(app, { kind: 'wallet', name: 'PayPal' }), a = await mk(app), b = await mk(app, { accountId: k2 })
    app.addPayment({ docId: a, date: today, amount: '19', type: 'payment', account: pp }); app.addPayment({ docId: a, date: today, amount: '100', type: 'payment' }); app.addPayment({ docId: b, date: today, amount: '119', type: 'payment' })
    expect(app.getDoc(a).payments.map((p) => p.account)).toEqual(expect.arrayContaining([expect.stringContaining('PayPal')])); expect(app.getDoc(b).payments[0].account).toContain('Rücklagen'); expect(await code(() => app.addPayment({ docId: b, date: today, amount: '1', type: 'payment', account: 'k9' }))).toBe('not_found')
    const zip = unzip(archiveExport(app, day(-1), day(1)).zip), csv = dec(zip[Object.keys(zip).find((n) => n.endsWith('zahlungen.csv'))!]); expect(csv).toContain('"Konto"'); expect(csv).toContain('PayPal'); expect(csv).toContain('Rücklagen'); ok(app)
  })
  it('legt ein unbekanntes Konto aus dem Auszug von selbst an', async () => {
    const app = newApp(), r = await load(app, [{ date: today, amount: '5.00', name: 'X', text: 'y' }], { account: TWO, bic: 'COBADEFFXXX', bal: [today, '1505.00'] }); expect(r).toMatchObject({ added: 1, created: true }); expect(r.into).toHaveLength(1)
    expect(accounts(app)).toMatchObject([{ id: 'k1' }, { iban: TWO, bic: 'COBADEFFXXX' }]); expect(bankState(app).accounts[1]).toMatchObject({ balance: { date: today, amount: '1505.00' }, open: 1, count: 1 })
  })
  it('fragt nur nach, wenn eine Datei ohne IBAN mehrere Konten möglich lässt', async () => {
    const l: T[] = [{ date: day(-3), amount: '5.00', name: 'Kunde Eins', iban: CUST, text: 'Rechnung eins' }, { date: day(-2), amount: '-7.00', name: 'Papier Müller', iban: SHOP, text: 'Papier' }], one = newApp(), file = [{ name: 'n26.csv', bytes: enc(csvs.n26(l)) }]
    expect((await importBank(one, file))[0]).toMatchObject({ added: 2 }); expect(bankState(one).rows.every((r) => r.account === MAIN)).toBe(true)
    const app = newApp(), k2 = second(app); expect((await importBank(app, file))[0]).toMatchObject({ added: 0, error: 'bank_which' }); expect((await importBank(app, file, k2))[0]).toMatchObject({ added: 2 }); expect(bankState(app).rows.every((r) => r.account === TWO)).toBe(true)
    // Beim nächsten Mal erkennt es das Konto an den Umsätzen, die schon da sind.
    expect((await importBank(app, [{ name: 'n26.csv', bytes: enc(csvs.n26([...l, { date: today, amount: '9.00', name: 'Neu', text: 'neu' }])) }]))[0]).toMatchObject({ added: 1, known: 2 }); expect(bankState(app).rows.every((r) => r.account === TWO)).toBe(true)
  })
  it('liest Salden nur, wo sie stimmen', async () => {
    expect((await readBankFile(mt940([{ date: '2026-12-03', amount: '1.00' }]))).balances).toEqual([{ account: OWN, date: '2026-12-31', amount: '1000.00' }])
    expect((await readBankFile(camt([{ date: '2026-12-03', amount: '1.00' }], { bal: ['2026-12-31', '-12.30'], version: '08' }))).balances).toEqual([{ account: OWN, date: '2026-12-31', amount: '-12.30' }])
    const csv = (s: string[]) => enc(['Buchungstag;Verwendungszweck;Betrag;Saldo', ...s].join('\n')); expect((await readBankFile(csv(['03.12.2026;B;-5,00;95,00', '02.12.2026;A;100,00;100,00']))).balances).toMatchObject([{ date: '2026-12-03', amount: '95.00' }]); expect((await readBankFile(csv(['03.12.2026;B;-5,00;70,00', '02.12.2026;A;100,00;100,00']))).balances).toEqual([])
  })
  it('erkennt Umbuchungen zwischen eigenen Konten', async () => {
    const app = newApp(); second(app); await load(app, [{ date: today, amount: '-500.00', name: company.name, iban: TWO, text: 'Rücklage' }], { account: MAIN }); expect(bankState(app).rows[0].suggestion).toMatchObject({ create: { category: 'transfer' } })
  })
  it('sucht privat Bezahltes nicht im Kontoauszug', async () => {
    const app = newApp(), x = (paidWith?: string) => saveEntry(app, { supplier: 'Papier Müller', number: 'P-1', date: day(-3), category: 'office', gross: '23.80', taxes: [{ rate: '19', tax: '3.80' }], paidDate: day(-3), paidWith }), id = x('private'); expect(getEntry(app, id).way).toEqual({ id: 'private', label: '' })
    await load(app, [{ date: day(-2), amount: '-23.80', name: 'Papier Müller', text: 'P-1' }], { account: MAIN }); expect(bankState(app).rows[0].suggestion?.items ?? []).toEqual([]); const b = x(); expect(bankState(app).rows[0].suggestion!.items[0]).toMatchObject({ entryId: b })
  })
})

describe('Kassenbuch', () => {
  const on = (o = {}) => { const app = newApp(o); app.savePrefs({ modules: [...app.prefs().modules, 'cashbook'] }); return app }
  // Die Beispieltage liegen am Monatsanfang in zwei Monaten.
  const rows = (app: App) => [...cashState(app).months].reverse().flatMap((m) => cashState(app, m).rows), amounts = (app: App) => rows(app).map((r) => [r.kind, r.amount, r.balance])
  it('bleibt aus, bis es jemand einschaltet', async () => {
    const app = newApp(), id = await mk(app); expect(app.state().cashbook).toBe(false); expect(await code(() => cashPay(app, { docId: id, amount: '119', date: today, receipt: '1' }))).toBe('cash_off'); expect(app.getDoc(id).payments).toEqual([])
  })
  it('trägt eine bar bezahlte Rechnung mit Quittung ein und hebt sie wieder auf', async () => {
    const app = on(), id = await mk(app); cashStart(app, '50', today); expect(await code(() => cashPay(app, { docId: id, amount: '119', date: today, receipt: ' ' }))).toBe('required')
    const nr = cashPay(app, { docId: id, amount: '119', date: today, receipt: 'Q-0009' }); expect(app.getDoc(id)).toMatchObject({ open: '0.00', payments: [{ amount: '119.00', cashNo: nr }] }); expect(amounts(app)).toEqual([['opening', '50.00', '50.00'], ['settle', '119.00', '169.00']]); expect(cashState(app)).toMatchObject({ receipt: 'Q-0010', balance: '169.00', on: true })
    app.voidPayment(app.getDoc(id).payments[0].id); expect(app.getDoc(id).open).toBe('119.00'); expect(cashState(app)).toMatchObject({ balance: '50.00' }); expect(rows(app).at(-1)).toMatchObject({ storno: true, amount: '-119.00' }); expect(await code(() => cashUndo(app, nr))).toBe('cash_undone'); ok(app)
  })
  it('zahlt Erstattungen aus und lässt die Kasse nie ins Minus laufen', async () => {
    const app = on(), id = await mk(app); cashStart(app, '20', day(-5)); app.addPayment({ docId: id, date: today, amount: '150', type: 'payment' })
    expect(await code(() => cashPay(app, { docId: id, amount: '-31', date: today, receipt: '1' }))).toBe('cash_short'); cashMove(app, { kind: 'bank_in', date: day(-1), amount: '100' }); cashPay(app, { docId: id, amount: '-31', date: today, receipt: '1' }); expect(cashState(app).balance).toBe('89.00'); expect(app.getDoc(id).open).toBe('0.00')
    // Auch ein nachgetragener Tag darf die Kasse später nicht leeren.
    expect(await code(() => cashMove(app, { kind: 'bank_out', date: day(-1), amount: '100' }))).toBe('cash_short'); expect(await code(() => cashMove(app, { kind: 'bank_out', date: day(1), amount: '1' }))).toBe('cash_future'); expect(await code(() => cashMove(app, { kind: 'bank_in', date: day(-6), amount: '1' }))).toBe('cash_before'); expect(await code(() => cashMove(app, { kind: 'bank_in', date: today, amount: '0' }))).toBe('amount_zero'); ok(app)
  })
  it('ist unveränderbar und merkt jeden Eingriff an der Datei', async () => {
    const app = on(); cashStart(app, '20', today); cashMove(app, { kind: 'income', date: today, amount: '5', text: 'Pfand' })
    for (const q of ["UPDATE cash_book SET amount = '9.00'", 'DELETE FROM cash_book', "INSERT INTO cash_book (id, date, kind, amount, text, receipt, created_at) VALUES (9, '2026-01-01', 'income', '1.00', '', '', '')"]) expect(() => app.db.raw.exec(q)).toThrow(/LOCKED/)
    tamper(app, "DROP TRIGGER cash_book_locked_u; UPDATE cash_book SET amount = '6.00' WHERE id = 2"); expect(app.db.verify()).toMatchObject({ ok: false, problems: expect.arrayContaining([expect.stringContaining('cash:2')]) })
  })
  it('verbindet Ausgaben mit dem Kassenbuch', async () => {
    const app = on(); cashStart(app, '100', today); const id = saveEntry(app, { supplier: 'Papier Müller', date: today, category: 'office', gross: '23.80', taxes: [{ rate: '19', tax: '3.80' }], paidDate: today, paidWith: 'cash' })
    expect(cashState(app).balance).toBe('76.20'); expect(getEntry(app, id)).toMatchObject({ status: 'paid', way: { id: 'cash' }, cashNo: 2 }); saveEntry(app, { ...getEntry(app, id), files: [], paidDate: today, paidWith: 'k1' }); expect(cashState(app).balance).toBe('100.00'); expect(getEntry(app, id).way?.id).toBe('k1')
    const e = cashMove(app, { kind: 'expense', date: today, amount: '11.90', text: 'Tankstelle', rate: '19' }), row = rows(app).find((r) => r.id === e)!; expect(getEntry(app, row.entryId!)).toMatchObject({ gross: '11.90', taxes: [{ rate: '19', tax: '1.90' }] }); voidEntry(app, row.entryId!); expect(cashState(app).balance).toBe('100.00')
    const f = cashMove(app, { kind: 'expense', date: today, amount: '2', text: 'Post' }); cashUndo(app, f); expect(cashState(app).balance).toBe('100.00'); expect(await code(() => getEntry(app, rows(app).find((r) => r.id === f)!.entryId!))).not.toBe(''); ok(app)
  })
  it('zählt nach und weist Differenzen offen aus', () => { const app = on(); cashStart(app, '100', today); expect(cashCount(app, '98.50')).toEqual({ diff: '-1.50' }); expect(cashCount(app, '98.50')).toEqual({ diff: '0.00' }); expect(cashState(app)).toMatchObject({ balance: '98.50', counted: today }) })
  it('erlaubt Privatentnahmen nur, wo es sie gibt', async () => {
    const app = on(); cashStart(app, '100', today); expect(await code(() => cashMove(app, { kind: 'private_out', date: today, amount: '10' }))).toBe('till_private'); app.saveCompany({ ...app.company(), name: 'Malerei Yıldız', legalForm: '' }); cashMove(app, { kind: 'private_out', date: today, amount: '10' }); expect(cashState(app)).toMatchObject({ balance: '90.00', personal: true })
  })
  it('verbindet Bareinzahlungen im Kontoauszug mit dem Kassenbuch', async () => {
    const app = on(); cashStart(app, '500', day(-9)); cashMove(app, { kind: 'bank_out', date: day(-4), amount: '300' })
    await load(app, [{ date: day(-3), amount: '300.00', name: 'SB-Einzahlung', text: 'Bareinzahlung Filiale' }, { date: day(-1), amount: '-50.00', name: 'Geldautomat', text: 'Bargeldauszahlung GA NR00012' }], { account: MAIN }); expect(bankState(app).rows.map((r) => r.suggestion?.why)).toEqual(['cash', 'cash']); acceptBank(app, bankState(app).rows.map((r) => r.id))
    // Die Einzahlung stand schon im Buch, die Abhebung kommt dazu.
    expect(amounts(app).map((r) => r.slice(0, 2))).toEqual([['opening', '500.00'], ['bank_out', '-300.00'], ['bank_in', '50.00']]); const out = bankState(app).rows.find((r) => r.amount.startsWith('-'))!, line = rows(app).at(-1)!; expect(await code(() => cashUndo(app, line.id))).toBe('cash_linked')
    releaseBank(app, out.id); expect(cashState(app).balance).toBe('200.00'); assignBank(app, out.id, [], { category: 'transfer' } as never); expect(cashState(app).balance).toBe('250.00'); ok(app)
  })
  it('steht als Monatsblatt, im Archiv und im DATEV-Stapel', async () => {
    const app = on(), id = await mk(app); app.savePrefs({ datev: { ...app.prefs().datev, consultant: '1001', client: '1' } }); cashStart(app, '50', today); cashPay(app, { docId: id, amount: '119', date: today, receipt: '7' }); cashMove(app, { kind: 'bank_out', date: today, amount: '100' })
    const sheet = await cashSheet(app, today.slice(0, 7)); expect(sheet.name).toBe(`Kassenbuch_${today.slice(0, 7)}.pdf`); const t = await text(sheet.bytes); expect(t).toContain('119,00'); expect(t).toContain('69,00')
    const arch = unzip(archiveExport(app, today, today).zip), csv = dec(arch[Object.keys(arch).find((n) => n.endsWith('kassenbuch.csv'))!]); expect(csv).toContain('Zur Bank gebracht')
    const d = datevExport(app, `${today.slice(0, 7)}-01`, today, false), z = unzip(d.zip), k = Buffer.from(z[Object.keys(z).find((n) => n.includes('Kasse_'))!]).toString('latin1'); expect(d.cash).toBe(2); expect(k).toContain('119,00;"S"'); expect(k).toContain('100,00;"H"')
  })
})

describe('Kassenbuch und Kasse mit TSE', () => {
  let fake: FakeTse
  beforeAll(async () => { fake = await fakeFiskaly() }); afterAll(() => fake.stop())
  it('führt Bargeld nie doppelt', async () => {
    const app = newApp({ tseUrl: fake.url }), id = await mk(app); app.savePrefs({ modules: [...app.prefs().modules, 'cashbook', 'till'] }); cashStart(app, '10', today); expect(app.state().cashbook).toBe(true)
    await tillSetup(app, fake.key, fake.secret); expect(app.state().cashbook).toBe(false); expect(await code(() => cashPay(app, { docId: id, amount: '1', date: today, receipt: '1' }))).toBe('cash_till'); expect(cashState(app)).toMatchObject({ on: false, started: true, balance: '10.00' })
  })
})
