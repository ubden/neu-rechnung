import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { AppError } from '../src/core/errors.ts'
import type { App } from '../src/service/app.ts'
import { cardAnswer, cardCan, cardCheck, cardClose, cardConnect, cardConnectSumUp, cardDevice, cardFind, cardIdle, cardOff, cardOp, cardPending, cardSet, cardSlip, cardStart, cardStop, cardTest } from '../src/service/cards.ts'
import { saleDay, saleLines, sell } from '../src/service/sale.ts'
import type { CardInput, CardOp } from '../src/service/types.ts'
import { fakeSumUp } from './fake-sumup.ts'
import { fakeZvt, type FakeZvt } from './fake-zvt.ts'
import { doc, line } from './helpers.ts'
import { newApp, tempDir, tamper } from './service-helpers.ts'

let dev: FakeZvt
beforeAll(async () => { dev = await fakeZvt() })
afterAll(() => dev.stop())
afterEach(() => { dev.mode = 'ok'; dev.pace = 1 })
const code = async (p: Promise<unknown> | (() => unknown)) => { try { await (typeof p === 'function' ? p() : p); return 'ok' } catch (e) { return e instanceof AppError ? e.code : String(e) } }
const cart = (gross: string, qty = '1') => [{ name: 'Honig', qty, gross }]
const sale = (gross: string): CardInput => ({ kind: 'sale', sale: { lines: cart(gross), pay: 'card' } })
const ready = async (o: { dataDir?: string } = {}) => {
  const app = newApp({ dataDir: o.dataDir, devices: { zvt: [dev.port] } })
  await cardConnect(app, { host: '127.0.0.1', port: dev.port }); return app
}
const run = async (app: App, x: CardInput): Promise<CardOp> => { const o = await cardStart(app, x); await cardIdle(app); return cardOp(app, o.id) }

