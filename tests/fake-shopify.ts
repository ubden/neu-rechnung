/** Nachgebauter Shopify-Shop auf diesem Rechner. Liest die GraphQL-Fragen wirklich und kennt nur Felder, die es dort gibt. */
import { randomBytes } from 'node:crypto'
import { createServer, type IncomingMessage } from 'node:http'
import type { AddressInfo } from 'node:net'
import { PATIENT } from './fake-http.ts'

type Any = any
interface Sel { name: string; args: Record<string, unknown>; sel?: Sel[]; on?: string }
/** Felder der Admin API 2026-10, soweit sie das Programm braucht. "*" ist eine Liste mit Seiten, "[" eine einfache Liste. */
const TYPES: Record<string, string> = {
  QueryRoot: 'shop:Shop orders:*Order order:Order productVariants:*ProductVariant', Shop: 'name currencyCode taxesIncluded',
  Order: 'id name processedAt createdAt updatedAt cancelledAt test taxesIncluded displayFinancialStatus displayFulfillmentStatus email poNumber currentTotalPriceSet:MoneyBag totalPriceSet:MoneyBag totalReceivedSet:MoneyBag totalRefundedSet:MoneyBag billingAddress:MailingAddress shippingAddress:MailingAddress purchasingEntity:PurchasingEntity customer:Customer lineItems:*LineItem shippingLines:*ShippingLine fulfillments:[Fulfillment transactions:[OrderTransaction refunds:[Refund',
  MoneyBag: 'shopMoney:MoneyV2 presentmentMoney:MoneyV2', MoneyV2: 'amount currencyCode', MailingAddress: 'name company address1 address2 zip city countryCodeV2 phone', TaxLine: 'title rate ratePercentage priceSet:MoneyBag',
  PurchasingEntity: 'company:Company location:CompanyLocation', Company: 'name', CompanyLocation: 'name taxSettings:CompanyLocationTaxSettings', CompanyLocationTaxSettings: 'taxRegistrationId', Customer: 'id taxSettings:TaxSettings', TaxSettings: 'taxId',
  LineItem: 'id name sku quantity currentQuantity originalTotalSet:MoneyBag discountAllocations:[DiscountAllocation taxLines:[TaxLine variant:ProductVariant', DiscountAllocation: 'allocatedAmountSet:MoneyBag',
  ShippingLine: 'id title isRemoved currentDiscountedPriceSet:MoneyBag discountedPriceSet:MoneyBag originalPriceSet:MoneyBag taxLines:[TaxLine', Fulfillment: 'id createdAt status', OrderTransaction: 'id kind status processedAt formattedGateway',
  Refund: 'id createdAt processedAt totalRefundedSet:MoneyBag refundLineItems:*RefundLineItem refundShippingLines:*RefundShippingLine', RefundLineItem: 'id quantity restockType lineItem:LineItem', RefundShippingLine: 'id shippingLine:ShippingLine subtotalAmountSet:MoneyBag taxAmountSet:MoneyBag',
  ProductVariant: 'id sku barcode price taxable title inventoryQuantity product:Product', Product: 'title status',
}
/** Liste ohne Seiten oder mit Seiten braucht `first`. */
const PRIVATE = ['email', 'billingAddress', 'shippingAddress', 'customer', 'purchasingEntity']
function parse(q: string, vars: Record<string, unknown>): Sel[] {
  const t = q.match(/"[^"]*"|\.\.\.|[A-Za-z_]\w*|-?\d+(?:\.\d+)?|[{}():$!]/g)!, p = { i: t.indexOf('{') }
  const set = (): Sel[] => {
    const out: Sel[] = []; p.i++
    while (t[p.i] !== '}') {
      if (t[p.i] === '...') { const on = t[p.i + 2]; p.i += 3; out.push({ name: '...', args: {}, on, sel: set() }); continue }
      const s: Sel = { name: t[p.i++], args: {} }
      if (t[p.i] === '(') { p.i++; while (t[p.i] !== ')') { const k = t[p.i++]; p.i++; const v = t[p.i++]; s.args[k] = v === '$' ? vars[t[p.i++]] : /^"/.test(v) ? v.slice(1, -1) : /^-?\d/.test(v) ? Number(v) : v } p.i++ }
      if (t[p.i] === '{') s.sel = set()
      out.push(s)
    }
    p.i++; return out
  }
  return set()
}
export interface FakeOrder { updatedAt: string; createdAt: string; [k: string]: Any }
export interface FakeShopify {
  url: string; shop: string; id: string; secret: string; scope: string[]; orders: FakeOrder[]; variants: Any[]; calls: string[]; included: boolean
  /** Kundendaten noch nicht freigegeben */ hide: boolean; /** So viele Antworten lang ist der Shop gebremst */ slow: number; /** Höchstens so viele Bestellungen je Seite */ most: number; /** So viele Antworten fallen aus */ down: number; /** Zugang läuft ab */ expire(): void
  mode: 'ok' | 'org' | 'uninstalled' | 'closed'; stop(): Promise<void>
}
export async function fakeShopify(port = 0): Promise<FakeShopify> {
  let token = ''
  const read = async (q: IncomingMessage) => { const b: Buffer[] = []; for await (const c of q) b.push(c as Buffer); return Buffer.concat(b).toString() }
  const fake: FakeShopify = { url: '', shop: 'teststube', id: randomBytes(16).toString('hex'), secret: `shpss_${randomBytes(16).toString('hex')}`, scope: ['read_orders', 'read_products', 'read_customers'], orders: [], variants: [], calls: [], included: true, hide: false, slow: 0, most: 50, down: 0, expire: () => { token = 'abgelaufen' }, mode: 'ok', stop: () => new Promise((ok) => { server.closeAllConnections(); server.close(() => ok()) }) }
  const errors: Any[] = []
  const pick = (type: string, obj: Any, sel: Sel[]): Any => {
    if (obj === null || obj === undefined) return null
    const fields = Object.fromEntries(TYPES[type].split(' ').map((f) => f.split(':') as [string, string?])), out: Any = {}
    for (const s of sel) {
      if (s.name === '...') { Object.assign(out, pick(type, obj, s.sel!)); continue }
      if (!(s.name in fields)) throw new Error(`Field '${s.name}' doesn't exist on type '${type}'`)
      const kind = fields[s.name], inner = kind?.replace(/^[*[]/, '')
      if (!!inner !== !!s.sel) throw new Error(`Field '${s.name}' ${inner ? 'must' : "can't"} have a selection of subfields`)
      if ((s.name === 'customer' || s.name === 'purchasingEntity') && !fake.scope.includes('read_customers') || s.name === 'variant' && !fake.scope.includes('read_products')) { errors.push({ message: `Access denied for ${s.name} field.`, extensions: { code: 'ACCESS_DENIED' } }); out[s.name] = null; continue }
      if (type === 'Order' && fake.hide && PRIVATE.includes(s.name)) { errors.push({ message: `This app is not approved to use the ${s.name} field. See https://shopify.dev/docs/apps/launch/protected-customer-data for more details.` }); out[s.name] = null; continue }
      const v = obj[s.name]
      if (kind?.startsWith('*')) {
        const first = Number(s.args.first), at = s.args.after ? Number(String(s.args.after).slice(1)) : 0, list = (v ?? []) as Any[]
        if (!first) throw new Error(`you must provide one of first or last on ${s.name}`)
        const nodes = s.sel!.find((x) => x.name === 'nodes'), info = s.sel!.find((x) => x.name === 'pageInfo')
        for (const x of s.sel!) if (!['nodes', 'pageInfo'].includes(x.name)) throw new Error(`Field '${x.name}' doesn't exist on connection`)
        out[s.name] = { ...(nodes ? { nodes: list.slice(at, at + first).map((x) => pick(inner!, x, nodes.sel!)) } : {}), ...(info ? { pageInfo: { hasNextPage: at + first < list.length, endCursor: `c${Math.min(at + first, list.length)}` } } : {}) }
      } else out[s.name] = kind?.startsWith('[') ? ((v ?? []) as Any[]).slice(0, Number(s.args.first ?? 250)).map((x) => pick(inner!, x, s.sel!)) : s.sel ? pick(inner!, v, s.sel) : v ?? null
    }
    return out
  }
  const server = createServer(PATIENT, async (q, r) => {
    const body = await read(q), send = (s: number, b: unknown, type = 'application/json') => { r.statusCode = s; r.setHeader('content-type', type); r.end(typeof b === 'string' ? b : JSON.stringify(b)) }
    if (fake.down > 0) { fake.down--; return send(503, '') }
    if (fake.mode === 'closed') return send(402, '')
    if (q.url === '/admin/oauth/access_token') {
      fake.calls.push('token')
      const f = new URLSearchParams(body)
      if (fake.mode === 'org') return send(400, '<html>Oauth error shop_not_permitted: Client credentials cannot be performed on this shop.</html>', 'text/html')
      if (fake.mode === 'uninstalled') return send(400, { error: 'app_not_installed' })
      if (f.get('grant_type') !== 'client_credentials' || f.get('client_id') !== fake.id || f.get('client_secret') !== fake.secret) return send(400, { error: 'application_cannot_be_found' })
      token = `shpat_${randomBytes(16).toString('hex')}`
      return send(200, { access_token: token, scope: fake.scope.join(','), expires_in: 86399 })
    }
    if (q.url !== '/admin/api/2026-10/graphql.json') return send(404, { errors: 'Not Found' })
    if (q.headers['x-shopify-access-token'] !== token) { fake.calls.push('401'); return send(401, { errors: '[API] Invalid API key or access token (unrecognized login or wrong password)' }) }
    const { query, variables } = JSON.parse(body) as { query: string; variables: Record<string, unknown> }
    fake.calls.push(/query (\w+)/.exec(query)?.[1] ?? '?')
    const cost = { requestedQueryCost: 300, actualQueryCost: null, throttleStatus: { maximumAvailable: 2000, currentlyAvailable: 100, restoreRate: 100 } }
    if (fake.slow > 0) { fake.slow--; return send(200, { errors: [{ message: 'Throttled', extensions: { code: 'THROTTLED' } }], extensions: { cost } }) }
    if (/\borders\(/.test(query) && !fake.scope.includes('read_orders')) return send(200, { data: null, errors: [{ message: 'Access denied for orders field.', extensions: { code: 'ACCESS_DENIED' } }] })
    errors.length = 0
    try {
      const sel = parse(query, variables), first = Number(sel.find((x) => x.name === 'orders')?.args.first ?? 0)
      if (first > fake.most) return send(200, { errors: [{ message: 'Query cost is 1412, which exceeds the single query max cost limit (1000).', extensions: { code: 'MAX_COST_EXCEEDED', cost: 1412, maxCost: 1000 } }] })
      const f = String(sel.find((x) => x.name === 'orders')?.args.query ?? ''), since = /updated_at:>='([^']+)'/.exec(f)?.[1] ?? '', from = /created_at:>='([^']+)'/.exec(f)?.[1] ?? '', later = (a: string, b: string) => !b || Date.parse(a) >= Date.parse(b)
      const root = { shop: { name: 'Teststube Keramik', currencyCode: 'EUR', taxesIncluded: fake.included }, orders: fake.orders.filter((o) => later(o.updatedAt, since) && later(o.createdAt, from)).sort((a, b) => a.updatedAt.localeCompare(b.updatedAt)), order: fake.orders.find((o) => o.id === sel[0].args.id), productVariants: fake.variants }
      const data = pick('QueryRoot', root, sel)
      send(200, { data, ...(errors.length ? { errors } : {}), extensions: { cost } })
    } catch (e) { send(200, { errors: [{ message: (e as Error).message, extensions: { code: 'undefinedField' } }] }) }
  })
  await new Promise<void>((ok) => { server.listen(port, '127.0.0.1', ok) })
  fake.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  return fake
}

const bag = (n: number, cur = 'EUR', shown?: [number, string]) => ({ shopMoney: { amount: n.toFixed(2).replace(/(\.\d)0$/, '$1'), currencyCode: cur }, presentmentMoney: { amount: (shown?.[0] ?? n).toFixed(2), currencyCode: shown?.[1] ?? cur } })
const cent = (n: number) => Math.round(n * 100 + Number.EPSILON) / 100
export interface OrderSpec {
  lines: { name: string; sku?: string; barcode?: string; qty: number; /** nach Rückgaben */ now?: number; price: number; off?: number; rate?: number }[]
  ship?: { title?: string; price: number; now?: number; tax?: [number, number][] }; at?: string; updated?: string; sent?: string | null; partial?: boolean; paid?: boolean; by?: string; included?: boolean
  bill?: Record<string, unknown> | null; to?: Record<string, unknown> | null; email?: string; vatId?: string; firm?: string; firmVat?: string; po?: string; cur?: string; shown?: [number, string]; cancelled?: string; test?: boolean; rate?: number; /** Eingegangenes Geld, wenn nicht der erste Gesamtbetrag */ got?: number
  /** `lines`: Menge je Zeile, `amount`: ausgezahlt, `keep`: Shopify ändert die Mengen und Summen nicht */ refunds?: { at?: string; amount: number; lines?: Record<number, number>; ship?: boolean; restock?: boolean; keep?: boolean }[]
}
const HOME = { name: 'Erika Beispiel', company: null, address1: 'Lindenallee 5', address2: null, zip: '50667', city: 'Köln', countryCodeV2: 'DE', phone: null }
/** Baut eine Bestellung, wie Shopify sie liefert. `n` ist die laufende Nummer. */
export function shopOrder(n: number, s: OrderSpec): FakeOrder {
  const inc = s.included ?? true, cur = s.cur ?? 'EUR', at = s.at ?? '2026-12-10T09:15:00Z', tax = (amount: number, rate: number) => cent(inc ? amount * rate / (100 + rate) : amount * rate / 100), taxLine = (amount: number, rate: number) => ({ title: 'USt', rate: rate / 100, ratePercentage: rate, priceSet: bag(tax(amount, rate), cur) })
  const std = s.rate ?? 19, items = s.lines.map((l, i) => { const rate = l.rate ?? std, full = cent(l.price * l.qty), net = cent(full - (l.off ?? 0)); return { l, rate, net, node: { id: `gid://shopify/LineItem/${n}0${i + 1}`, name: l.name, sku: l.sku ?? '', quantity: l.qty, currentQuantity: l.now ?? l.qty, originalTotalSet: bag(full, cur), discountAllocations: l.off ? [{ allocatedAmountSet: bag(l.off, cur) }] : [], taxLines: rate ? [taxLine(net, rate)] : [], variant: { barcode: l.barcode ?? null } } } })
  const gross = (net: number, rate: number) => (inc ? net : net + tax(net, rate)), sum = (now: boolean) => cent(items.reduce((t, x) => t + cent(gross(x.net, x.rate) * (now ? (x.l.now ?? x.l.qty) / x.l.qty : 1)), 0) + (s.ship ? ((v) => v + (inc ? 0 : (s.ship!.tax ?? [[std, v]]).reduce((a, [r, part]) => a + tax(part, r), 0)))(now ? s.ship.now ?? s.ship.price : s.ship.price) : 0))
  const refunds = (s.refunds ?? []).map((x, i) => ({ id: `gid://shopify/Refund/${n}9${i + 1}`, createdAt: x.at ?? '2026-12-18T10:00:00Z', processedAt: x.at ?? '2026-12-18T10:00:00Z', totalRefundedSet: bag(x.amount, cur), refundLineItems: Object.entries(x.lines ?? {}).map(([k, q]) => ({ quantity: q, restockType: x.restock ? 'RETURN' : 'NO_RESTOCK', lineItem: { id: items[Number(k)].node.id } })), refundShippingLines: x.ship ? [{ shippingLine: { id: `gid://shopify/ShippingLine/${n}8` }, subtotalAmountSet: bag(s.ship!.price, cur), taxAmountSet: bag(0, cur) }] : [] }))
  const total = sum(false), now = sum(true), paid = s.paid ?? true, back = refunds.reduce((t, x) => t + Number(x.totalRefundedSet.shopMoney.amount), 0), bill = s.bill === null ? null : { ...HOME, ...s.bill }, to = s.to === null ? null : { ...HOME, ...s.bill, ...s.to }
  return {
    id: `gid://shopify/Order/${n}`, name: `#${n}`, createdAt: at, processedAt: at, updatedAt: s.updated ?? at, cancelledAt: s.cancelled ?? null, test: !!s.test, taxesIncluded: inc, displayFinancialStatus: !paid ? 'PENDING' : back >= total ? 'REFUNDED' : back ? 'PARTIALLY_REFUNDED' : 'PAID', displayFulfillmentStatus: s.sent === null ? 'UNFULFILLED' : s.partial ? 'PARTIALLY_FULFILLED' : 'FULFILLED',
    email: s.email ?? 'erika@beispiel.example', poNumber: s.po ?? null, currentTotalPriceSet: bag(now, cur, s.shown), totalPriceSet: bag(total, cur, s.shown), totalReceivedSet: bag(paid ? s.got ?? total : 0, cur), totalRefundedSet: bag(back, cur), billingAddress: bill, shippingAddress: to,
    purchasingEntity: s.firm ? { company: { name: s.firm }, location: { name: s.firm, taxSettings: { taxRegistrationId: s.firmVat ?? null } } } : null, customer: { id: 'gid://shopify/Customer/1', taxSettings: { taxId: s.vatId ?? null } },
    lineItems: items.map((x) => x.node), shippingLines: s.ship ? [{ id: `gid://shopify/ShippingLine/${n}8`, title: s.ship.title ?? 'DHL Paket', isRemoved: false, originalPriceSet: bag(s.ship.price, cur), discountedPriceSet: bag(s.ship.price, cur), currentDiscountedPriceSet: bag(s.ship.now ?? s.ship.price, cur), taxLines: (s.ship.tax ?? (std ? [[std, s.ship.price] as [number, number]] : [])).map(([r, part]) => taxLine(part, r)) }] : [],
    fulfillments: s.sent === null ? [] : [{ id: 'gid://shopify/Fulfillment/1', createdAt: s.sent ?? '2026-12-11T14:00:00Z', status: 'SUCCESS' }], transactions: paid ? [{ id: 'gid://shopify/OrderTransaction/1', kind: 'SALE', status: 'SUCCESS', processedAt: at, formattedGateway: s.by ?? 'Shopify Payments' }] : [], refunds,
  }
}
