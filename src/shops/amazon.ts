/** Amazon über die Selling Partner API (Europa). Der Verkäufer gibt sich seine eigene private App frei. Gelesen werden Bestellungen und Erstattungen, hochgeladen nur eigene Rechnungen. */
import { gunzipSync } from 'node:zlib'
import { setTimeout as sleep } from 'node:timers/promises'
import type { Fetch } from '../cloud/store.ts'
import { dec, m2, plain } from '../core/calc.ts'
import { AppError } from '../core/errors.ts'
import { EU_RATES } from '../core/eu-rates.ts'
import { dayOf, settle, type ShopLine, type ShopOrder, type ShopParty, type ShopRefund } from './order.ts'

export interface AmazonAccess { id: string; secret: string; refresh: string }
/** Marktplätze in der EU. Verkäufe in Großbritannien und der Türkei laufen über andere Regeln und bleiben draußen. */
export const MARKETS: Record<string, string> = { A1PA6795UKMFR9: 'DE', A13V1IB3VIYZZH: 'FR', APJ6JRA9NG5V4: 'IT', A1RKKUPIHCS9HS: 'ES', A1805IZSGTT6HS: 'NL', A2NODRKZP88ZB9: 'SE', A1C3SOZRARQ6R3: 'PL', AMEN7PMS3EDWL: 'BE', A28R8C7NBKEWEA: 'IE' }

interface Money { amount: string | number; currencyCode: string }
interface Address { name?: string; companyName?: string; addressLine1?: string; addressLine2?: string; addressLine3?: string; city?: string; postalCode?: string; countryCode?: string; phone?: string }
interface Break { type: string; subtotal: Money; detailedBreakdowns?: { subtype?: string; value: Money }[] }
interface Item {
  orderItemId: string; quantityOrdered: number; product?: { title?: string; sellerSku?: string; price?: { unitPrice?: Money } }; proceeds?: { proceedsTotal?: Money; breakdowns?: Break[] }
  fulfillment?: { quantityFulfilled?: number; quantityUnfulfilled?: number }; tax?: { taxCollections?: { model?: string }[] }
}
export interface AmazonOrder {
  orderId: string; createdTime: string; lastUpdatedTime: string; programs?: string[]; associatedOrders?: { orderId?: string; associationType?: string }[]; salesChannel: { marketplaceId?: string }; buyer?: { buyerName?: string; buyerCompanyName?: string; buyerPurchaseOrderNumber?: string }; recipient?: { deliveryAddress?: Address }
  proceeds?: { grandTotal?: Money }; tax?: { taxRegistrations?: { entityType?: string; legalName?: string; taxRegistrationNumber?: string; taxRegistrationAddress?: Address }[] }; fulfillment?: { fulfillmentStatus: string; fulfilledBy?: string }
  packages?: { shipTime?: string; packageStatus?: { status?: string }; shipFromAddress?: Address }[]; orderItems: Item[]
}
interface Tx { transactionType?: string; description?: string; transactionId: string; transactionStatus?: string; postedDate: string; relatedIdentifiers?: { relatedIdentifierName?: string; relatedIdentifierValue?: string }[]; items?: { relatedIdentifiers?: { itemRelatedIdentifierName?: string; itemRelatedIdentifierValue?: string }[]; breakdowns?: Break2[]; contexts?: { sku?: string; quantityShipped?: number }[] }[] }
interface Break2 { breakdownType?: string; breakdownAmount?: { currencyAmount?: number; currencyCode?: string }; breakdowns?: Break2[] | null }

