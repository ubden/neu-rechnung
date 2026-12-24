import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest'
import { computeTotals } from '../src/core/calc.ts'
import type { AppError } from '../src/core/errors.ts'
import type { DocData } from '../src/core/types.ts'
import { Amazon, cleanNumber, nearestRate } from '../src/shops/amazon.ts'
import { amazonDay, readAmazonFile } from '../src/shops/amazonfile.ts'
import { judge, orderDoc, type Rules, type ShopOrder } from '../src/shops/order.ts'
import { amazonOrder, fakeAmazon, type AmazonSpec, type FakeAmazon } from './fake-amazon.ts'

let az: FakeAmazon
beforeAll(async () => { az = await fakeAmazon() })
afterAll(() => az.stop())
beforeEach(() => { Object.assign(az, { orders: [], refunds: [], page: 100, busy: 0, down: 0, vcs: false, slow: 1, roles: { orders: true, names: true, finance: true, upload: true } }) })
const client = (o: Partial<{ id: string; secret: string; refresh: string }> = {}) => new Amazon({ id: az.id, secret: az.secret, refresh: az.refresh, ...o }, fetch, az.url)
const code = (p: Promise<unknown>) => p.then(() => 'ok', (e: AppError) => e.code)
const all = async () => { const out: ShopOrder[] = []; for await (const p of client().orders('2026-10-01T00:00:00Z', '2026-10-01T00:00:00Z')) out.push(...p.orders); return out }
const one = async (s: AmazonSpec) => { az.orders = [amazonOrder(1, s)]; return (await all())[0] }
const rules = (o: Partial<Rules> = {}): Rules => ({ small: false, oss: false, ownVat: true, caseOf: () => undefined, ...o })
const base = { kind: 'invoice', date: '', partner: { name: '', country: 'DE' }, lines: [], payment: 'transfer', eformat: 'zugferd', templateId: 'classic', language: 'de' } as unknown as DocData
const bill = (o: ShopOrder, r = rules()) => orderDoc(o, judge(o, r).cases, base, { today: '2026-12-25', due: '2027-01-08', small: 'small', product: () => undefined })
const lamp = { name: 'Tischlampe', sku: 'TL-1', qty: 2, price: 29.99 }

