/** Nachgebauter Gambio-Shop auf diesem Rechner, mit den Feldern aus der veröffentlichten Beschreibung der REST-Schnittstelle. */
import { randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { PATIENT } from './fake-http.ts'
import { at } from './classic-data.ts'

type Any = any
export interface FakeGambio { url: string; token: string; /** Nummer der ersten Seite */ first: 0 | 1; orders: Any[]; /** Bestellungen, die ganz geholt wurden */ full: string[]; stop(): Promise<void> }
const STATUS = [[0, 'nicht bestätigt'], [1, 'Offen'], [2, 'In Bearbeitung'], [3, 'Versendet'], [99, 'Storniert']] as const
export function gambioOrder(id: number, days: number, status: number, x: { net?: boolean; sent?: number } = {}): Any {
  const a = { gender: 'f', firstname: 'Lena', lastname: 'Muster', company: x.net ? 'Muster Handel GmbH' : '', street: 'Ringstraße', houseNumber: '12a', additionalAddressInfo: '', suburb: '', postcode: '28195', city: 'Bremen', countryId: 81, zoneId: 0, b2bStatus: !!x.net }
  const items = [{ id: id * 10, model: 'TB-1', name: 'Tasse', quantity: 2, price: x.net ? 12.5 : 12, finalPrice: x.net ? 25 : 24, tax: 19, isTaxAllowed: !x.net, discount: 0, attributes: [{ id: 1, name: 'Farbe', value: 'Blau', price: 0 }] }]
  const totals = x.net ? [['Zwischensumme', 25, 'ot_subtotal_no_tax'], ['Versandkosten', 5, 'ot_shipping'], ['zzgl. MwSt. 19%', 5.7, 'ot_tax'], ['Summe', 35.7, 'ot_total']] : [['Zwischensumme', 24, 'ot_subtotal'], ['Versandkosten', 4.9, 'ot_shipping'], ['inkl. MwSt. 19%', 4.6143, 'ot_tax'], ['Summe', 28.9, 'ot_total']]
  return { id, statusId: status, purchaseDate: at(days), currencyCode: 'EUR', languageCode: 'DE', comment: '', totalWeight: 0.3, paymentType: x.net ? { title: 'Rechnung', module: 'invoice' } : { title: 'PayPal', module: 'gambio_hub-PayPal2Hub' }, shippingType: { title: 'Versand', module: 'flat_flat' }, customer: { id: 5, number: '', email: 'lena@test.example', phone: '', vatId: '', status: { id: 2, name: 'Neuer Kunde', isGuest: false } }, addresses: { customer: a, billing: a, delivery: { ...a } }, items, totals: totals.map(([title, value, cls], i) => ({ id: i, title, value, valueText: `${value} EUR`, class: cls, sortOrder: i })), statusHistory: [{ id: 1, statusId: 1, dateAdded: at(days), comment: '' }, ...(x.sent === undefined ? [] : [{ id: 2, statusId: 3, dateAdded: at(x.sent), comment: '' }])] }
}
const item = (o: Any) => ({ id: o.id, statusId: o.statusId, statusName: STATUS.find(([i]) => i === o.statusId)?.[1], totalSum: o.totals.at(-1).valueText, purchaseDate: o.purchaseDate, customerId: 5, customerName: 'Lena Muster', deliveryAddress: { firstName: 'Lena', lastName: 'Muster', countryIsoCode: 'DE' }, billingAddress: { firstName: 'Lena', lastName: 'Muster', countryIsoCode: 'DE' } })
export async function fakeGambio(port = 0): Promise<FakeGambio> {
  const server = createServer(PATIENT, (q, r) => {
    const u = new URL(q.url!, 'http://x'), send = (code: number, x: unknown) => { r.writeHead(code, { 'content-type': 'application/json' }); r.end(JSON.stringify(x)) }, one = /^\/api\.php\/v2\/orders\/(\d+)$/.exec(u.pathname)
    if (q.headers.authorization !== `Bearer ${out.token}`) return void send(401, { code: 0, status: 'error', message: 'Unauthorized' })
    if (q.method !== 'GET') return void send(405, {})
    if (u.pathname === '/api.php/v2/order_statuses') return void send(200, STATUS.map(([id, de]) => ({ id, names: { en: 'x', de }, color: '2196F3' })))
    if (one) { out.full.push(one[1]); const o = out.orders.find((x) => String(x.id) === one[1]); return void (o ? send(200, o) : send(404, {})) }
    if (u.pathname === '/api.php/v2/orders') { const n = Number(u.searchParams.get('per_page') ?? 50), page = Math.max(0, Number(u.searchParams.get('page') ?? 0) - out.first), list = [...out.orders].sort((a, b) => (u.searchParams.get('sort') === '-id' ? b.id - a.id : a.id - b.id)); return void send(200, list.slice(page * n, (page + 1) * n).map(item)) }
    send(404, {})
  })
  await new Promise<void>((ok) => { server.listen(port, '127.0.0.1', ok) })
  const out: FakeGambio = { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, token: randomBytes(24).toString('hex'), first: 1, orders: [], full: [], stop: () => new Promise((ok) => { server.closeAllConnections(); server.close(() => ok()) }) }
  return out
}