const LABEL: Record<string, string> = { SHIPPING: 'Versand', GIFT_WRAP: 'Geschenkverpackung', COD_FEE: 'Nachnahmegebühr', OTHER: 'Weitere Leistungen' }
/** Findet den Steuersatz zu Netto und Steuer. Cent-Rundung je Stück wird geduldet. Passt keiner, kommt der errechnete Satz zurück, und die Bestellung wartet auf den Menschen. */
export function nearestRate(net: string | number, tax: string | number, land: string, qty = 1): string | undefined {
  const n = dec(String(net)).abs(), t = dec(String(tax)).abs()
  if (t.eq(0)) return '0'
  const best = [...new Set([...(EU_RATES[land] ?? []), ...EU_RATES.DE])].map((r) => ({ r, off: n.times(r).div(100).minus(t).abs() })).sort((a, b) => a.off.cmp(b.off))[0]
  return best && best.off.lte(dec('0.01').times(Math.max(1, qty)).plus('0.005')) ? best.r : n.eq(0) ? undefined : plain(t.times(100).div(n).round(2))
}
const place = (a?: Address): ShopParty | undefined => a ? { name: a.name, company: a.companyName, street: a.addressLine1, street2: [a.addressLine2, a.addressLine3].filter(Boolean).join(', ') || undefined, zip: a.postalCode, city: a.city, country: a.countryCode, phone: a.phone } : undefined

