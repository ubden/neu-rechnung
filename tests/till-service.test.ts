import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { AppError } from '../src/core/errors.ts'
import { localToday } from '../src/core/calc.ts'
import type { App } from '../src/service/app.ts'
import { listEntries, voidEntry } from '../src/service/entries.ts'
import { saleCancel, saleDay, saleLines, salePaid, saleReturn, sell } from '../src/service/sale.ts'
import { closing, inTurn, receipt, receipts, tillClear, tillClose, tillClosings, tillMove, tillRetire, tillRetry, tillRows, tillSetup, tillSettle, tillStart, tillState, tillUndo } from '../src/service/till.ts'
import { company, doc, line } from './helpers.ts'
import { fakeFiskaly, type FakeTse } from './fake-fiskaly.ts'
import { newApp, tempDir, tamper } from './service-helpers.ts'

let fake: FakeTse
beforeAll(async () => { fake = await fakeFiskaly() })
afterAll(() => fake.stop())
const code = async (p: Promise<unknown> | (() => unknown)) => { try { await (typeof p === 'function' ? p() : p); return 'ok' } catch (e) { return e instanceof AppError ? e.code : String(e) } }
const on = (app: App) => app.savePrefs({ modules: [...app.prefs().modules, 'till'] })
const till = async (dataDir?: string) => { const app = newApp({ tseUrl: fake.url, dataDir }); on(app); await tillSetup(app, fake.key, fake.secret); return app }
const cart = (gross: string, qty = '1') => [{ name: 'Kaffee', qty, gross, taxCase: 'S19' as const }]
const settle = (app: App) => inTurn(app, () => undefined)
const ok = (app: App) => expect(app.db.verify().problems).toEqual([])

