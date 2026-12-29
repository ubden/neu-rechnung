import { describe, expect, it } from 'vitest'
import { localToday } from '../src/core/calc.ts'
import { AppError } from '../src/core/errors.ts'
import { MODULES } from '../src/core/modules.ts'
import { closingSums, localIso, type Bon, type BonKind, type GvType } from '../src/core/till.ts'
import { cashMove, cashStart, cashState } from '../src/service/cashbook.ts'
import { NEEDS } from '../src/service/rights.ts'
import { runRecurring, saveRecurring } from '../src/service/recurring.ts'
import { saleCancel, saleDoc, saleLines, saleReturn, sell, sellDoc } from '../src/service/sale.ts'
import { closing, closings, receipts, tillFinish } from '../src/service/till.ts'
import { closingPdf, tillOld } from '../src/service/tillexport.ts'
import { company, doc, line } from './helpers.ts'
import { DAY, oldReceipt, oldTill } from './old-till.ts'
import { newApp, tamper, tempDir } from './service-helpers.ts'

const code = async (p: Promise<unknown> | (() => unknown)) => { try { await (typeof p === 'function' ? p() : p); return 'ok' } catch (e) { return e instanceof AppError ? e.code : String(e) } }
const cart = (gross: string, qty = '1') => [{ name: 'Kaffee', qty, gross, taxCase: 'S19' as const }]
const sound = (app: ReturnType<typeof newApp>) => expect(app.db.verify()).toMatchObject({ ok: true, problems: [] })

describe('Kassenbelege früherer Versionen', () => {
  it('summiert den Tag, zählt Abbrüche nicht mit und zeigt Steuer nur auf Umsätze', () => {
    const vat = (key: number, gross: string, net: string, tax: string) => ({ key, gross, net, tax })
    const b = (kind: BonKind, gv: GvType, v: ReturnType<typeof vat>, pay: Bon['pays'][number], type: Bon['type'] = 'Beleg'): Bon => ({ type, kind, start: '', end: '', operator: '', gross: v.gross, sw: '0', refs: [], vat: [v], pays: type === 'Beleg' ? [pay] : [], lines: [{ text: 'x', gv, qty: '1', price: v.gross, vat: [v] }] })
    const list = [b('opening', 'Anfangsbestand', vat(5, '50.00', '50.00', '0.00'), { type: 'Bar', name: 'Bar', amount: '50.00' }), b('sale', 'Umsatz', vat(1, '11.90', '10.00', '1.90'), { type: 'Bar', name: 'Bar', amount: '11.90' }), b('sale', 'Umsatz', vat(2, '10.70', '10.00', '0.70'), { type: 'Unbar', name: 'Karte', amount: '10.70' }), b('abort', 'Umsatz', vat(1, '5.00', '4.20', '0.80'), { type: 'Bar', name: 'Bar', amount: '5.00' }, 'AVBelegabbruch')]
    const s = closingSums(list.map((bon, i) => ({ bon, signed: i !== 1 })))
    expect([s.cash, s.total, s.turnover, s.receipts, s.sales, s.aborted, s.unsigned]).toEqual(['61.90', '72.60', '22.60', 3, 2, 1, 1])
    expect(s.vat).toEqual([vat(1, '11.90', '10.00', '1.90'), vat(2, '10.70', '10.00', '0.70')])
    expect(localIso(new Date('2026-07-01T10:00:00Z'))).toMatch(/^2026-07-01T\d\d:00:00[+-]\d\d:\d\d$/)
  })
  it('bleiben nach der Umstellung lesbar, und was noch offen war, bekommt einen Abschluss', () => {
    const dir = tempDir(), app = oldTill(dir)
    expect(receipts(app, 1)).toHaveLength(18); expect(closings(app).map((z) => [z.nr, z.first, z.last, z.auto, z.day])).toEqual([[3, 16, 18, true, DAY], [2, 11, 15, false, DAY], [1, 1, 10, false, DAY]])
    const z = closing(app, 3); expect(z).toMatchObject({ turnover: '32.00', difference: '0.00', data: { counted: null, sums: { sales: 2, unsigned: 0, aborted: 0 } } })
    // Der Bestand geht vom zweiten Abschluss nahtlos in den dritten über.
    expect(Number(z.cash)).toBe(Number(closing(app, 2).cash) + 24); expect(z.data.tses).toHaveLength(1); expect(z.data.company.name).toBe(company.name); sound(app)
    // Ein zweiter Start schließt nichts doppelt ab.
    tillFinish(app); app.close(); const again = newApp({ dataDir: dir, setup: false }); expect(closings(again)).toHaveLength(3); expect(tillOld(again)!.closings).toHaveLength(3); sound(again)
  })
  it('lassen sich nicht ändern, und ein Eingriff fällt auf', () => {
    const app = oldTill()
    for (const q of ["UPDATE till_receipts SET gross = '1'", 'DELETE FROM till_receipts', "UPDATE till_closings SET cash = '1'", 'DELETE FROM till_closings']) expect(() => app.db.run(q)).toThrow('LOCKED')
    tamper(app, 'DROP TRIGGER till_receipts_locked_u'); app.db.run("UPDATE till_receipts SET cash = '1.00' WHERE id = 2"); expect(app.db.verify().problems).toEqual(['till_receipt:2'])
  })
  it('halten den Start auch dann nicht auf, wenn sie beschädigt sind', async () => {
    const dir = tempDir(), app = newApp({ dataDir: dir }); oldReceipt(app, { kind: 'sale', amount: '5.00', cash: true }); app.close()
    const again = newApp({ dataDir: dir, setup: false }); expect(closings(again)).toEqual([]); expect((await sell(again, { lines: cart('5'), pay: 'giro' })).gross).toBe('5.00')
  })
  it('lassen Einstellungen der früheren Kasse ohne Folgen', () => {
    const app = oldTill(), p = app.prefs(); expect(p.modules).not.toContain('till'); expect(p.modules.every((m) => MODULES.includes(m))).toBe(true); expect(p.modules).toContain('cashbook'); expect(app.state().cashbook).toBe(true)
    app.savePrefs({ modules: p.modules }); expect(app.prefs().modules).toEqual(p.modules); expect(tillOld(newApp())).toBeNull()
  })
  it('drucken weiterhin ihren Tagesabschluss', async () => { const p = await closingPdf(oldTill(), 3); expect(p.name).toMatch(/^Tagesabschluss_0003_/); expect(Buffer.from(p.bytes.subarray(0, 5)).toString()).toBe('%PDF-') })
})

