/** Shopify über die GraphQL Admin API. Der Nutzer legt in seinem Dev Dashboard eine eigene App an, das Programm liest nur. */
import { setTimeout as sleep } from 'node:timers/promises'
import type { Fetch } from '../cloud/store.ts'
import { dec, m2, plain, r2 } from '../core/calc.ts'
import { AppError } from '../core/errors.ts'
import { dayOf, settle, SHOPIFY_SCOPES, sumOf, type ShopLine, type ShopOrder, type ShopParty, type ShopRefund } from './order.ts'

export const SHOPIFY_VERSION = '2026-10'
export interface ShopifyAccess { shop: string; id: string; secret: string }

/** Liest den Namen des Shops aus dem, was der Nutzer zur Hand hat: Adresse der Verwaltung, myshopify-Adresse oder nur der Name. */
export function shopHandle(v: string): string {
  const s = v.trim().toLowerCase(), m = /admin\.shopify\.com\/store\/([a-z0-9][a-z0-9-]*)/.exec(s) ?? /^(?:https?:\/\/)?([a-z0-9][a-z0-9-]*)\.myshopify\.com(?:\/|$)/.exec(s) ?? /^([a-z0-9][a-z0-9-]*)$/.exec(s)
  if (!m) throw new AppError('shop_address')
  return m[1]
}

interface Money { shopMoney: { amount: string; currencyCode: string }; presentmentMoney?: { amount: string; currencyCode: string } }
interface Tax { ratePercentage: number | null; priceSet: Money }
interface Conn<T> { nodes: T[]; pageInfo?: { hasNextPage: boolean; endCursor: string | null } }
interface Item { id: string; name: string; sku: string | null; quantity: number; currentQuantity: number; originalTotalSet: Money; discountAllocations: { allocatedAmountSet: Money }[]; taxLines: Tax[]; variant?: { barcode: string | null } | null }
interface Ship { id: string | null; title: string; isRemoved: boolean; currentDiscountedPriceSet: Money; discountedPriceSet: Money; taxLines: Tax[] }
interface Address { name: string | null; company: string | null; address1: string | null; address2: string | null; zip: string | null; city: string | null; countryCodeV2: string | null; phone: string | null }
interface Order {
  id: string; name: string; processedAt: string; updatedAt: string; cancelledAt: string | null; test: boolean; taxesIncluded: boolean; displayFinancialStatus: string | null; displayFulfillmentStatus: string; email: string | null; poNumber: string | null
  currentTotalPriceSet: Money; totalPriceSet: Money; totalReceivedSet: Money; totalRefundedSet: Money; billingAddress: Address | null; shippingAddress: Address | null
  purchasingEntity?: { company?: { name: string }; location?: { name: string; taxSettings?: { taxRegistrationId: string | null } } } | null; customer?: { taxSettings?: { taxId: string | null } | null } | null
  lineItems: Conn<Item>; shippingLines: Conn<Ship>; fulfillments: { createdAt: string; status: string }[]; transactions: { kind: string; status: string; processedAt: string | null; formattedGateway: string | null }[]
}
interface Refund { id: string; createdAt: string | null; processedAt: string; totalRefundedSet: Money; refundLineItems: Conn<{ quantity: number; restockType: string; lineItem: { id: string } }>; refundShippingLines: Conn<{ shippingLine: { id: string | null }; subtotalAmountSet: Money; taxAmountSet: Money }> }
interface Variants { shop: { taxesIncluded: boolean }; productVariants: Conn<{ sku: string | null; barcode: string | null; price: string; taxable: boolean; title: string; inventoryQuantity: number | null; product: { title: string; status: string } }> }
interface GqlError { message: string; extensions?: { code?: string } }
interface Reply<T> { data?: T | null; errors?: GqlError[] | string; extensions?: { cost?: { requestedQueryCost: number; throttleStatus?: { currentlyAvailable: number; restoreRate: number } } } }

