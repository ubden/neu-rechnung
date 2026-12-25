/** Nachgebaute Onlineshops zum Ausprobieren: Shopify, ein Amazon-Verkäuferkonto, Gambio und drei Shops auf eigenem Webspace, nur auf diesem Rechner. Alle Personen und Bestellungen sind erfunden.
 *  Zugangsdaten stehen in der Datei, deren Pfad als Argument kommt. Verhalten umstellen: POST http://127.0.0.1:5189/shopify?hide=true, /amazon?vcs=true, /amazon?names=false, /shopify?ship=1012.
 *  Die Verbindungsdatei lädt man so hoch: POST http://127.0.0.1:5189/xtcommerce?datei=<Pfad>, ebenso /modified und /oscommerce */
import { createServer } from 'node:http'
import { readFileSync, writeFileSync } from 'node:fs'
import { basename } from 'node:path'
import { amazonOrder, fakeAmazon } from '../tests/fake-amazon.ts'
import { modifiedShop, oscShop, xtShop } from '../tests/classic-data.ts'
import { fakeConnector } from '../tests/fake-connector.ts'
import { fakeGambio, gambioOrder } from '../tests/fake-gambio.ts'
import { fakeShopify, shopOrder, type OrderSpec } from '../tests/fake-shopify.ts'

const shopify = await fakeShopify(5190), amazon = await fakeAmazon(5191), gambio = await fakeGambio(5192), web = { xtcommerce: await fakeConnector(xtShop(), 5193), modified: await fakeConnector(modifiedShop(), 5197), oscommerce: await fakeConnector(oscShop(), 5199) }, day = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString()
const WHO = [['Erika Beispiel', 'Lindenallee 4', '20095', 'Hamburg'], ['Jonas Muster', 'Birkenweg 12', '04109', 'Leipzig'], ['Aylin Probe', 'Hafenstraße 7', '28195', 'Bremen'], ['Piotr Vorlage', 'Am Markt 3', '99084', 'Erfurt'], ['Lena Exempel', 'Rosenweg 21', '50667', 'Köln']]
const adr = (i: number, x: object = {}) => { const [name, address1, zip, city] = WHO[i % WHO.length]; return { name, company: null, address1, address2: null, zip, city, countryCodeV2: 'DE', phone: null, ...x } }
const GOODS = [{ name: 'Tasse Blau', sku: 'TB-1', price: 12.5 }, { name: 'Teekanne Steingut 1,2 l', sku: 'TK-12', price: 49.9 }, { name: 'Kochbuch Anatolische Küche', sku: 'KB-3', price: 24, rate: 7 }, { name: 'Leinentuch natur', sku: 'LT-2', price: 16.9 }]
const order = (n: number, o: Partial<OrderSpec> = {}) => { const g = GOODS[n % 4]; return shopOrder(n, { lines: [{ ...g, qty: 1 + n % 3 }], ship: { price: 4.9 }, at: day(12 - (n - 1001) * 0.7), sent: day(11 - (n - 1001) * 0.7), bill: adr(n), email: `kunde${n}@beispiel.example`, ...o } as OrderSpec) }
shopify.orders = [
  ...Array.from({ length: 8 }, (_, i) => order(1001 + i)),
  order(1009, { bill: adr(2, { name: 'Marie Modèle', address1: '8 rue des Lilas', zip: '75011', city: 'Paris', countryCodeV2: 'FR' }), lines: [{ ...GOODS[0], qty: 2 }], ship: { price: 9.9 }, rate: 20 }),
  order(1010, { bill: null, lines: [{ ...GOODS[1], qty: 6 }] }), order(1011, { sent: null }), order(1012, { sent: null }), order(1013, { test: true }),
]
shopify.variants = GOODS.map((g, i) => ({ id: `gid://shopify/ProductVariant/${i + 1}`, sku: g.sku, barcode: null, price: g.price.toFixed(2), taxable: true, title: 'Default Title', inventoryQuantity: 20 + i, product: { title: g.name, status: 'ACTIVE' } }))
const person = (n: number) => { const [name, addressLine1, postalCode, city] = WHO[(n + 2) % WHO.length]; return { buyer: { buyerName: name }, to: { name, addressLine1, postalCode, city } } }
amazon.orders = [1, 2, 3, 4].map((n) => amazonOrder(n, { items: [{ ...GOODS[n % 4], qty: 1, rate: undefined }], at: day(9 - n), updated: day(8 - n), shipped: day(8 - n), ...person(n) })).concat([amazonOrder(5, { items: [{ ...GOODS[1], qty: 1, rate: undefined }], at: day(3), updated: day(2), shipped: day(2), from: 'PL', fba: true, ...person(5) })])
gambio.orders = [gambioOrder(501, 6, 3, { sent: 4 }), gambioOrder(502, 5, 2), gambioOrder(503, 4, 0), gambioOrder(504, 3, 3, { net: true, sent: 2 })]
if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify({ gambio: { address: gambio.url, secret: gambio.token }, shopify: { address: `https://admin.shopify.com/store/${shopify.shop}`, id: shopify.id, secret: shopify.secret }, amazon: { id: amazon.id, secret: amazon.secret, refresh: amazon.refresh } }))
createServer((q, a) => {
  const u = new URL(q.url!, 'http://127.0.0.1'), g = u.searchParams, now = new Date().toISOString(), n = Number(g.get('ship') ?? g.get('refund') ?? g.get('cancel'))
  if (q.method === 'POST' && u.pathname === '/shopify') {
    for (const k of ['hide', 'mode', 'down']) if (g.has(k)) (shopify as unknown as Record<string, unknown>)[k] = k === 'mode' ? g.get(k) : k === 'down' ? Number(g.get(k)) : g.get(k) === 'true'
    if (n) { const i = shopify.orders.findIndex((o) => o.name === `#${n}`); shopify.orders[i] = order(n, { updated: now, sent: now, ...(g.has('refund') ? { refunds: [{ amount: GOODS[n % 4].price, lines: { 0: 1 }, at: now }] } : {}), ...(g.has('cancel') ? { cancelled: now } : {}) } as Partial<OrderSpec>) }
  }
  const shop = web[u.pathname.slice(1) as keyof typeof web], path = g.get('datei')
  if (q.method === 'POST' && shop && path) shop.file = { name: basename(path), text: readFileSync(path, 'utf8') }
  if (q.method === 'POST' && u.pathname === '/amazon') {
    if (g.has('names')) amazon.roles.names = g.get('names') === 'true'
    if (g.has('vcs')) amazon.vcs = g.get('vcs') === 'true'
    if (g.has('renew')) amazon.secret = `amzn1.oa2-cs.v1.${n}`
    if (g.has('refund')) amazon.refunds.push({ order: amazon.orders[n - 1].orderId, id: `R${n}`, at: now, amount: 10, tax: 1.9, sku: GOODS[n % 4].sku, qty: 1 })
  }
  a.end(JSON.stringify({ shopify: shopify.calls.slice(-6), amazon: amazon.calls.slice(-6), invoices: amazon.invoices.map((i) => [i.order, i.number, i.type]) }))
}).listen(5189, '127.0.0.1')
console.log('Shops bereit: Shopify 5190, Amazon 5191, Gambio 5192, xt:Commerce 5193, modified 5197, osCommerce 5199, Steuerung 5189')