describe('Kartenzahlung', () => {
  it('findet und verbindet das Gerät ohne Tippen', async () => {
    const app = newApp({ devices: { zvt: [dev.port] } }); expect(app.state().card).toBeNull(); expect(await code(cardStart(app, sale('5')))).toBe('card_setup')
    expect(await cardFind(app)).toEqual([{ host: '127.0.0.1', port: dev.port, tid: '62349876' }])
    expect(await cardConnect(app, { host: '127.0.0.1', port: dev.port })).toEqual({ provider: 'zvt', name: '', host: '127.0.0.1', port: dev.port, tid: '62349876', slips: false })
    expect(app.state().card).toBe('zvt'); expect((await cardTest(app)).need).toBe('ok'); expect(await code(cardConnect(app, { host: '127.0.0.1', port: 1 }))).toBe('card_offline'); expect(await code(cardConnect(app, { host: 'a b', port: 1 }))).toBe('card_host')
    cardOff(app); expect(cardDevice(app)).toBeNull(); expect(app.db.verify().ok).toBe(true)
  })
  it('schreibt den Beleg erst nach der Bestätigung und nennt die Karte', async () => {
    const app = await ready(), r = await run(app, sale('23.50')); expect(r).toMatchObject({ state: 'done', amount: '23.50', card: 'girocard 1234', sale: { gross: '23.50', paid: true } })
    const d = app.getDoc(r.sale!.id); expect(d.payStatus).toBe('paid'); expect(d.data.card).toMatchObject({ brand: 'girocard', kind: 'giro', tid: '62349876', op: r.id }); expect(d.payments[0]).toMatchObject({ amount: '23.50', note: 'girocard 1234', cash: 0 }); expect(saleDay(app, d.date).card).toBe('23.50')
    expect(await code(cardStart(app, sale('0')))).toBe('sale_total'); expect(cardPending(app)).toBeNull()
    dev.mode = 'decline'; const no = await run(app, sale('4')); expect(no).toMatchObject({ state: 'failed', reason: 'declined', sale: null }); expect(app.listDocs()).toHaveLength(1)
    expect(app.db.get<{ task: string }>('SELECT task FROM card_ops WHERE id = ?', no.id)!.task).toBe('{}'); expect(() => app.db.run('DELETE FROM card_ops')).toThrow(/LOCKED/); expect(() => app.db.run("UPDATE card_ops SET state = 'paid' WHERE id = ?", no.id)).toThrow(/LOCKED/)
  })
  it('lässt sich abbrechen und nimmt nur einen Auftrag zur Zeit', async () => {
    const app = await ready(); dev.mode = 'hold'; const o = await cardStart(app, sale('5')); expect(await code(cardStart(app, sale('6')))).toBe('card_open'); expect(await code(() => cardOff(app))).toBe('card_open')
    await vi.waitFor(() => expect(cardOp(app, o.id)).toMatchObject({ state: 'run', step: 'card', stop: true }), { timeout: 20_000, interval: 10 }); cardStop(app, o.id); await cardIdle(app); expect(cardOp(app, o.id)).toMatchObject({ state: 'failed', reason: 'canceled' })
  })
  it('klärt einen Abriss selbst und bucht nie doppelt', async () => {
    const app = await ready(); await run(app, sale('1'))
    dev.mode = 'late'; expect(await run(app, sale('7'))).toMatchObject({ state: 'done', sale: { gross: '7.00' } })
    dev.mode = 'lost'; expect(await run(app, sale('8'))).toMatchObject({ state: 'failed', reason: 'not_paid' })
    dev.mode = 'mute'; expect(await run(app, sale('9'))).toMatchObject({ state: 'done', sale: { gross: '9.00' } })
    dev.mode = 'muteno'; expect(await run(app, sale('9'))).toMatchObject({ state: 'failed', reason: 'not_paid' }); expect(app.listDocs()).toHaveLength(3)
  })
  it('macht nach einem Absturz dort weiter, wo es aufhörte', async () => {
    const dir = tempDir(), app = await ready({ dataDir: dir }); await run(app, sale('1')); dev.mode = 'hold'
    const o = await cardStart(app, sale('12')); while (!app.db.get('SELECT 1 FROM card_ops WHERE id = ? AND sent = 1', o.id)) await new Promise((ok) => setTimeout(ok, 5))
    await new Promise((ok) => setTimeout(ok, 30)); app.close(); dev.mode = 'ok'; dev.booked.push({ kind: 'pay', amount: 1200, trace: 900, ok: true, at: new Date() })
    const next = newApp({ dataDir: dir, devices: { zvt: [dev.port] } }), p = cardPending(next)!; expect(p).toMatchObject({ id: o.id, state: 'ask', amount: '12.00' }); expect(await code(cardStart(next, sale('1')))).toBe('card_open')
    expect((await cardCheck(next, p.id)).state).toBe('check'); await cardIdle(next); expect(cardOp(next, p.id)).toMatchObject({ state: 'done', sale: { gross: '12.00' } }); expect(cardPending(next)).toBeNull()
    // Bezahlt und geschrieben, aber der Vermerk fehlt noch: Der zweite Versuch findet den Beleg.
    const n = next.listDocs().length, doc = cardOp(next, p.id).docId!; tamper(next, 'DROP TRIGGER card_ops_locked_u'); next.db.run("UPDATE card_ops SET state = 'paid', doc_id = NULL, task = '{\"docId\":1}' WHERE id = ?", p.id)
    expect(cardPending(next)!.state).toBe('stuck'); cardAnswer(next, p.id, true); await cardIdle(next); expect(cardOp(next, p.id)).toMatchObject({ state: 'done', docId: doc }); expect(next.listDocs()).toHaveLength(n)
  })
  it('fragt den Verkäufer nur, wenn das Gerät es nicht weiß', async () => {
    const app = await ready(), mine = await fakeZvt(); await cardConnect(app, { host: '127.0.0.1', port: mine.port }); mine.mode = 'hold'
    const o = await cardStart(app, sale('30')); await new Promise((ok) => setTimeout(ok, 40)); await mine.stop(); await cardIdle(app); expect(cardOp(app, o.id).state).toBe('ask')
    cardAnswer(app, o.id, true); await cardIdle(app); expect(cardOp(app, o.id)).toMatchObject({ state: 'done', sale: { gross: '30.00' }, card: '' }); expect(app.getDoc(cardOp(app, o.id).docId!).payments[0].note).toBe('Karte')
  })
  it('bezahlt offene Rechnungen und gibt Geld zurück', async () => {
    const app = await ready(), id = await app.finalize(app.saveDraft(doc({ lines: [line({ qty: '1', unitPrice: '100', taxCase: 'S19' })] })))
    expect(await code(cardStart(app, { kind: 'settle', docId: id, amount: '119.01' }))).toBe('card_over'); expect(await run(app, { kind: 'settle', docId: id, amount: '119' })).toMatchObject({ state: 'done', docId: id }); expect(app.getDoc(id).payStatus).toBe('paid')
    const s = (await run(app, { kind: 'sale', sale: { lines: cart('3', '4'), pay: 'card' } })).sale!, l = saleLines(app, s.id).lines[0].id; expect(cardCan(app, s.id)).toBe(true)
    const back = await run(app, { kind: 'return', docId: s.id, items: [{ line: l, qty: '1' }], restock: false }); expect(back).toMatchObject({ state: 'done', amount: '-3.00', sale: { kind: 'credit_note' } }); expect(dev.booked.at(-1)).toMatchObject({ kind: 'refund', amount: 300 }); expect(app.getDoc(s.id).refund).toBe('0.00')
  })
  it('druckt den Kartenbeleg mit, wenn das Gerät keinen Drucker hat', async () => {
    const app = await ready(); cardSet(app, { slips: true }); app.savePrefs({ receiptPaper: 80 })
    const r = await run(app, sale('5')); expect(r).toMatchObject({ slip: true, sign: false }); expect(app.source(r.docId!).data.card!.slip!.map((x) => x.text)).toContain('Zahlung erfolgt')
    expect(Buffer.from((await cardSlip(app, r.id, false)).bytes).subarray(0, 5).toString()).toBe('%PDF-'); expect(await code(cardSlip(app, r.id, true))).toBe('not_found')
  })
})