const M = '{shopMoney{amount currencyCode}}', ADDR = '{name company address1 address2 zip city countryCodeV2 phone}', TAX = `taxLines{ratePercentage priceSet${M}}`
const items = (products: boolean) => `{pageInfo{hasNextPage endCursor}nodes{id name sku quantity currentQuantity originalTotalSet${M} discountAllocations{allocatedAmountSet${M}} ${TAX}${products ? ' variant{barcode}' : ''}}}`
const ORDERS = (scope: string[]) => `query Orders($n:Int!,$i:Int!,$after:String,$q:String!){orders(first:$n,after:$after,sortKey:UPDATED_AT,query:$q){pageInfo{hasNextPage endCursor}nodes{
id name processedAt updatedAt cancelledAt test taxesIncluded displayFinancialStatus displayFulfillmentStatus email poNumber
currentTotalPriceSet{shopMoney{amount currencyCode}presentmentMoney{amount currencyCode}} totalPriceSet${M} totalReceivedSet${M} totalRefundedSet${M}
billingAddress${ADDR} shippingAddress${ADDR}
${scope.includes('read_customers') ? 'purchasingEntity{... on PurchasingCompany{company{name}location{name taxSettings{taxRegistrationId}}}} customer{taxSettings{taxId}}' : ''}
lineItems(first:$i)${items(scope.includes('read_products'))}
shippingLines(first:5){nodes{id title isRemoved currentDiscountedPriceSet${M} discountedPriceSet${M} ${TAX}}}
fulfillments(first:10){createdAt status} transactions(first:20){kind status processedAt formattedGateway}
}}}`
const MORE = (scope: string[]) => `query Lines($id:ID!,$i:Int!,$after:String){order(id:$id){lineItems(first:$i,after:$after)${items(scope.includes('read_products'))}}}`
const REFUNDS = `query Refunds($id:ID!,$n:Int!,$i:Int!){order(id:$id){refunds(first:$n){id createdAt processedAt totalRefundedSet${M} refundLineItems(first:$i){nodes{quantity restockType lineItem{id}}} refundShippingLines(first:3){nodes{shippingLine{id}subtotalAmountSet${M}taxAmountSet${M}}}}}}`
const VARIANTS = 'query Variants($n:Int!,$after:String){shop{taxesIncluded}productVariants(first:$n,after:$after){pageInfo{hasNextPage endCursor}nodes{sku barcode price taxable title inventoryQuantity product{title status}}}}'

