import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { computeTotals } from '../src/core/calc.ts'
import { AppError } from '../src/core/errors.ts'
import type { DocData } from '../src/core/types.ts'
import { judge, orderDoc, refundDoc, settle, unitGross, type Rules, type ShopOrder } from '../src/shops/order.ts'
import { shopHandle, Shopify } from '../src/shops/shopify.ts'
import { fakeShopify, shopOrder, type FakeShopify, type OrderSpec } from './fake-shopify.ts'

let shop: FakeShopify
beforeAll(async () => { shop = await fakeShopify() })
afterAll(() => shop.stop())
const client = (o: Partial<{ id: string; secret: string }> = {}) => new Shopify({ shop: 'teststube', id: shop.id, secret: shop.secret, ...o }, fetch, shop.url)
const all = async (since = '2026-10-01T00:00:00Z') => { const out: ShopOrder[] = []; for await (const p of client().orders(since, since)) out.push(...p.orders); return out }
const one = async (s: OrderSpec) => { shop.orders = [shopOrder(1001, s)]; return (await all())[0] }
const code = (p: Promise<unknown>) => p.then(() => 'ok', (e: AppError) => e.code)
const rules = (o: Partial<Rules> = {}): Rules => ({ small: false, oss: false, ownVat: true, caseOf: () => undefined, ...o })
const base = { kind: 'invoice', date: '', partner: { name: '', country: 'DE' }, lines: [], payment: 'transfer', eformat: 'zugferd', templateId: 'classic', language: 'de' } as unknown as DocData
const bill = (o: ShopOrder, r = rules()) => orderDoc(o, judge(o, r).cases, base, { today: '2026-12-25', due: '2027-01-08', small: 'small', product: () => undefined })
const mug = { name: 'Becher Meer', sku: 'BM-1', barcode: '4006381333931', qty: 2, price: 24.9 }

describe('Zugang', () => {
  test('erkennt den Shop an allem, was der Nutzer kopieren kann', () => {
    for (const v of ['teststube', 'https://admin.shopify.com/store/teststube/orders?x=1', 'teststube.myshopify.com', 'https://Teststube.myshopify.com/admin']) expect(shopHandle(v)).toBe('teststube')
    for (const v of ['', 'www.teststube.de', 'https://teststube.myshopify.com.boese.example/', 'a b']) expect(() => shopHandle(v)).toThrow('shop_address')
  })
  test('verbindet und nennt den Shop', async () => {
    shop.orders = [shopOrder(1, { lines: [mug] })]
    expect(await client().connect()).toEqual({ name: 'Teststube Keramik', missing: [], blind: false })
  })
  test('sagt genau, was fehlt', async () => {
    expect(await code(client({ secret: 'falsch' }).connect())).toBe('shop_keys')
    shop.mode = 'org'; expect(await code(client().connect())).toBe('shop_org')
    shop.mode = 'uninstalled'; expect(await code(client().connect())).toBe('shop_install')
    shop.mode = 'closed'; expect(await code(client().connect())).toBe('shop_closed')
    shop.mode = 'ok'
    shop.scope = ['read_products']; expect(await code(client().connect())).toBe('shop_scope')
    shop.scope = ['read_orders']; expect((await client().connect()).missing).toEqual(['read_products', 'read_customers'])
    expect((await all())[0].lines[0].gtin).toBeUndefined()
    shop.scope = ['read_orders', 'read_products', 'read_customers']
    shop.hide = true; expect((await client().connect()).blind).toBe(true)
    for await (const p of client().orders('2026-10-01T00:00:00Z', '2026-10-01T00:00:00Z')) { expect(p.blind).toBe(true); expect(p.orders[0].bill).toBeUndefined() }
    shop.hide = false
  })
  test('übersteht Bremse, Ausfall, abgelaufenen Zugang und zu große Fragen', async () => {
    shop.orders = Array.from({ length: 23 }, (_, i) => shopOrder(2000 + i, { lines: [mug], updated: `2026-12-10T10:${String(i).padStart(2, '0')}:00Z` }))
    const c = client(); await c.connect()
    shop.expire(); shop.slow = 2; shop.most = 3; shop.down = 1; shop.calls.length = 0
    const got: string[] = []
    for await (const p of c.orders('2026-12-10T10:01:00Z', '2026-10-01T00:00:00Z')) got.push(...p.orders.map((o) => o.number))
    expect(got).toHaveLength(22); expect(got[0]).toBe('#2001'); expect(new Set(got).size).toBe(22); expect(shop.calls).toContain('401'); expect(shop.calls).toContain('token')
    shop.most = 50; shop.down = 9; expect(await code(all())).toBe('shop_offline'); shop.down = 0
  })
  test('liest auch sehr lange Bestellungen ganz', async () => {
    const o = await one({ lines: Array.from({ length: 145 }, (_, i) => ({ name: `Teil ${i}`, qty: 1, price: 1.5 })) })
    expect(o.lines).toHaveLength(145); expect(o.gross).toBe('217.50')
  })
  test('liest mehr als zehn Erstattungen', async () => {
    const o = await one({ lines: [{ name: 'Set', qty: 12, now: 0, price: 10 }], refunds: Array.from({ length: 12 }, () => ({ amount: 10, lines: { 0: 1 } })) }); expect(o.refunds).toHaveLength(12)
  })
  test('holt Artikel', async () => {
    shop.variants = [{ id: '1', sku: 'BM-1', barcode: '4006381333931', price: '24.90', taxable: true, title: 'Blau', inventoryQuantity: 7, product: { title: 'Becher Meer', status: 'ACTIVE' } }, { id: '2', sku: null, barcode: null, price: '5.00', taxable: true, title: 'Default Title', inventoryQuantity: null, product: { title: 'Karte', status: 'ACTIVE' } }, { id: '3', sku: 'X', barcode: null, price: '5.00', taxable: true, title: 'Default Title', inventoryQuantity: 1, product: { title: 'Alt', status: 'ARCHIVED' } }]
    expect(await client().variants()).toEqual([{ sku: 'BM-1', gtin: '4006381333931', name: 'Becher Meer - Blau', price: '24.90', gross: true, taxable: true, stock: '7' }, { sku: '', gtin: '', name: 'Karte', price: '5.00', gross: true, taxable: true, stock: '' }])
  })
})