describe('Kartenzahlung am Tresen', () => {
  it('erstattet einen Teil, bezahlt eine Rechnung und schreibt die Karte auf den Beleg', async () => {
    const app = await ready(), s = (await run(app, { kind: 'sale', sale: { lines: cart('3', '4'), pay: 'card' } })).sale!, l = saleLines(app, s.id).lines[0].id; expect(app.source(s.id).data).toMatchObject({ payment: 'card', card: { brand: 'girocard' } }); expect(app.source(s.id).data.till).toBeUndefined()
    await run(app, { kind: 'return', docId: s.id, items: [{ line: l, qty: '2' }], restock: false }); expect(dev.booked.at(-1)!.kind).toBe('refund'); expect(app.getDoc(s.id).refund).toBe('0.00')
    const id = await app.finalize(app.saveDraft(doc({ lines: [line({ qty: '1', unitPrice: '100', taxCase: 'S19' })] }))), p = await run(app, { kind: 'settle', docId: id, amount: '119' }); expect(p).toMatchObject({ state: 'done', docId: id }); expect(app.getDoc(id).payStatus).toBe('paid')
    expect(await cardClose(app)).toBe(true); expect(dev.calls.at(-1)).toBe('0650'); expect(app.db.verify()).toMatchObject({ ok: true, problems: [] })
  })
  it('hält eine bezahlte Karte fest, wenn der Beleg nicht gelingt, und bucht später', async () => {
    const app = await ready()
    const real = app.finalize.bind(app); app.finalize = async () => { throw new AppError('disk_full') }
    const o = await run(app, sale('6')); expect(o).toMatchObject({ state: 'stuck', reason: 'disk_full' }); expect(cardPending(app)!.id).toBe(o.id)
    app.finalize = real; cardAnswer(app, o.id, true); await cardIdle(app); expect(cardOp(app, o.id)).toMatchObject({ state: 'done', sale: { gross: '6.00' } })
    app.finalize = async () => { throw new AppError('disk_full') }; const p = await run(app, sale('7')); app.finalize = real; expect(cardAnswer(app, p.id, false)).toMatchObject({ state: 'failed', reason: 'given_back' }); expect((await sell(app, { lines: cart('2'), pay: 'giro' })).paid).toBe(false)
  })
  it('bringt ein Storno zu Ende, das die frühere Kasse am Gerät schon erstattet hatte', async () => {
    const app = await ready(), s = (await run(app, sale('23.50'))).sale!, l = saleLines(app, s.id).lines[0].id, real = app.finalize.bind(app)
    app.finalize = async () => { throw new AppError('disk_full') }; const o = await run(app, { kind: 'return', docId: s.id, items: [{ line: l, qty: '1' }], restock: false }); app.finalize = real; expect(o.state).toBe('stuck')
    // So stand ein Storno in der Datenbank von Version 0.8: ohne Positionen, denn es galt immer dem ganzen Verkauf.
    tamper(app, 'DROP TRIGGER card_ops_locked_u'); app.db.run("UPDATE card_ops SET kind = 'cancel', task = ? WHERE id = ?", JSON.stringify({ docId: s.id }), o.id); expect(cardPending(app)).toMatchObject({ id: o.id, kind: 'return', amount: '-23.50' })
    cardAnswer(app, o.id, true); await cardIdle(app); expect(cardOp(app, o.id)).toMatchObject({ state: 'done', sale: { gross: '23.50' } }); expect(app.getDoc(s.id).refund).toBe('0.00'); expect(saleLines(app, s.id).lines[0].qty).toBe('0')
  })
})