const amount = (m: Money) => dec(m.shopMoney.amount), short = (id: string | null) => id?.split('/').pop()?.split('?')[0] ?? ''
const address = (a: Address | null): ShopParty | undefined => a ? { name: a.name ?? undefined, company: a.company ?? undefined, street: a.address1 ?? undefined, street2: a.address2 ?? undefined, zip: a.zip ?? undefined, city: a.city ?? undefined, country: a.countryCodeV2 ?? undefined, phone: a.phone ?? undefined } : undefined
const rateOf = (t: Tax[]) => plain(t.reduce((s, x) => s.plus(String(x.ratePercentage ?? 0)), dec(0)))
/** Zeilen einer Bestellung: `now` nach Rückgaben und Änderungen, sonst wie bestellt */
function linesOf(o: Order, list: Item[], now: boolean): ShopLine[] {
  const out: ShopLine[] = list.flatMap((l) => {
    const qty = now ? l.currentQuantity : l.quantity
    if (!qty) return []
    const off = l.discountAllocations.reduce((s, d) => s.plus(amount(d.allocatedAmountSet)), dec(0)), net = amount(l.originalTotalSet).minus(off), full = o.taxesIncluded ? net : l.taxLines.reduce((s, t) => s.plus(amount(t.priceSet)), net), part = dec(qty).div(l.quantity)
    return [{ ref: short(l.id), kind: 'item' as const, name: l.name, ...(l.sku ? { sku: l.sku } : {}), ...(l.variant?.barcode ? { gtin: l.variant.barcode } : {}), qty: String(qty), gross: m2(r2(full.times(part))), rate: rateOf(l.taxLines), ...(off.gt(0) ? { off: m2(r2(off.times(part))) } : {}) }]
  })
  for (const s of o.shippingLines.nodes) {
    const was = amount(s.discountedPriceSet), is = now ? amount(s.currentDiscountedPriceSet) : was
    if (s.isRemoved && now || is.lte(0)) continue
    const part = was.gt(0) ? is.div(was) : dec(1), gross = r2(o.taxesIncluded ? is : s.taxLines.reduce((x, t) => x.plus(amount(t.priceSet).times(part)), is)), base = { kind: 'ship' as const, name: s.title ? `Versand: ${s.title}` : 'Versand', qty: '1' }
    const taxed = s.taxLines.filter((t) => t.ratePercentage)
    // Bei gemischten Warenkörben teilt Shopify den Versand nach Steuersätzen auf.
    if (new Set(taxed.map((t) => t.ratePercentage)).size < 2) { out.push({ ref: short(s.id) || 'ship', ...base, gross: m2(gross), rate: taxed.length ? String(plain(dec(String(taxed[0].ratePercentage)))) : '0' }); continue }
    let left = gross
    taxed.forEach((t, i) => { const r = dec(String(t.ratePercentage)), g = i === taxed.length - 1 ? left : r2(amount(t.priceSet).times(part).times(r.plus(100)).div(r)); left = left.minus(g); out.push({ ref: `${short(s.id) || 'ship'}-${plain(r)}`, ...base, gross: m2(g), rate: plain(r) }) })
  }
  return out
}
export function readOrder(o: Order, refunds: Refund[] = []): ShopOrder {
  const now = linesOf(o, o.lineItems.nodes, true), total = m2(amount(o.currentTotalPriceSet)), a = settle(now, total), fits = sumOf(a).eq(total)
  // Die Rechnung soll nennen, was der Kunde bezahlt hat. Steckt die Erstattung schon in den heutigen Mengen, ist sie erledigt. Passt das nicht zum Geld, etwa bei einem Preisnachlass
  // oder einbehaltenen Gebühren, zählt die Bestellung, wie sie war, und die Erstattung wird zur Korrektur.
  const got = amount(o.totalReceivedSet), back = amount(o.totalRefundedSet), was = m2(amount(o.totalPriceSet)), b = settle(linesOf(o, o.lineItems.nodes, false), was), whole = sumOf(b).eq(was)
  const inside = fits && got.minus(back).eq(total), apart = back.gt(0) && !inside && fits && got.eq(total), old = !inside && !apart && whole && (!fits || (back.gt(0) && (got.eq(was) || dec(was).minus(total).lt(back))))
  const pays = o.transactions.filter((t) => t.status === 'SUCCESS' && (t.kind === 'SALE' || t.kind === 'CAPTURE')), sent = o.fulfillments.filter((f) => f.status === 'SUCCESS').map((f) => f.createdAt).sort().pop()
  const paid = ['PAID', 'PARTIALLY_REFUNDED', 'REFUNDED'].includes(o.displayFinancialStatus ?? '') && pays.length > 0, shown = o.currentTotalPriceSet.presentmentMoney, firm = o.purchasingEntity?.company?.name, bill = address(o.billingAddress), ship = address(o.shippingAddress)
  return {
    shop: 'shopify', ref: short(o.id), number: o.name, date: dayOf(o.processedAt), currency: o.currentTotalPriceSet.shopMoney.currencyCode, gross: old ? was : total, lines: old ? b : a,
    ...(bill || firm ? { bill: { ...(bill ?? ship), ...(firm ? { company: firm } : {}) } } : {}), ...(ship ? { ship } : {}), ...(o.email ? { email: o.email } : {}), ...(o.poNumber ? { po: o.poNumber } : {}),
    ...((v) => (v ? { vatId: v } : {}))(o.purchasingEntity?.location?.taxSettings?.taxRegistrationId || o.customer?.taxSettings?.taxId),
    ...(o.displayFulfillmentStatus === 'FULFILLED' ? { sent: dayOf(sent ?? o.updatedAt) } : {}), ...(o.cancelledAt ? { cancelled: true } : {}), ...(o.test ? { test: true } : {}),
    ...(paid ? { paid: { on: dayOf(pays.map((t) => t.processedAt ?? o.processedAt).sort().pop()!), by: [...new Set(pays.map((t) => t.formattedGateway).filter(Boolean))].join(' und ') || 'Shopify' } } : {}),
    ...(shown && shown.currencyCode !== o.currentTotalPriceSet.shopMoney.currencyCode ? { paidAs: `${m2(dec(shown.amount)).replace('.', ',')} ${shown.currencyCode}` } : {}),
    refunds: refunds.filter((r) => amount(r.totalRefundedSet).gt(0)).map((r): ShopRefund => ({
      ref: short(r.id), at: dayOf(r.createdAt ?? r.processedAt), gross: m2(amount(r.totalRefundedSet)), lines: r.refundLineItems.nodes.filter((l) => l.quantity > 0).map((l) => ({ ref: short(l.lineItem.id), qty: String(l.quantity) })),
      ...(r.refundLineItems.nodes.some((l) => l.restockType !== 'NO_RESTOCK') ? { restock: true } : {}), ...(old || apart ? {} : { in: true }),
    })),
  }
}