describe('Bestellung lesen', () => {
  test('bezahlt, verschickt, mit Rabatt und Versand', async () => {
    const o = await one({ lines: [{ ...mug, off: 5 }], ship: { price: 4.9 }, by: 'PayPal' })
    expect(o).toMatchObject({ number: '#1001', date: '2026-12-10', gross: '49.70', sent: '2026-12-11', paid: { on: '2026-12-10', by: 'PayPal' }, email: 'erika@beispiel.example', refunds: [] })
    expect(o.lines).toEqual([{ ref: '100101', kind: 'item', name: 'Becher Meer', sku: 'BM-1', gtin: '4006381333931', qty: '2', gross: '44.80', rate: '19', off: '5.00' }, { ref: '10018', kind: 'ship', name: 'Versand: DHL Paket', qty: '1', gross: '4.90', rate: '19' }])
    const d = bill(o)
    expect(computeTotals(d).gross).toBe('49.70')
    expect(d).toMatchObject({ kind: 'invoice', prices: 'gross', payment: 'card', paidOn: '2026-12-10', paidBy: 'PayPal', orderRef: '#1001', serviceDate: '2026-12-11', eformat: 'pdf', partner: { name: 'Erika Beispiel', isPrivate: true, city: 'Köln' } })
    expect(d.deliverTo).toBeUndefined()
  })
  test('Preise ohne Steuer werden zum Endpreis', async () => {
    const o = await one({ included: false, lines: [{ name: 'Vase', qty: 3, price: 10 }, { name: 'Buch', qty: 1, price: 9.99, rate: 7 }], ship: { price: 5 } })
    expect(o.lines.map((l) => [l.gross, l.rate])).toEqual([['35.70', '19'], ['10.69', '7'], ['5.95', '19']]); expect(o.gross).toBe('52.34'); expect(computeTotals(bill(o)).gross).toBe('52.34')
  })
  test('gemischte Steuersätze im Versand werden zwei Zeilen', async () => {
    const o = await one({ lines: [{ name: 'Tasse', qty: 1, price: 30 }, { name: 'Tee', qty: 1, price: 10, rate: 7 }], ship: { price: 4.9, tax: [[19, 3.68], [7, 1.22]] } })
    const s = o.lines.filter((l) => l.kind === 'ship')
    expect(s.map((l) => l.rate)).toEqual(['19', '7']); expect(s.reduce((t, l) => t + Number(l.gross), 0)).toBeCloseTo(4.9, 5); expect(computeTotals(bill(o)).gross).toBe('44.90')
  })
  test('Rückgabe vor der Rechnung zählt nicht mehr mit', async () => {
    const o = await one({ lines: [{ ...mug, now: 1 }], refunds: [{ amount: 24.9, lines: { 0: 1 }, restock: true }] })
    expect(o).toMatchObject({ gross: '24.90', refunds: [{ gross: '24.90', lines: [{ ref: '100101', qty: '1' }], restock: true, in: true }] }); expect(o.lines[0].qty).toBe('1')
  })
  test('Erstattung, die nicht zu den Mengen passt, bleibt eine eigene Korrektur', async () => {
    // Preisnachlass ohne Rückgabe
    expect(await one({ lines: [mug], refunds: [{ amount: 5 }] })).toMatchObject({ gross: '49.80', lines: [{ qty: '2' }], refunds: [{ gross: '5.00' }] }); expect((await one({ lines: [mug], refunds: [{ amount: 5 }] })).refunds[0].in).toBeUndefined()
    // Rückgabe mit einbehaltener Gebühr: Die Rechnung nennt, was der Kunde bezahlt hat.
    const o = await one({ lines: [{ ...mug, now: 1 }], refunds: [{ amount: 20, lines: { 0: 1 } }] }); expect(o).toMatchObject({ gross: '49.80', lines: [{ qty: '2' }] }); expect(o.refunds[0].in).toBeUndefined()
    // Vor dem Bezahlen geändert, danach ein Nachlass
    const e = await one({ lines: [{ ...mug, now: 1 }], got: 24.9, refunds: [{ amount: 5 }] }); expect(e).toMatchObject({ gross: '24.90', lines: [{ qty: '1' }] }); expect(e.refunds[0].in).toBeUndefined()
  })
  test('Firma mit USt-IdNr., Bestellnummer und anderer Lieferanschrift', async () => {
    const o = await one({ lines: [{ name: 'Tisch', qty: 1, price: 595 }], firm: 'Kaffeehaus GmbH', firmVat: 'DE136695976', po: 'PO-7', to: { name: 'Lager Nord', address1: 'Hafen 3', zip: '20457', city: 'Hamburg' } }), d = bill(o)
    expect(d).toMatchObject({ eformat: 'zugferd', orderRef: 'PO-7', partner: { name: 'Kaffeehaus GmbH', contactName: 'Erika Beispiel', vatId: 'DE136695976' }, deliverTo: { name: 'Lager Nord', city: 'Hamburg' } }); expect(d.partner.isPrivate).toBeUndefined()
  })
  test('fremde Währung des Kunden, noch nicht bezahlt, noch nicht verschickt', async () => {
    const o = await one({ lines: [mug], shown: [47.1, 'CHF'], paid: false, sent: null })
    expect(o.paidAs).toBe('47,10 CHF'); expect(o.paid).toBeUndefined(); expect(judge(o, rules()).state).toBe('wait')
    expect(bill(o)).toMatchObject({ payment: 'transfer', dueDate: '2027-01-08', serviceDate: '2026-12-25' })
  })
  test('ohne Anschrift gibt es bis 250 Euro eine Kleinbetragsrechnung', async () => {
    const o = await one({ lines: [mug], bill: null, to: null }), d = bill(o)
    expect(judge(o, rules()).state).toBe('ready'); expect(d.kind).toBe('small')
    const big = await one({ lines: [{ ...mug, qty: 20 }], bill: null, to: null }); expect(judge(big, rules())).toMatchObject({ state: 'check', why: 'address' })
  })
})