describe('Kartenzahlung mit SumUp', () => {
  it('verbindet, bezahlt, erstattet und klärt verlorene Antworten', async () => {
    const s = await fakeSumUp(), app = newApp({ devices: { sumup: s.url } })
    try {
      expect(await code(cardConnectSumUp(app, 'falsch', s.code))).toBe('card_key'); expect(await cardConnectSumUp(app, s.key, s.code)).toMatchObject({ provider: 'sumup', name: 'SumUp Solo' }); expect(JSON.stringify(app.db.all('SELECT * FROM settings'))).not.toContain(s.key); expect(JSON.stringify(app.db.all('SELECT * FROM audit'))).not.toContain(s.key)
      const a = await run(app, sale('12.30')); expect(a).toMatchObject({ state: 'done', card: 'Mastercard 4242' }); const l = saleLines(app, a.docId!).lines[0].id; expect(cardCan(app, a.docId!)).toBe(true)
      expect(await run(app, { kind: 'return', docId: a.docId!, items: [{ line: l, qty: '1' }], restock: false })).toMatchObject({ state: 'done', amount: '-12.30' }); expect(s.txs[0].refunded_amount).toBeCloseTo(12.3)
      s.mode = 'drop'; expect(await run(app, sale('6'))).toMatchObject({ state: 'done' }); s.mode = 'dropno'; expect(await run(app, sale('6'))).toMatchObject({ state: 'failed', reason: 'not_paid' }); s.mode = 'offline'; expect(await run(app, sale('6'))).toMatchObject({ state: 'failed', reason: 'card_offline' })
      const manual = await sell(app, { lines: cart('4'), pay: 'card' }); expect(cardCan(app, manual.id)).toBe(false)
    } finally { await s.stop() }
  })
})