export interface ShopifyVariant { sku: string; gtin: string; name: string; price: string; gross: boolean; taxable: boolean; stock: string }
export class Shopify {
  access: ShopifyAccess
  private fetch: Fetch
  private url: string
  /** Pause vor einem neuen Versuch, im Test kürzer */ private beat: number
  private token?: { value: string; until: number }
  scope: string[] = []
  constructor(access: ShopifyAccess, fetch: Fetch, url?: string) { this.access = access; this.fetch = fetch; this.url = url ?? `https://${access.shop}.myshopify.com`; this.beat = url ? 10 : 1000 }

  private async send(path: string, headers: Record<string, string>, body: string): Promise<Response> {
    for (let n = 0; ; n++) {
      const r = await this.fetch(this.url + path, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30_000), headers: { accept: 'application/json', ...headers }, body }).catch(() => undefined)
      if (r && r.status !== 429 && r.status < 500) return r
      if (n >= 3) throw new AppError('shop_offline', 'Shopify')
      await sleep(this.beat * 2 ** n)
    }
  }
  private async login(): Promise<string> {
    const { id, secret } = this.access, r = await this.send('/admin/oauth/access_token', { 'content-type': 'application/x-www-form-urlencoded' }, new URLSearchParams({ grant_type: 'client_credentials', client_id: id, client_secret: secret }).toString())
    const text = await r.text(), j = ((): { access_token?: string; scope?: string; expires_in?: number; error?: string } => { try { return JSON.parse(text) } catch { return {} } })()
    if (!j.access_token) {
      if (/shop_not_permitted/.test(text)) throw new AppError('shop_org')
      if (/app_not_installed/.test(text)) throw new AppError('shop_install')
      if (r.status === 404 && !j.error) throw new AppError('shop_address')
      if (r.status === 402 || r.status === 423) throw new AppError('shop_closed')
      throw new AppError('shop_keys', 'Shopify')
    }
    this.scope = (j.scope ?? '').split(/[,\s]+/).filter(Boolean)
    // Wer schreiben darf, darf auch lesen.
    for (const s of [...this.scope]) if (s.startsWith('write_')) this.scope.push(`read_${s.slice(6)}`)
    this.token = { value: j.access_token, until: Date.now() + Math.max(60, (j.expires_in ?? 86_399) - 300) * 1000 }
    return j.access_token
  }
  /** Stellt eine Frage. Ist sie Shopify zu groß, wird sie mit kleineren Seiten wiederholt. */
  private async ask<T>(query: string, vars: Record<string, unknown>): Promise<{ data: T; blind: boolean }> {
    let v = { ...vars }
    for (let n = 0, again = false; ; n++) {
      const token = this.token && this.token.until > Date.now() ? this.token.value : await this.login()
      const r = await this.send(`/admin/api/${SHOPIFY_VERSION}/graphql.json`, { 'content-type': 'application/json', 'x-shopify-access-token': token }, JSON.stringify({ query, variables: v }))
      if (r.status === 401 && !again) { this.token = undefined; again = true; continue }
      if (r.status === 402 || r.status === 423) throw new AppError('shop_closed')
      if (!r.ok) throw r.status === 401 || r.status === 403 ? new AppError('shop_keys', 'Shopify') : new AppError('shop_reply', `Shopify, HTTP ${r.status}`)
      const j = await r.json().catch(() => { throw new AppError('shop_reply', 'Shopify') }) as Reply<T>, errors: GqlError[] = typeof j.errors === 'string' ? [{ message: j.errors }] : j.errors ?? [], code = (c: string) => errors.some((e) => e.extensions?.code === c)
      if (code('THROTTLED') && n < 12) { const c = j.extensions?.cost, t = c?.throttleStatus; await sleep(Math.max(this.beat, t ? (c.requestedQueryCost - t.currentlyAvailable) / t.restoreRate * this.beat : 0)); continue }
      if ((code('MAX_COST_EXCEEDED') || code('INTERNAL_SERVER_ERROR')) && Number(v.n ?? v.i) > 1) { v = Number(v.i) > 5 ? { ...v, i: Math.max(5, Math.ceil(Number(v.i) / 2)) } : { ...v, ...(v.n ? { n: Math.ceil(Number(v.n) / 2) } : { i: Math.ceil(Number(v.i) / 2) }) }; continue }
      const hidden = errors.some((e) => /not approved/i.test(e.message)), data = j.data && Object.values(j.data).some((x) => x !== null) ? j.data : undefined
      if (data && (!errors.length || errors.every((e) => e.extensions?.code === 'ACCESS_DENIED' || /not approved/i.test(e.message)))) return { data, blind: hidden }
      if (hidden) throw new AppError('shop_private')
      if (code('ACCESS_DENIED')) throw new AppError('shop_scope', SHOPIFY_SCOPES.filter((s) => !this.scope.includes(s)).join(', ') || SHOPIFY_SCOPES[0])
      throw new AppError('shop_reply', `Shopify: ${errors[0]?.message ?? ''}`.slice(0, 200))
    }
  }
  /** Prüft den Zugang und nennt den Shop beim Namen. */
  async connect(): Promise<{ name: string; missing: string[]; blind: boolean }> {
    await this.login()
    if (!this.scope.includes('read_orders')) throw new AppError('shop_scope', SHOPIFY_SCOPES.filter((s) => !this.scope.includes(s)).join(', '))
    const { data } = await this.ask<{ shop: { name: string; currencyCode: string } }>('query Shop{shop{name currencyCode}}', {})
    const { blind } = await this.ask<{ orders: Conn<unknown> }>(`query Probe($n:Int!){orders(first:$n){nodes{id email billingAddress${ADDR}}}}`, { n: 1 })
    return { name: data.shop.name, missing: SHOPIFY_SCOPES.filter((s) => !this.scope.includes(s)), blind }
  }
  /** Alle Bestellungen, die sich seit `since` geändert haben, älteste zuerst */
  async *orders(since: string, from: string): AsyncGenerator<{ orders: ShopOrder[]; until: string; blind: boolean }> {
    if (!this.token) await this.login()
    const q = `updated_at:>='${since}' created_at:>='${from}'`
    for (let after: string | null = null; ;) {
      const page: { data: { orders: Conn<Order> }; blind: boolean } = await this.ask<{ orders: Conn<Order> }>(ORDERS(this.scope), { n: 10, i: 30, after, q }), blind = page.blind, orders: ShopOrder[] = []
      const nodes: Order[] = page.data.orders.nodes, pageInfo: Conn<Order>['pageInfo'] = page.data.orders.pageInfo
      for (const o of nodes) {
        for (let p = o.lineItems.pageInfo; p?.hasNextPage;) { const m = (await this.ask<{ order: { lineItems: Conn<Item> } }>(MORE(this.scope), { id: o.id, i: 100, after: p.endCursor })).data.order.lineItems; o.lineItems.nodes.push(...m.nodes); p = m.pageInfo }
        orders.push(readOrder(o, amount(o.totalRefundedSet).gt(0) ? await this.refunds(o) : []))
      }
      yield { orders, until: nodes.at(-1)?.updatedAt ?? since, blind }
      if (!pageInfo?.hasNextPage) return
      after = pageInfo.endCursor
    }
  }
  private async refunds(o: Order): Promise<Refund[]> {
    const get = async (n: number, i: number) => (await this.ask<{ order: { refunds: Refund[] } }>(REFUNDS, { id: o.id, n, i })).data.order.refunds, sum = (l: Refund[]) => l.reduce((s, r) => s.plus(amount(r.totalRefundedSet)), dec(0)), list = await get(10, 50)
    // Shopify gibt so viele Erstattungen heraus, wie gefragt sind, und sagt nicht, ob es mehr gibt. Das verrät erst die Summe.
    return list.length >= 10 && sum(list).lt(amount(o.totalRefundedSet)) ? get(100, 5) : list
  }
  /** Artikel des Shops, eine Zeile je Variante */
  async variants(): Promise<ShopifyVariant[]> {
    if (!this.token) await this.login()
    if (!this.scope.includes('read_products')) throw new AppError('shop_scope', 'read_products')
    const out: ShopifyVariant[] = []
    for (let after: string | null = null; ;) {
      const data: Variants = (await this.ask<Variants>(VARIANTS, { n: 100, after })).data, pageInfo: Conn<unknown>['pageInfo'] = data.productVariants.pageInfo
      for (const v of data.productVariants.nodes) if (v.product.status !== 'ARCHIVED') out.push({ sku: v.sku ?? '', gtin: v.barcode ?? '', name: v.title && v.title !== 'Default Title' ? `${v.product.title} - ${v.title}` : v.product.title, price: v.price, gross: data.shop.taxesIncluded, taxable: v.taxable, stock: v.inventoryQuantity === null ? '' : String(v.inventoryQuantity) })
      if (!pageInfo?.hasNextPage) return out
      after = pageInfo.endCursor
    }
  }
}