describe('Kasse', () => {
  it('nimmt ohne TSE kein Bargeld an', async () => {
    const app = newApp({ tseUrl: fake.url })
    expect(await code(sell(app, { lines: cart('5'), pay: 'cash' }))).toBe('till_off'); on(app)
    expect(app.state().till).toBe('setup'); expect(await code(sell(app, { lines: cart('5'), pay: 'cash' }))).toBe('till_off')
    const id = app.saveDraft({ ...app.newDraft('small'), lines: [line({ qty: '1', unitPrice: '10' })], serviceDate: localToday(), eformat: 'pdf', payment: 'cash' })
    expect(await code(app.finalize(id))).toBe('till_only'); expect(await code(tillMove(app, { kind: 'bank_in', amount: '100' }))).toBe('till_off')
    expect(app.db.get('SELECT count(*) n FROM till_receipts')).toEqual({ n: 0 })
  })
  it('verkauft bar, storniert, nimmt zurück und schließt den Tag ab', async () => {
    const app = await till(); expect(app.state().till).toBe('ready')
    await tillMove(app, { kind: 'bank_in', amount: '100' })
    await tillStart(app); const s = await sell(app, { lines: cart('3.50', '2'), pay: 'cash', given: '10' })
    expect(s).toMatchObject({ gross: '7.00', paid: true, change: '3.00', outage: false })
    const mark = app.source(s.id).data.till!; expect(mark).toMatchObject({ nr: 2, test: true, given: '10.00', pays: [{ name: 'Bar', amount: '7.00' }] }); expect(mark.qr).toMatch(/^V0;NR-[0-9A-F]{8}-1;Kassenbeleg-V1;Beleg\^7\.00_/)
    expect(app.getDoc(s.id).payStatus).toBe('paid'); expect(app.getDoc(s.id).payments[0]).toMatchObject({ cash: 1, till: 2 })
    const card = await sell(app, { lines: cart('20'), pay: 'card' }), giro = await sell(app, { lines: cart('30'), pay: 'giro' })
    expect(tillState(app).cash).toBe('107.00'); expect(giro.qr).toBeTruthy(); expect(receipt(app, 4).tse.data).toBe('Beleg^30.00_0.00_0.00_0.00_-30.00^')
    // Kassenbelege lassen sich nicht an der Kasse vorbei ändern.
    expect(await code(() => app.createFollowUp(s.id, 'cancellation'))).toBe('till_only'); expect(await code(() => app.voidPayment(app.getDoc(s.id).payments[0].id))).toBe('till_only')
    const undo = await saleCancel(app, s.id); expect(app.getDoc(undo).kind).toBe('cancellation'); expect(app.getDoc(s.id).payStatus).toBe('cancelled'); expect(tillState(app).cash).toBe('100.00')
    expect(receipt(app, 5)).toMatchObject({ ref: 2, bon: { storno: true, gross: '-7.00', refs: [{ bon: 2 }] } })
    expect(await code(saleCancel(app, s.id))).not.toBe('ok')
    // Kartenkauf, bar erstattet
    const l = saleLines(app, card.id); expect(l).toMatchObject({ pay: 'card', till: true })
    const back = await saleReturn(app, card.id, [{ line: l.lines[0].id, qty: '1' }], { restock: true, refund: true, how: 'cash' })
    expect(back.kind).toBe('credit_note'); expect(tillState(app).cash).toBe('80.00'); expect(app.getDoc(card.id)).toMatchObject({ refund: '0.00' })
    // Offener Verkauf, zurückgegeben ohne Auszahlung
    const g = saleLines(app, giro.id); await saleReturn(app, giro.id, [{ line: g.lines[0].id, qty: '1' }], { restock: true, refund: true, how: 'cash' })
    expect(tillState(app).cash).toBe('80.00'); expect(app.getDoc(giro.id).open).toBe('0.00')
    await tillStart(app); await tillClear(app, null)
    const day = saleDay(app, localToday()); expect(day).toMatchObject({ cash: '-20.00', card: '20.00' })
    const rows = tillRows(app); expect(rows.map((r) => r.kind)).toEqual(['abort', 'return', 'return', 'cancel', 'sale', 'sale', 'sale', 'bank_in']); expect(rows.every((r) => r.signed)).toBe(true)
    const nr = await tillClose(app, { counted: '79.50', withdraw: '50' }), z = closing(app, nr)
    expect(z).toMatchObject({ nr: 1, first: 1, last: 10, cash: '29.50', difference: '-0.50', turnover: '0.00', auto: false, data: { counted: '79.50', sums: { aborted: 1, unsigned: 0, sales: 3, returns: 2, cancels: 1 } } })
    expect(await code(tillClose(app, {}))).toBe('till_nothing')
    // Der nächste Tag beginnt mit dem Bestand.
    await sell(app, { lines: cart('1'), pay: 'cash' }); expect(receipts(app, 11).map((r) => [r.nr, r.bon.kind, r.bon.gross])).toEqual([[11, 'opening', '29.50'], [12, 'sale', '1.00']]); expect(tillState(app)).toMatchObject({ cash: '30.50', count: 2 })
    ok(app)
  })
  it('bucht Geldbewegungen und hebt sie mit einem Gegenbeleg auf', async () => {
    const app = await till(); await tillMove(app, { kind: 'bank_in', amount: '200' })
    const nr = await tillMove(app, { kind: 'expense', amount: '23.80', text: 'Bäckerei Schmidt', rate: '19', files: [{ name: 'bon.pdf', bytes: new TextEncoder().encode('%PDF-1.4 x') }] })
    const [e] = listEntries(app); expect(e).toMatchObject({ supplier: 'Bäckerei Schmidt', gross: '23.80', tax: '3.80', status: 'paid', till: nr, hasFile: true })
    expect(await code(() => voidEntry(app, e.id))).toBe('till_only'); expect(tillState(app).cash).toBe('176.20')
    await tillUndo(app, nr); expect(listEntries(app)).toEqual([]); expect(tillState(app).cash).toBe('200.00'); expect(await code(tillUndo(app, nr))).toBe('till_undone')
    expect(await code(tillMove(app, { kind: 'bank_out', amount: '200.01' }))).toBe('till_short'); expect(await code(tillMove(app, { kind: 'private_out', amount: '5' }))).toBe('till_private')
    const inv = await app.finalize(app.saveDraft(doc({ lines: [line({ qty: '1', unitPrice: '100', taxCase: 'S19' })] }))), pay = await tillSettle(app, inv, '119')
    expect(app.getDoc(inv).payStatus).toBe('paid'); expect(receipt(app, pay).bon.refs).toEqual([{ invoice: app.getDoc(inv).number }]); expect(receipt(app, pay).tse.data).toBe('Beleg^0.00_0.00_0.00_0.00_119.00^119.00:Bar')
    await tillUndo(app, pay); expect(app.getDoc(inv).payStatus).not.toBe('paid'); ok(app)
  })
  it('verkauft bei einem Ausfall weiter und holt offene Vorgänge nach', async () => {
    const app = await till(); await tillStart(app); await settle(app); fake.mode = 'down'
    const s = await sell(app, { lines: cart('4'), pay: 'cash' }); expect(s.outage).toBe(true); expect(tillState(app).outage).toMatchObject({ reason: 'tse_offline' })
    // Während der Sperre fragt niemand die TSE, also wartet auch niemand.
    const n = fake.calls.length; await sell(app, { lines: cart('5'), pay: 'cash' }); expect(fake.calls.length).toBe(n)
    expect(receipts(app, 1).map((r) => [!!r.tse.error, r.tse.tx !== undefined])).toEqual([[true, true], [true, false]])
    fake.mode = 'ok'; expect((await tillRetry(app)).outage).toBeNull()
    const [a, b] = receipts(app, 1); expect(a.tse).toMatchObject({ error: 'tse_offline', data: 'Beleg^4.00_0.00_0.00_0.00_0.00^4.00:Bar' }); expect(a.tse.signature).toBeTruthy(); expect(b.tse.signature).toBeUndefined()
    // Die Antwort ging verloren: Der Beleg gilt als nicht signiert, die Signatur kommt nach.
    fake.mode = 'lost'; await sell(app, { lines: cart('6'), pay: 'cash' }); fake.mode = 'ok'; await tillRetry(app); expect(receipt(app, 3).tse.error).toBeTruthy()
    expect((await sell(app, { lines: cart('7'), pay: 'cash' })).outage).toBe(false); expect(app.db.all('SELECT to_at IS NOT NULL done FROM till_outages')).toEqual([{ done: 1 }, { done: 1 }]); ok(app)
  })
  it('bringt nach einem Absturz begonnene Vorgänge zu Ende, ohne doppelt zu verkaufen', async () => {
    const dir = tempDir(), app = await till(dir); await tillStart(app); await settle(app)
    // Der Rechner fällt aus, nachdem die TSE signiert hat.
    const run = app.db.run.bind(app.db); let dead = false; app.db.run = (sql: string, ...p: never[]) => { if ((dead ||= sql.startsWith('INSERT INTO till_receipts'))) throw new Error('Strom weg'); return run(sql, ...p) }
    await expect(sell(app, { lines: cart('8'), pay: 'cash' })).rejects.toThrow('Strom weg'); app.close()
    const again = newApp({ dataDir: dir, setup: false, tseUrl: fake.url }); await tillStart(again); await settle(again)
    expect(receipts(again, 1).map((r) => [r.bon.kind, r.bon.gross, r.docId !== null])).toEqual([['sale', '8.00', true]]); expect(again.listDocs().filter((d) => d.status === 'draft')).toEqual([])
    again.close(); const third = newApp({ dataDir: dir, setup: false, tseUrl: fake.url }); await sell(third, { lines: cart('1'), pay: 'cash' })
    expect(receipts(third, 1).map((r) => r.bon.kind)).toEqual(['sale', 'abort', 'sale']); ok(third)
  })
  it('hebt einen signierten Verkauf auf, wenn der Beleg misslingt', async () => {
    const app = await till(), run = app.db.run.bind(app.db); let once = true
    app.db.run = (sql: string, ...p: never[]) => { if (once && sql.startsWith('INSERT INTO artifacts')) { once = false; throw new Error('Platte voll') } return run(sql, ...p) }
    await expect(sell(app, { lines: cart('8'), pay: 'cash' })).rejects.toThrow('Platte voll'); await sell(app, { lines: cart('8'), pay: 'cash' })
    expect(receipts(app, 1).map((r) => [r.bon.kind, r.bon.gross, r.docId !== null])).toEqual([['sale', '8.00', false], ['undo', '-8.00', false], ['sale', '8.00', true]]); expect(tillState(app).cash).toBe('8.00'); ok(app)
  })
  it('schließt vor geänderten Stammdaten und am nächsten Tag von selbst ab', async () => {
    const app = await till(); await sell(app, { lines: cart('10'), pay: 'cash' })
    app.saveCompany({ ...company, phone: '030 1' }); expect(tillClosings(app)).toHaveLength(0)
    app.saveCompany({ ...company, street: 'Neue Straße 5' }); expect(tillClosings(app)[0]).toMatchObject({ auto: true, cash: '10.00' }); expect(closing(app, 1).data.company.street).toBe(company.street)
    await sell(app, { lines: cart('10'), pay: 'cash' }); expect(await code(() => app.savePrefs({ modules: [] }))).toBe('till_close_first'); expect(await code(tillRetire(app))).toBe('till_close_first')
    const now = Date.now; Date.now = () => now() + 27 * 3_600_000
    try { expect(tillState(app).stale).toBe(false); const D = Date; globalThis.Date = class extends D { constructor(...a: []) { super(...(a.length ? a : [now() + 27 * 3_600_000] as unknown as [])) } } as DateConstructor; try { expect(tillState(app).stale).toBe(true); await tillMove(app, { kind: 'bank_in', amount: '5' }) } finally { globalThis.Date = D } } finally { Date.now = now }
    expect(tillClosings(app).map((c) => [c.nr, c.auto, c.cash])).toEqual([[2, true, '20.00'], [1, true, '10.00']]); expect(tillState(app).cash).toBe('25.00'); ok(app)
  })
  it('lässt gespeicherte Vorgänge nicht ändern und erkennt Eingriffe', async () => {
    const app = await till(); await sell(app, { lines: cart('10'), pay: 'cash' }); await tillClose(app, {})
    for (const q of ["UPDATE till_receipts SET gross = '1'", 'DELETE FROM till_receipts', "UPDATE till_closings SET cash = '1'", 'DELETE FROM till_closings', 'UPDATE payments SET cash = 0', "INSERT INTO till_receipts SELECT 9, kind, storno, null, null, null, ended_at, gross, cash, data, tse FROM till_receipts"]) expect(() => app.db.run(q)).toThrow('LOCKED')
    tamper(app, 'DROP TRIGGER till_receipts_locked_u'); app.db.run("UPDATE till_receipts SET cash = '1.00'"); expect(app.db.verify().problems).toEqual(['till_receipt:1'])
  })
  it('verlangt nach einem Umzug nur den Schlüssel und lässt sich stilllegen', async () => {
    const app = await till(); await sell(app, { lines: cart('10'), pay: 'giro' }); app.setSetting('till_secrets', 'kaputt')
    expect(await code(tillSetup(app, fake.key, 'falsch'))).toBe('tse_auth'); expect((await tillSetup(app, fake.key, fake.secret)).ready).toBe(true); expect((await sell(app, { lines: cart('1'), pay: 'cash' })).outage).toBe(false)
    await tillClose(app, {}); await tillRetire(app); expect(app.state().till).toBe('setup'); expect(tillState(app)).toMatchObject({ ready: false, hasData: true, cash: '1.00' })
    const [open] = app.listDocs({ status: 'final' }).filter((d) => d.gross === '10.00'); salePaid(app, open.id); expect(await code(() => app.createFollowUp(open.id, 'credit_note'))).toBe('ok'); ok(app)
  })
})