describe('Steuer', () => {
  const at = { countryCodeV2: 'AT', zip: '1010', city: 'Wien' }, ch = { countryCodeV2: 'CH', zip: '8001', city: 'Zürich' }
  const v = async (s: Partial<OrderSpec>, r: Partial<Rules> = {}) => { const x = judge(await one({ lines: [mug], ...s }), rules(r)); return [x.why ?? x.state, [...new Set(x.cases)].join()] }
  test('Inland', async () => {
    expect(await v({})).toEqual(['ready', 'S19']); expect(await v({ rate: 7 })).toEqual(['ready', 'S7'])
    expect((await v({ rate: 0 }))[0]).toBe('zero'); expect((await v({ rate: 16 }))[0]).toBe('rate')
    expect(await v({ rate: 0 }, { small: true })).toEqual(['ready', 'KU']); expect((await v({}, { small: true }))[0]).toBe('ku_tax')
    expect(await v({ rate: 0 }, { caseOf: () => 'Z0' })).toEqual(['ready', 'Z0'])
  })
  test('EU: Steuer des Bestimmungslandes nur mit One-Stop-Shop', async () => {
    expect(await v({ bill: at, rate: 20 }, { oss: true })).toEqual(['ready', 'OSS:AT:20']); expect((await v({ bill: at, rate: 20 }))[0]).toBe('oss')
    expect(await v({ bill: at })).toEqual(['ready', 'S19']); expect((await v({ bill: at }, { oss: true }))[0]).toBe('rate')
  })
  test('EU-Firma steuerfrei nur mit USt-IdNr.', async () => {
    expect(await v({ bill: at, rate: 0, vatId: 'ATU12345678' })).toEqual(['ready', 'IC']); expect((await v({ bill: at, rate: 0 }))[0]).toBe('vatid')
    // Über OSS gehen nur Verkäufe an Privatkunden.
    expect((await v({ bill: at, rate: 20, vatId: 'ATU12345678' }, { oss: true }))[0]).toBe('b2b')
    expect((await v({ bill: at, rate: 0, vatId: 'ATU12345678' }, { ownVat: false }))[0]).toBe('own_vat')
  })
  test('Ausfuhr', async () => { expect(await v({ bill: ch, rate: 0 })).toEqual(['ready', 'EX']); expect((await v({ bill: ch }))[0]).toBe('export') })
  test('andere Währung und Bargeld', async () => { expect((await v({ cur: 'USD' }))[0]).toBe('currency'); expect((await v({ by: 'Bar' }))[0]).toBe('cash'); expect((await v({ by: 'Cash und Shopify Payments' }))[0]).toBe('cash'); expect((await v({ by: 'Cash on Delivery (COD)' }))[0]).toBe('ready') })
})