describe('Zugang', () => {
  test('verbindet und merkt, welche Freigaben fehlen', async () => {
    az.orders = [amazonOrder(1, { items: [lamp], at: new Date(Date.now() - 5 * 86_400_000).toISOString() })]
    expect(await client().connect()).toEqual({ blind: false, refunds: true })
    az.roles.names = false; az.roles.finance = false; expect(await client().connect()).toEqual({ blind: true, refunds: false })
    az.roles.orders = false; expect(await code(client().connect())).toBe('shop_role')
  })
  test('unterscheidet falsche Schlüssel und abgelaufene Freigabe', async () => { expect(await code(client({ secret: 'x' }).connect())).toBe('shop_keys'); expect(await code(client({ refresh: 'x' }).connect())).toBe('shop_refresh') })
  test('übersteht Bremse, Ausfall, neuen Anmeldeschein und viele Seiten', async () => {
    az.orders = Array.from({ length: 7 }, (_, i) => amazonOrder(i, { items: [lamp] })); az.page = 3; az.busy = 1; az.down = 0
    const c = client(); let until: string | undefined; const got: string[] = []
    for await (const p of c.orders('2026-10-01T00:00:00Z', '2026-10-01T00:00:00Z')) { az.expire(); got.push(...p.orders.map((o) => o.ref)); expect(until).toBeUndefined(); until = p.until }
    expect(new Set(got).size).toBe(7); expect(until).toBeTruthy()
    az.busy = 99; expect(await code(all())).toBe('shop_busy'); az.busy = 0; az.down = 99; expect(await code(all())).toBe('shop_offline')
  })
})
describe('Bestellung lesen', () => {
  test('Endpreise ohne getrennte Steuer', async () => {
    const o = await one({ items: [{ ...lamp, off: 5, ship: 4.99 }, { name: 'Birne', qty: 1, price: 3.5, ship: 1 }] })
    expect(o).toMatchObject({ number: '303-1000001-2000001', gross: '64.47', sent: '2026-12-11', paid: { on: '2026-12-11', by: 'Amazon' }, market: 'A1PA6795UKMFR9' })
    expect(o.lines.map((l) => [l.kind, l.qty, l.gross, l.rate, l.off])).toEqual([['item', '2', '54.98', undefined, '5.00'], ['item', '1', '3.50', undefined, undefined], ['ship', '1', '5.99', undefined, undefined]])
    expect(judge(o, rules())).toMatchObject({ state: 'ready', cases: ['S19', 'S19', 'S19'] }); const d = bill(o)
    expect(computeTotals(d).gross).toBe('64.47'); expect(d).toMatchObject({ paidBy: 'Amazon', partner: { name: 'Karl Muster', city: 'Leipzig', isPrivate: true } }); expect(d.partner.email).toBeUndefined()
  })
  test('Endpreise mit getrennter Steuer', async () => {
    const o = await one({ items: [{ ...lamp, qty: 3, off: 4, ship: 4.99, rate: 19 }, { name: 'Tee', qty: 2, price: 4.49, rate: 7, gift: 2 }] })
    expect(o.gross).toBe('101.94'); expect(o.lines.map((l) => [l.kind, l.gross, l.rate])).toEqual([['item', '85.97', '19'], ['item', '8.98', '7'], ['ship', '4.99', '19'], ['gift', '2.00', '7']]); expect(o.lines[0].off).toBe('4.00')
  })
  test('Firma mit USt-IdNr. und eigener Rechnungsanschrift', async () => {
    const o = await one({ items: [{ name: 'Regal', qty: 1, price: 300, rate: 19 }], buyer: { buyerCompanyName: 'Büro Nord', buyerPurchaseOrderNumber: 'B-9' }, vat: { number: 'DE136695976', name: 'Büro Nord GmbH', address: { name: 'Buchhaltung', addressLine1: 'Amtsweg 2', city: 'Kiel', postalCode: '24103', countryCode: 'DE' } } }), d = bill(o)
    expect(d).toMatchObject({ eformat: 'zugferd', orderRef: 'B-9', partner: { name: 'Büro Nord GmbH', contactName: 'Buchhaltung', city: 'Kiel', vatId: 'DE136695976' }, deliverTo: { name: 'Karl Muster', city: 'Leipzig' } })
  })
  test('ohne Freigabe der Anschrift bleibt eine Kleinbetragsrechnung', async () => { az.roles.names = false; const o = await one({ items: [lamp] }); expect(judge(o, rules()).state).toBe('ready'); expect(bill(o).kind).toBe('small'); const big = await one({ items: [{ ...lamp, price: 290 }] }); expect(judge(big, rules()).why).toBe('address') })
  test('was nicht hierher gehört, bleibt draußen', async () => {
    expect(await one({ items: [lamp], status: 'PENDING' })).toBeUndefined(); expect(await one({ items: [lamp], market: 'A1F83G8C2ARO7P' })).toBeUndefined(); expect(await one({ items: [lamp], replaces: true })).toBeUndefined()
    expect(judge(await one({ items: [lamp], status: 'UNSHIPPED' }), rules()).state).toBe('wait'); expect((await one({ items: [lamp], status: 'CANCELLED' })).cancelled).toBe(true); expect((await one({ items: [lamp], programs: ['INVOICE_BY_AMAZON'] })).billed).toBe(true)
  })
  test('Steuer: Lager im Ausland, Abzug durch Amazon, One-Stop-Shop', async () => {
    const why = async (s: Partial<AmazonSpec>, r = rules()) => { const v = judge(await one({ items: [lamp], ...s }), r); return v.why ?? v.cases[0] }, wien = { to: { countryCode: 'AT', city: 'Wien', postalCode: '1010' } }
    expect(await why({ from: 'PL' })).toBe('from'); expect(await why({ collected: true })).toBe('collected')
    expect(await why(wien)).toBe('S19'); expect(await why(wien, rules({ oss: true }))).toBe('OSS:AT:20'); expect(await why({ ...wien, items: [{ ...lamp, rate: 20 }] }, rules({ oss: true }))).toBe('OSS:AT:20'); expect(await why({ ...wien, items: [{ ...lamp, rate: 20 }] })).toBe('oss')
    expect(await why(wien, rules({ oss: true, caseOf: () => 'S7' }))).toBe('rate'); expect(await why({}, rules({ small: true }))).toBe('KU')
    expect(await why({ to: { countryCode: 'CH', city: 'Bern', postalCode: '3000' } })).toBe('EX')
    // Ein genannter Satz, den es hier nicht gibt, ist etwas anderes als keiner.
    expect(await why({ items: [{ ...lamp, rate: 16 }] })).toBe('rate')
    // Eigene Steuerregeln: Monaco, Helgoland, Kanaren, Nordirland
    for (const [countryCode, postalCode] of [['MC', '98000'], ['DE', '27498'], ['ES', '35 001'], ['GB', 'BT1 5GS']]) expect(await why({ to: { countryCode, postalCode, city: 'X' } })).toBe('area')
    expect(await why({ to: { countryCode: 'ES', postalCode: '28001', city: 'Madrid' } })).toBe('S19')
    // Eine Beigabe bekommt den Steuerfall der bezahlten Ware.
    expect(judge(await one({ items: [{ ...lamp, rate: 20 }, { name: 'Tuch', qty: 1, price: 0, rate: 20 }], ...wien }), rules({ oss: true })).cases).toEqual(['OSS:AT:20', 'OSS:AT:20'])
  })
  test('Steuersatz aus Netto und Steuer', () => { expect(nearestRate('25.20', '4.79', 'DE')).toBe('19'); expect(nearestRate('100', '16', 'DE')).toBe('16'); expect(nearestRate('0', '1', 'DE')).toBeUndefined(); expect(nearestRate('10', '0', 'DE')).toBe('0'); expect(nearestRate('41.67', '8.33', 'FR')).toBe('20') })
})
test('Erstattungen ohne Gebühren', async () => {
  az.orders = [amazonOrder(1, { items: [lamp] })]; az.refunds = [{ order: az.orders[0].orderId, id: 'R1', at: '2026-12-18T10:00:00Z', amount: 29.99, tax: 4.79, sku: 'TL-1', qty: 1 }]
  expect(await client().refunds('2026-12-01T00:00:00Z')).toEqual([{ order: az.orders[0].orderId, ref: 'R1', at: '2026-12-18', gross: '29.99', lines: [], guess: true, skus: [{ sku: 'TL-1', qty: '1' }] }])
  az.roles.finance = false; expect(await code(client().refunds('2026-12-01T00:00:00Z'))).toBe('shop_role')
})
test('lädt Rechnungen hoch und liest das Ergebnis', async () => {
  az.orders = [amazonOrder(1, { items: [lamp] })]; const c = client(), order = az.orders[0].orderId, pdf = new TextEncoder().encode('%PDF-1.7 Test'), up = (o = {}) => c.upload({ order, market: 'A1PA6795UKMFR9', number: 'RE-2026-0042', pdf, ...o })
  const f = await up(); expect(await c.uploaded(f)).toEqual({ state: 'open' }); expect(await c.uploaded(f)).toEqual({ state: 'done' })
  expect(az.invoices).toMatchObject([{ order, number: 'RE-2026-0042', type: 'Invoice', market: 'A1PA6795UKMFR9' }]); expect(az.invoices[0].bytes.toString()).toBe('%PDF-1.7 Test')
  az.slow = 0; const g = await up({ order: '1-2-3' }); expect(await c.uploaded(g)).toEqual({ state: 'failed', text: 'Invalid orderId 1-2-3' })
  az.vcs = true; expect(await c.uploaded(await up())).toMatchObject({ state: 'failed', code: 'shop_vcs' })
  expect(cleanNumber('RE.2026–0042')).toBe('RE-2026-0042')
})
describe('Berichte aus Seller Central', () => {
  const enc = (s: string) => new TextEncoder().encode(s), T = (rows: Record<string, string>[]) => { const h = [...new Set(rows.flatMap((r) => Object.keys(r)))]; return enc([h.join('\t'), ...rows.map((r) => h.map((k) => r[k] ?? '').join('\t'))].join('\r\n')) }
  const row = { 'order-id': '303-1-1', 'order-item-id': '11', 'purchase-date': '2026-12-10T09:15:00+00:00', 'payments-date': '2026-12-10T09:20:00+00:00', 'buyer-name': 'Karl Müller', sku: 'TL-1', 'product-name': 'Tischlampe "Ada"', 'quantity-purchased': '2', currency: 'EUR', 'item-price': '59.98', 'item-tax': '9.58', 'shipping-price': '4.99', 'shipping-tax': '0.80', 'recipient-name': 'Karl Müller', 'ship-address-1': 'Birkenweg 8', 'ship-city': 'Leipzig', 'ship-postal-code': '04109', 'ship-country': 'DE', 'sales-channel': 'Amazon.de', 'latest-ship-date': '2026-12-13T22:59:59+00:00' }
  test('Bestellbericht', () => {
    const { orders, kind } = readAmazonFile(T([row, { ...row, 'order-item-id': '12', sku: 'BI-1', 'product-name': 'Birne', 'quantity-purchased': '1', 'item-price': '3.50', 'item-tax': '0.56', 'shipping-price': '0', 'shipping-tax': '0', 'item-promotion-discount': '-0.50' }, { ...row, 'order-id': '303-2-2', 'sales-channel': 'Amazon.co.uk' }]), '2026-12-25')
    expect(kind).toBe('orders'); expect(orders).toHaveLength(1); expect(orders[0]).toMatchObject({ gross: '67.97', date: '2026-12-10', sent: '2026-12-13', market: 'A1PA6795UKMFR9', bill: { name: 'Karl Müller', city: 'Leipzig' } })
    expect(orders[0].lines.map((l) => [l.ref, l.gross, l.rate])).toEqual([['11', '59.98', '19'], ['12', '3.00', '19'], ['303-1-1-SHIPPING-19', '4.99', '19']]); expect(judge(orders[0], rules()).state).toBe('ready'); expect(computeTotals(bill(orders[0])).gross).toBe('67.97')
  })
  test('USt-Rechnungsdatenbericht mit Erstattung und Amazon-Rechnung', () => {
    const v = { 'order-id': '303-1-1', 'order-item-id': '11', 'shipping-id': 'S1', 'order-date': '10/12/2026', 'marketplace-id': 'A1PA6795UKMFR9', 'billing-name': 'Büro Nord GmbH', 'buyer-company-name': 'Büro Nord GmbH', 'bill-address-1': 'Amtsweg 2', 'bill-city': 'Kiel', 'bill-postal-code': '24103', 'bill-country': 'DE', 'ship-country': 'DE', 'shipment-date': '11/12/2026', 'ship-from-country': 'DE', sku: 'TL-1', 'product-name': 'Lampe', 'quantity-purchased': '2', currency: 'EUR', 'item-vat-incl-amount': '59.98', 'item-vat-amount': '9.58', 'item-vat-rate': '0.19', 'item-promo-vat-incl-amount': '-5.00', 'transaction-type': 'SHIPMENT', 'transaction-id': 'X1', 'buyer-vat-number': 'DE136695976', 'is-amazon-invoiced': 'FALSE' }
    const { orders, kind } = readAmazonFile(T([v, { ...v, 'transaction-type': 'REFUND', 'transaction-id': 'X2', 'shipment-date': '18-Dec-2026 UTC', 'quantity-purchased': '1', 'item-vat-incl-amount': '-29.99', 'item-promo-vat-incl-amount': '2.50' }, { ...v, 'order-id': '303-2-2', 'is-amazon-invoiced': 'TRUE' }]), '2026-12-25')
    expect(kind).toBe('vat'); expect(orders[0]).toMatchObject({ gross: '54.98', sent: '2026-12-11', vatId: 'DE136695976', bill: { company: 'Büro Nord GmbH', city: 'Kiel' }, refunds: [{ ref: 'X2', at: '2026-12-18', gross: '27.49', lines: [{ ref: '11', qty: '1' }] }] }); expect(orders[0].lines).toHaveLength(1); expect(orders[1].billed).toBe(true)
  })
  test('andere Dateien und Datumsangaben', () => { expect(() => readAmazonFile(enc('a;b\n1;2'), '2026-12-25')).toThrow('shop_file'); expect(amazonDay('3-Mar-2026 UTC')).toBe('2026-03-03'); expect(amazonDay('x')).toBeUndefined()
    expect(readAmazonFile(T([{ ...row, 'item-price': '1.234,56', 'item-tax': '' }]), '2026-12-25').orders[0].lines[0].gross).toBe('1234.56') })
})