export function readOrder(o: AmazonOrder): ShopOrder {
  const home = MARKETS[o.salesChannel.marketplaceId ?? ''], ship = place(o.recipient?.deliveryAddress), land = ship?.country ?? home ?? 'DE', reg = o.tax?.taxRegistrations?.find((r) => r.entityType === 'BUYER' && r.taxRegistrationNumber), lines: ShopLine[] = [], extra = new Map<string, ShopLine>()
  let total = dec(0), currency = o.proceeds?.grandTotal?.currencyCode
  for (const it of o.orderItems) {
    const f = it.fulfillment, open = (f?.quantityFulfilled ?? 0) + (f?.quantityUnfulfilled ?? 0), qty = f?.quantityFulfilled !== undefined && f.quantityUnfulfilled !== undefined ? Math.min(open, it.quantityOrdered) : it.quantityOrdered
    if (!qty) continue
    const all = it.proceeds?.breakdowns ?? [], sums = new Map<string, { net: ReturnType<typeof dec>; off: ReturnType<typeof dec>; tax: ReturnType<typeof dec> }>(), of = (k: string) => { let x = sums.get(k); if (!x) sums.set(k, x = { net: dec(0), off: dec(0), tax: dec(0) }); return x }, taxed = all.some((b) => b.type === 'TAX')
    currency ??= it.proceeds?.proceedsTotal?.currencyCode
    for (const b of all) {
      const amount = dec(String(b.subtotal.amount)), parts = b.detailedBreakdowns?.length ? b.detailedBreakdowns.map((d) => ({ k: d.subtype ?? 'ITEM', v: dec(String(d.value.amount)) })) : undefined
      if (b.type === 'DISCOUNT') for (const p of parts ?? [{ k: 'ITEM', v: amount }]) { const x = of(p.k); x.off = x.off.plus(p.v.abs()) }
      else if (b.type === 'TAX') for (const p of parts ?? [{ k: 'ITEM', v: amount }]) { if (p.k !== 'DISCOUNT') { const x = of(p.k); x.tax = x.tax.plus(p.v) } }
      else { const x = of(b.type); x.net = x.net.plus(amount) }
    }
    // Die Steuer auf Rabatte nennt Amazon in einer Summe. Sie verteilt sich wie die Rabatte.
    const cut = all.filter((b) => b.type === 'TAX').flatMap((b) => b.detailedBreakdowns ?? []).filter((d) => d.subtype === 'DISCOUNT').reduce((s, d) => s.plus(dec(String(d.value.amount)).abs()), dec(0)), offs = [...sums.values()].reduce((s, x) => s.plus(x.off), dec(0))
    if (cut.gt(0) && offs.gt(0)) for (const x of sums.values()) x.tax = x.tax.minus(cut.times(x.off).div(offs))
    if (!all.length && it.product?.price?.unitPrice) of('ITEM').net = dec(String(it.product.price.unitPrice.amount)).times(qty)
    for (const [k, x] of sums) {
      const net = x.net.minus(x.off), gross = net.plus(x.tax).round(2)
      if (k !== 'ITEM' && gross.lte(0)) continue
      const rate = taxed ? nearestRate(net.toFixed(4), x.tax.toFixed(4), land, qty) : undefined
      if (k === 'ITEM') { lines.push({ ref: it.orderItemId, kind: 'item', name: it.product?.title?.trim() || it.product?.sellerSku || 'Artikel', ...(it.product?.sellerSku ? { sku: it.product.sellerSku } : {}), qty: String(qty), gross: m2(gross), ...(rate !== undefined ? { rate } : {}), ...(x.off.gt(0) ? { off: m2(taxed ? x.off.times(dec(rate ?? '0').plus(100)).div(100).round(2) : x.off) } : {}) }); continue }
      const kind = k === 'GIFT_WRAP' ? 'gift' as const : 'ship' as const, key = `${k}-${rate ?? ''}`, was = extra.get(key)
      if (was) was.gross = m2(dec(was.gross).plus(gross)); else extra.set(key, { ref: `${o.orderId}-${key}`, kind, name: LABEL[k] ?? LABEL.OTHER, qty: '1', gross: m2(gross), ...(rate !== undefined ? { rate } : {}) })
    }
    total = total.plus(it.proceeds?.proceedsTotal ? String(it.proceeds.proceedsTotal.amount) : [...sums.values()].reduce((s, x) => s.plus(x.net).minus(x.off).plus(x.tax), dec(0)))
  }
  const gross = m2(o.proceeds?.grandTotal ? dec(String(o.proceeds.grandTotal.amount)) : total.round(2)), sent = o.packages?.filter((p) => p.shipTime && p.packageStatus?.status !== 'CANCELLED').map((p) => p.shipTime!).sort().pop(), from = o.packages?.map((p) => p.shipFromAddress?.countryCode).find((c) => c && c !== 'DE')
  const legal = place(reg?.taxRegistrationAddress), firm = reg?.legalName || o.buyer?.buyerCompanyName, bill = legal?.street ? { ...legal, name: legal.name ?? o.buyer?.buyerName, company: firm ?? legal.company } : firm || o.buyer?.buyerName ? { ...ship, name: o.buyer?.buyerName ?? ship?.name, company: firm ?? ship?.company } : undefined
  return {
    shop: 'amazon', ref: o.orderId, number: o.orderId, date: dayOf(o.createdTime), currency: currency ?? 'EUR', gross, lines: settle([...lines, ...extra.values()], gross), ...(bill ? { bill } : {}), ...(ship ? { ship } : {}), ...(reg?.taxRegistrationNumber ? { vatId: reg.taxRegistrationNumber } : {}), ...(o.buyer?.buyerPurchaseOrderNumber ? { po: o.buyer.buyerPurchaseOrderNumber } : {}),
    ...(o.fulfillment?.fulfillmentStatus === 'SHIPPED' ? { sent: dayOf(sent ?? o.lastUpdatedTime) } : {}), ...(o.fulfillment?.fulfillmentStatus === 'CANCELLED' ? { cancelled: true } : {}), paid: { on: dayOf(o.fulfillment?.fulfillmentStatus === 'SHIPPED' ? sent ?? o.createdTime : o.createdTime), by: 'Amazon' },
    ...(o.programs?.includes('INVOICE_BY_AMAZON') ? { billed: true } : {}), ...(o.orderItems.some((i) => i.tax?.taxCollections?.some((c) => c.model === 'MARKETPLACE_FACILITATOR')) ? { collected: true } : {}), ...(from ? { from } : {}), ...(o.fulfillment?.fulfilledBy === 'AMAZON' ? { away: true } : {}), ...(o.salesChannel.marketplaceId ? { market: o.salesChannel.marketplaceId } : {}), refunds: [],
  }
}
/** Gebühren und Auslagen gehören dem Verkäufer, nicht dem Kunden. */
const FEE = /fee|commission|expense|withh|reserve|chargeback|reimburs|facilitator/i
const paidBack = (b: Break2): ReturnType<typeof dec> => FEE.test(b.breakdownType ?? '') ? dec(0) : b.breakdowns?.length ? b.breakdowns.reduce((s, x) => s.plus(paidBack(x)), dec(0)) : dec(String(b.breakdownAmount?.currencyAmount ?? 0))
export interface AmazonRefund extends ShopRefund { order: string; skus: { sku: string; qty: string }[] }
/** Eine Erstattung aus den Finanzdaten. Welche Beträge der Kunde bekam, nennt Amazon nur in offenen Bezeichnungen, deshalb bleibt der Betrag ein Vorschlag. */
export function readRefund(t: Tx): AmazonRefund | undefined {
  const id = (n: string) => t.relatedIdentifiers?.find((x) => x.relatedIdentifierName === n)?.relatedIdentifierValue, order = id('ORDER_ID')
  if (!order || !/refund/i.test(t.transactionType ?? '') && !/^refund/i.test(t.description ?? '')) return
  const gross = (t.items ?? []).flatMap((i) => i.breakdowns ?? []).reduce((s, b) => s.plus(paidBack(b)), dec(0)).abs()
  return { order, ref: id('REFUND_ID') ?? id('DEFERRED_TRANSACTION_ID') ?? t.transactionId, at: dayOf(t.postedDate), gross: m2(gross.round(2)), lines: [], guess: true, skus: (t.items ?? []).flatMap((i) => (i.contexts ?? []).filter((c) => c.sku && c.quantityShipped).map((c) => ({ sku: c.sku!, qty: String(Math.abs(c.quantityShipped!)) }))) }
}