test('Einzelpreis ergibt mal Menge wieder die Zeilensumme', () => {
  for (const [g, q] of [['10.00', '3'], ['44.80', '2'], ['0.99', '7'], ['1234.56', '11'], ['5.00', '144']]) { const u = unitGross(g, q); expect(computeTotals({ prices: 'gross', lines: [{ id: '1', name: 'x', qty: q, unit: 'C62', unitPrice: '0', gross: u, taxCase: 'S19' }] } as unknown as DocData).gross).toBe(g) }
})
test('Centdifferenz geht auf die größte Zeile, mehr nicht', () => {
  const l = [{ ref: 'a', kind: 'item' as const, name: 'a', qty: '1', gross: '9.99' }, { ref: 'b', kind: 'item' as const, name: 'b', qty: '1', gross: '20.00' }]
  expect(settle(l, '30.00').map((x) => x.gross)).toEqual(['9.99', '20.01']); expect(settle(l, '30.05')).toBe(l)
})
describe('Erstattung nach der Rechnung', () => {
  const src = async () => { const o = await one({ lines: [mug, { name: 'Tee', sku: 'T', qty: 1, price: 8, rate: 7 }], ship: { price: 4.9 } }); return bill(o) }
  const back = async (x: Parameters<typeof refundDoc>[2]) => { const s = await src(), d = refundDoc({ ...s, kind: 'credit_note' }, s, x, '#1001'); return { d, sum: computeTotals(d).gross } }
  test('eine Ware', async () => { const { d, sum } = await back({ ref: '1', at: '', gross: '24.90', lines: [{ ref: '100101', qty: '1' }], restock: true }); expect(sum).toBe('24.90'); expect(d.lines).toHaveLength(1); expect(d.restock).toBe(true) })
  test('alles mit Versand', async () => { const { d, sum } = await back({ ref: '1', at: '', gross: '62.70', lines: [{ ref: '100101', qty: '2' }, { ref: '100102', qty: '1' }] }); expect(sum).toBe('62.70'); expect(d.lines.map((l) => l.name)).toContain('Versand: DHL Paket') })
  test('nur ein Betrag, verteilt nach Steuersätzen', async () => { const { d, sum } = await back({ ref: '1', at: '', gross: '10.00', lines: [] }); expect(sum).toBe('10.00'); expect(new Set(d.lines.map((l) => l.taxCase))).toEqual(new Set(['S19', 'S7'])) })
  test('Ware mit Einbehalt', async () => { const { d, sum } = await back({ ref: '1', at: '', gross: '20.00', lines: [{ ref: '100101', qty: '1' }] }); expect(sum).toBe('20.00'); expect(d.lines[1].name).toMatch(/Einbehalt/) })
})