describe('Verkäufe der früheren Kasse', () => {
  it('werden wie jede andere Rechnung storniert, erstattet und kopiert, ohne wieder Bargeld zu verlangen', async () => {
    const app = oldTill(), all = app.listDocs({ status: 'final' }), bar = all.find((d) => app.source(d.id).data.payment === 'cash' && d.payStatus === 'paid' && d.kind === 'small')!; expect(bar).toBeTruthy()
    const l = saleLines(app, bar.id).lines; await saleReturn(app, bar.id, [{ line: l[0].id, qty: '1' }], { restock: true, refund: true }); expect(app.getDoc(bar.id).refund).toBe('0.00')
    const back = app.listDocs({ status: 'final' }).find((d) => d.kind === 'credit_note' && !all.some((a) => a.id === d.id))!, data = app.source(back.id).data; expect(data.payment).toBe('transfer'); expect(data.till).toBeUndefined()
    const copy = app.createFollowUp(bar.id, 'copy'); expect(app.getDoc(copy).data).toMatchObject({ payment: 'transfer' }); expect(app.getDoc(copy).data.till).toBeUndefined(); expect(await code(app.finalize(copy))).toBe('ok')
    const giro = all.find((d) => d.kind === 'small' && d.payStatus !== 'paid' && d.payStatus !== 'cancelled')!; await saleCancel(app, giro.id); expect(app.getDoc(giro.id).payStatus).toBe('cancelled')
    // Die Zahlung selbst gehört zum Kassenbeleg und bleibt stehen.
    expect(await code(() => app.voidPayment(app.getDoc(bar.id).payments[0].id))).toBe('till_only'); sound(app)
  })
})

describe('Bargeld ohne Kasse', () => {
  it('nimmt am Tresen niemand an, auf keinem Weg', async () => {
    const app = newApp(), id = app.saveDraft({ ...app.newDraft('small'), lines: [line({ qty: '1', unitPrice: '10' })], serviceDate: localToday(), eformat: 'pdf', payment: 'cash' })
    expect(await code(sell(app, { lines: cart('5'), pay: 'cash' as never }))).toBe('no_cash'); expect(await code(sellDoc(app, saleDoc(app, { lines: cart('5'), pay: 'card' }), 'cash' as never))).toBe('no_cash')
    expect(await code(app.finalize(id))).toBe('no_cash'); expect(app.listDocs({ status: 'final' })).toEqual([]); expect(app.db.get('SELECT count(*) n FROM till_receipts')).toEqual({ n: 0 })
    expect(Object.keys(NEEDS).filter((k) => /^till|drawer|^tse/i.test(k)).sort()).toEqual(['tillClosingPrint', 'tillClosingSave', 'tillExport', 'tillOld'])
  })
  it('macht aus einer wiederkehrenden Rechnung mit Barzahlung eine zur Überweisung', async () => {
    const app = newApp(), data = { ...doc({ lines: [line({ qty: '1', unitPrice: '10' })] }), payment: 'cash' as const, sale: true, eformat: 'pdf' as const }
    saveRecurring(app, { name: 'Miete', interval: 'monthly', next_date: localToday(), end_date: null, active: 1, data } as never); await runRecurring(app)
    const [d] = app.listDocs(); expect(app.getDoc(d.id).data).toMatchObject({ payment: 'transfer' }); expect(await code(app.finalize(d.id))).toBe('ok'); sound(app)
  })
  it('gehört ins Kassenbuch: von der Bank geholt, damit eingekauft, der Rest zurück', () => {
    const app = newApp(), today = localToday(); app.savePrefs({ modules: [...app.prefs().modules, 'cashbook'] }); cashStart(app, '0', today)
    cashMove(app, { kind: 'bank_in', date: today, amount: '200' }); cashMove(app, { kind: 'expense', date: today, amount: '23.80', text: 'Bäckerei Schmidt', rate: '19' } as never); cashMove(app, { kind: 'bank_out', date: today, amount: '100' })
    expect(cashState(app).balance).toBe('76.20'); sound(app)
  })
})