/** Nur diese Zeichen nimmt Amazon in einer Rechnungsnummer an. */
export const cleanNumber = (n: string) => n.replace(/[^,/\\ \-_;:#0-9A-Za-z]/g, '-')
export class Amazon {
  access: AmazonAccess
  private fetch: Fetch
  private api: string
  private auth: string
  private beat: number
  private token?: { value: string; until: number }
  constructor(access: AmazonAccess, fetch: Fetch, url?: string) { this.access = access; this.fetch = fetch; this.api = url ?? 'https://sellingpartnerapi-eu.amazon.com'; this.auth = url ? `${url}/auth/o2/token` : 'https://api.amazon.com/auth/o2/token'; this.beat = url ? 5 : 1000 }

  private async login(): Promise<string> {
    if (this.token && this.token.until > Date.now()) return this.token.value
    const { id, secret, refresh } = this.access, r = await this.fetch(this.auth, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30_000), headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' }, body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refresh, client_id: id, client_secret: secret }).toString() }).catch(() => { throw new AppError('shop_offline', 'Amazon') })
    const j = await r.json().catch(() => ({})) as { access_token?: string; expires_in?: number; error?: string }
    if (!j.access_token) throw r.status >= 500 ? new AppError('shop_offline', 'Amazon') : j.error === 'invalid_grant' ? new AppError('shop_refresh') : new AppError('shop_keys', 'Amazon')
    this.token = { value: j.access_token, until: Date.now() + Math.max(60, (j.expires_in ?? 3600) - 120) * 1000 }
    return j.access_token
  }
  private async call<T>(method: string, path: string, query: Record<string, string | undefined> = {}, body?: unknown): Promise<T> {
    const q = new URLSearchParams(Object.entries(query).filter((x): x is [string, string] => x[1] !== undefined)).toString()
    for (let n = 0; ; n++) {
      const token = await this.login()
      const r = await this.fetch(`${this.api}${path}${q ? `?${q}` : ''}`, { method, redirect: 'error', signal: AbortSignal.timeout(60_000), headers: { accept: 'application/json', 'x-amz-access-token': token, 'user-agent': 'NeuRechnung/1.0 (Language=JavaScript)', ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) }).catch(() => undefined)
      if (r?.ok) return await r.json().catch(() => { throw new AppError('shop_reply', 'Amazon') }) as T
      if (r?.status === 401 && n < 1) { this.token = undefined; continue }
      // Eine Bestellung darf nie doppelt hochgeladen werden, deshalb wird nur Lesen wiederholt.
      if ((!r || r.status >= 500 || r.status === 429) && n < 3 && method === 'GET') { await sleep(this.beat * 2 ** (n + 1)); continue }
      if (!r || r.status >= 500) throw new AppError('shop_offline', 'Amazon')
      if (r.status === 429) throw new AppError('shop_busy')
      const e = await r.json().catch(() => ({})) as { errors?: { code?: string; message?: string }[] }
      if (r.status === 401 || r.status === 403) throw new AppError(/expired|revoked/i.test(e.errors?.[0]?.message ?? '') ? 'shop_refresh' : 'shop_role')
      throw new AppError('shop_reply', `Amazon: ${e.errors?.[0]?.message ?? `HTTP ${r.status}`}`.slice(0, 200))
    }
  }
  private search(o: Record<string, string | undefined>) { return this.call<{ orders: AmazonOrder[]; pagination?: { nextToken?: string }; lastUpdatedBefore?: string }>('GET', '/orders/2026-01-01/orders', { includedData: 'BUYER,RECIPIENT,PROCEEDS,FULFILLMENT,PACKAGES,TAX', ...o }) }
  /** Prüft den Zugang. `blind`: Amazon hat Namen und Anschriften noch nicht freigegeben. `refunds`: darf Erstattungen lesen. */
  async connect(): Promise<{ blind: boolean; refunds: boolean }> {
    const r = await this.search({ createdAfter: ago(30), fulfillmentStatuses: 'SHIPPED', maxResultsPerPage: '10' })
    const refunds = await this.call('GET', '/finances/2024-06-19/transactions', { postedAfter: ago(1) }).then(() => true, (e: AppError) => { if (e.code === 'shop_role') return false; throw e })
    return { blind: blind(r.orders), refunds }
  }
  /** Bestellungen, die sich seit `since` geändert haben. Der neue Stand gilt erst, wenn alle Seiten da sind. Bremst Amazon vorher, geht es später bei `page` weiter. */
  async *orders(since: string, from: string, page?: string): AsyncGenerator<{ orders: ShopOrder[]; until?: string; page?: string; blind: boolean }> {
    // Amazon verlangt einen Zeitpunkt, der mindestens zwei Minuten zurückliegt.
    since = [since, new Date(Date.now() - 180_000).toISOString()].sort()[0]
    for (let token = page; ;) {
      const r: Awaited<ReturnType<Amazon['search']>> = await this.search({ lastUpdatedAfter: since, maxResultsPerPage: '100', paginationToken: token })
      // Offene Zahlungen kommen später noch einmal, dann mit allen Angaben.
      const list = r.orders.filter((o) => Date.parse(o.createdTime) >= Date.parse(from) && !['PENDING', 'PENDING_AVAILABILITY', 'UNFULFILLABLE'].includes(o.fulfillment?.fulfillmentStatus ?? '') && !(o.salesChannel.marketplaceId && !(o.salesChannel.marketplaceId in MARKETS)) && !o.associatedOrders?.some((a) => a.associationType === 'REPLACEMENT_ORIGINAL_ID'))
      token = r.pagination?.nextToken || undefined
      yield { orders: list.map(readOrder), blind: blind(r.orders), ...(token ? { page: token } : { until: r.lastUpdatedBefore ?? new Date(Date.now() - 180_000).toISOString() }) }
      if (!token) return
    }
  }
  /** Erstattungen seit einem Zeitpunkt. Ohne die Rolle "Finance and Accounting" kommt nichts. */
  async refunds(since: string): Promise<AmazonRefund[]> {
    const out = new Map<string, AmazonRefund>()
    for (let nextToken: string | undefined; ;) {
      const r: { payload?: { transactions?: Tx[]; nextToken?: string | null } } = await this.call('GET', '/finances/2024-06-19/transactions', { postedAfter: since, nextToken })
      for (const t of r.payload?.transactions ?? []) { const x = readRefund(t); if (x && dec(x.gross).gt(0)) out.set(`${x.order}|${x.ref}`, x) }
      nextToken = r.payload?.nextToken || undefined
      if (!nextToken) return [...out.values()]
    }
  }
  /** Lädt eine Rechnung zu ihrer Bestellung hoch und nennt die Nummer des Auftrags bei Amazon. */
  async upload(x: { order: string; market: string; number: string; pdf: Uint8Array }): Promise<string> {
    const doc = await this.call<{ feedDocumentId: string; url: string }>('POST', '/feeds/2021-06-30/documents', {}, { contentType: 'application/pdf' })
    const put = await this.fetch(doc.url, { method: 'PUT', redirect: 'error', signal: AbortSignal.timeout(120_000), headers: { 'content-type': 'application/pdf' }, body: x.pdf as BodyInit }).catch(() => undefined)
    if (!put?.ok) throw new AppError('shop_offline', 'Amazon')
    const m = (k: string, v: string) => ({ [`metadata:${k}`]: v })
    const feed = await this.call<{ feedId: string }>('POST', '/feeds/2021-06-30/feeds', {}, { feedType: 'UPLOAD_VAT_INVOICE', marketplaceIds: [x.market], inputFeedDocumentId: doc.feedDocumentId, feedOptions: { ...m('OrderId', x.order), ...m('InvoiceNumber', cleanNumber(x.number)), ...m('DocumentType', 'Invoice') } })
    return feed.feedId
  }
  /** Fragt nach, ob Amazon die Rechnung angenommen hat. */
  async uploaded(feed: string): Promise<{ state: 'open' | 'done' | 'failed'; /** `shop_vcs`: Amazon schreibt die Rechnungen selbst */ code?: 'shop_vcs'; text?: string }> {
    const f = await this.call<{ processingStatus: string; resultFeedDocumentId?: string }>('GET', `/feeds/2021-06-30/feeds/${encodeURIComponent(feed)}`)
    if (['IN_QUEUE', 'IN_PROGRESS'].includes(f.processingStatus)) return { state: 'open' }
    let report = ''
    // Ohne den Bericht steht nicht fest, ob Amazon die Rechnung angenommen hat. Dann fragt der nächste Abgleich noch einmal.
    if (f.resultFeedDocumentId) {
      const d = await this.call<{ url: string; compressionAlgorithm?: string }>('GET', `/feeds/2021-06-30/documents/${encodeURIComponent(f.resultFeedDocumentId)}`), r = await this.fetch(d.url, { method: 'GET', redirect: 'error', signal: AbortSignal.timeout(60_000) }).catch(() => undefined)
      if (!r?.ok) return { state: 'open' }
      { const b = Buffer.from(await r.arrayBuffer()); report = (d.compressionAlgorithm === 'GZIP' ? gunzipSync(b) : b).toString('utf8') }
    }
    // Der Bericht ist einfacher Text: Zählung, Kopfzeile, dann je Fehler eine Zeile mit Tabulatoren.
    const bad = f.processingStatus !== 'DONE' || /records successful\s+0\b/i.test(report) || /^(?:\d+\s+)?Error\s/im.test(report)
    if (!bad) return { state: 'done' }
    const m = /^(?:(\d+)\s+)?Error\s+(\S[^\r\n]*)/im.exec(report)
    return { state: 'failed', ...(m?.[1] === '79525' ? { code: 'shop_vcs' } : {}), ...(m ? { text: m[2].trim().slice(0, 200) } : {}) }
  }
}
const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString().replace(/\.\d+Z$/, 'Z')
const blind = (l: AmazonOrder[]) => { const sent = l.filter((o) => o.fulfillment?.fulfillmentStatus === 'SHIPPED'); return sent.length > 0 && sent.every((o) => !o.recipient?.deliveryAddress?.addressLine1) }
