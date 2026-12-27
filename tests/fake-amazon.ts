/** Nachgebaute Selling Partner API auf diesem Rechner: Anmeldung, Bestellungen, Finanzen und das Hochladen von Rechnungen. */
import { randomBytes } from 'node:crypto'
import { createServer, type IncomingMessage } from 'node:http'
import type { AddressInfo } from 'node:net'
import { PATIENT } from './fake-http.ts'
import type { AmazonOrder } from '../src/shops/amazon.ts'

export interface FakeAmazon {
  url: string; id: string; secret: string; refresh: string; orders: AmazonOrder[]; refunds: { order: string; id: string; at: string; amount: number; tax: number; sku: string; qty: number }[]; calls: string[]
  /** Freigegebene Rollen */ roles: { orders: boolean; names: boolean; finance: boolean; upload: boolean }; /** Seite */ page: number; busy: number; down: number; expire(): void
  /** Angenommene Rechnungen: Bestellung, Nummer, Größe */ invoices: { order: string; number: string; type: string; market: string; bytes: Buffer }[]; /** Amazon schreibt die Rechnungen selbst */ vcs: boolean; /** So viele Abfragen dauert die Prüfung */ slow: number; stop(): Promise<void>
}
export async function fakeAmazon(port = 0): Promise<FakeAmazon> {
  let token = '', n = 0
  const files = new Map<string, Buffer>(), feeds = new Map<string, { polls: number; report: string }>()
  const read = async (q: IncomingMessage) => { const b: Buffer[] = []; for await (const c of q) b.push(c as Buffer); return Buffer.concat(b) }
  const fake: FakeAmazon = { url: '', id: `amzn1.application-oa2-client.${randomBytes(16).toString('hex')}`, secret: `amzn1.oa2-cs.v1.${randomBytes(32).toString('hex')}`, refresh: `Atzr|${randomBytes(48).toString('base64url')}`, orders: [], refunds: [], calls: [], roles: { orders: true, names: true, finance: true, upload: true }, page: 100, busy: 0, down: 0, expire: () => { token = 'abgelaufen' }, invoices: [], vcs: false, slow: 1, stop: () => new Promise((ok) => { server.closeAllConnections(); server.close(() => ok()) }) }
  const server = createServer(PATIENT, async (q, r) => {
    const u = new URL(q.url!, 'http://x'), p = u.pathname, body = await read(q), send = (s: number, b: unknown = {}) => { r.statusCode = s; r.setHeader('content-type', 'application/json'); r.end(typeof b === 'string' ? b : JSON.stringify(b)) }, no = (s: number, code: string, message: string) => send(s, { errors: [{ code, message, details: '' }] })
    if (fake.down > 0) { fake.down--; return send(503, '') }
    if (p === '/auth/o2/token') {
      fake.calls.push('token'); const f = new URLSearchParams(body.toString())
      if (f.get('client_id') !== fake.id || f.get('client_secret') !== fake.secret) return send(401, { error: 'invalid_client', error_description: 'Client authentication failed' })
      if (f.get('refresh_token') !== fake.refresh || f.get('grant_type') !== 'refresh_token') return send(400, { error: 'invalid_grant', error_description: 'The request has an invalid grant parameter : refresh_token' })
      token = `Atza|${randomBytes(24).toString('base64url')}`; return send(200, { access_token: token, token_type: 'bearer', expires_in: 3600, refresh_token: fake.refresh })
    }
    // Vorab unterschriebene Adressen brauchen keine Anmeldung, wie bei Amazon.
    const file = /^\/blob\/(\w+)$/.exec(p)?.[1]
    if (file) { if (q.method === 'PUT') { if (q.headers['content-type'] !== 'application/pdf') return send(403, '<Error>SignatureDoesNotMatch</Error>'); files.set(file, body); return send(200, '') } r.setHeader('content-type', 'text/plain'); r.end(files.get(file) ?? ''); return }
    fake.calls.push(`${q.method} ${p.replace(/\/(feeds|documents)\/\w+$/, '/$1/:id')}`)
    if (q.headers['x-amz-access-token'] !== token) return no(401, 'Unauthorized', 'Access to requested resource is denied.')
    if (fake.busy > 0) { fake.busy--; return no(429, 'QuotaExceeded', 'You exceeded your quota for the requested resource.') }
    if (p === '/orders/2026-01-01/orders') {
      if (!fake.roles.orders) return no(403, 'Unauthorized', 'Access to requested resource is denied.')
      const g = (k: string) => u.searchParams.get(k); if (!!g('createdAfter') === !!g('lastUpdatedAfter')) return no(400, 'InvalidInput', 'Provide exactly one of createdAfter and lastUpdatedAfter')
      const at = Number(g('paginationToken')?.slice(1) ?? 0), size = Math.min(fake.page, Number(g('maxResultsPerPage') ?? 100)), later = (a: string, b: string | null) => !b || Date.parse(a) >= Date.parse(b), want = g('includedData')?.split(',') ?? [], st = g('fulfillmentStatuses')?.split(',')
      const all = fake.orders.filter((o) => later(o.createdTime, g('createdAfter')) && later(o.lastUpdatedTime, g('lastUpdatedAfter')) && (!st || st.includes(o.fulfillment!.fulfillmentStatus)))
      const orders = all.slice(at, at + size).map((o) => { const c = structuredClone(o) as AmazonOrder; if (!want.includes('BUYER')) delete c.buyer; if (!want.includes('RECIPIENT')) delete c.recipient; if (!want.includes('PACKAGES')) delete c.packages; if (!want.includes('TAX')) delete c.tax; if (!want.includes('PROCEEDS')) { delete c.proceeds; for (const i of c.orderItems) delete i.proceeds } if (!fake.roles.names) { delete c.buyer?.buyerName; delete c.tax; const a = c.recipient?.deliveryAddress; if (a) c.recipient!.deliveryAddress = { city: a.city, countryCode: a.countryCode } } return c })
      return send(200, { orders, ...(at + size < all.length ? { pagination: { nextToken: `p${at + size}` } } : {}), lastUpdatedBefore: new Date(Date.now() - 120_000).toISOString(), createdBefore: new Date(Date.now() - 120_000).toISOString() })
    }
    if (p === '/finances/2024-06-19/transactions') {
      if (!fake.roles.finance) return no(403, 'Unauthorized', 'Access to requested resource is denied.')
      const cur = (n: number) => ({ currencyCode: 'EUR', currencyAmount: n }), since = Date.parse(u.searchParams.get('postedAfter')!)
      return send(200, { payload: { transactions: [
        { transactionType: 'Shipment', description: 'Order Payment', transactionId: 'T0', transactionStatus: 'RELEASED', postedDate: '2026-12-12T10:00:00Z', relatedIdentifiers: [{ relatedIdentifierName: 'ORDER_ID', relatedIdentifierValue: fake.orders[0]?.orderId }], totalAmount: cur(20), items: [] },
        ...fake.refunds.filter((x) => Date.parse(x.at) >= since).map((x) => ({ transactionType: 'Refund', description: 'Refund Order', transactionId: `T-${x.id}`, transactionStatus: 'RELEASED', postedDate: x.at, relatedIdentifiers: [{ relatedIdentifierName: 'ORDER_ID', relatedIdentifierValue: x.order }, { relatedIdentifierName: 'REFUND_ID', relatedIdentifierValue: x.id }], totalAmount: cur(-(x.amount - 2)), items: [{ description: 'Ware', contexts: [{ contextType: 'ProductContext', sku: x.sku, quantityShipped: x.qty }], breakdowns: [{ breakdownType: 'ProductCharges', breakdownAmount: cur(-(x.amount - x.tax)), breakdowns: [{ breakdownType: 'OurPricePrincipal', breakdownAmount: cur(-(x.amount - x.tax)), breakdowns: null }] }, { breakdownType: 'Tax', breakdownAmount: cur(-x.tax), breakdowns: null }, { breakdownType: 'AmazonFees', breakdownAmount: cur(2), breakdowns: [{ breakdownType: 'Commission', breakdownAmount: cur(2.4), breakdowns: null }, { breakdownType: 'RefundCommission', breakdownAmount: cur(-0.4), breakdowns: null }] }] }] })),
      ] } })
    }
    if (p.startsWith('/feeds/2021-06-30/')) {
      if (!fake.roles.upload) return no(403, 'Unauthorized', 'Access to requested resource is denied.')
      const id = p.split('/')[4], j = body.length ? JSON.parse(body.toString()) : {}
      if (p === '/feeds/2021-06-30/documents') { const d = `d${++n}`; if (j.contentType !== 'application/pdf') return no(400, 'InvalidInput', 'contentType'); return send(201, { feedDocumentId: d, url: `${fake.url}/blob/${d}` }) }
      if (p === '/feeds/2021-06-30/feeds') {
        const o = j.feedOptions ?? {}, pdf = files.get(j.inputFeedDocumentId), order = o['metadata:OrderId'], number = o['metadata:InvoiceNumber'], feed = `f${++n}`
        if (j.feedType !== 'UPLOAD_VAT_INVOICE' || j.marketplaceIds?.length !== 1) return no(400, 'InvalidInput', 'marketplaceIds')
        const bad = fake.vcs ? '79525\tError\tAmazon will generate invoice for shipmentId N/A, orderId N/A' : pdf?.subarray(0, 5).toString() !== '%PDF-' ? `\tError\tInvoice uploaded is not pdf for shipmentId N/A, orderId ${order}` : !fake.orders.some((x) => x.orderId === order) ? `79503\tError\tInvalid orderId ${order}` : !/^[,/\\ \-_;:#0-9A-Za-z]+$/.test(number) ? '79505\tError\tInvalid invoice number' : ''
        if (!bad) fake.invoices.push({ order, number, type: o['metadata:DocumentType'], market: j.marketplaceIds[0], bytes: pdf! })
        feeds.set(feed, { polls: 0, report: `Feed Processing Summary:\n\tNumber of records processed\t\t1\n\tNumber of records successful\t\t${bad ? 0 : 1}\n\n${bad ? `error-code\terror-type\terror-message\n${bad}\n` : ''}` })
        return send(202, { feedId: feed })
      }
      const f = feeds.get(id === undefined ? '' : p.split('/')[4])
      if (p.startsWith('/feeds/2021-06-30/feeds/') && f) { if (f.polls++ < fake.slow) return send(200, { feedId: id, processingStatus: 'IN_PROGRESS' }); files.set(`r${id}`, Buffer.from(f.report)); return send(200, { feedId: id, feedType: 'UPLOAD_VAT_INVOICE', processingStatus: 'DONE', resultFeedDocumentId: `r${id}` }) }
      if (p.startsWith('/feeds/2021-06-30/documents/')) return send(200, { feedDocumentId: id, url: `${fake.url}/blob/${id}` })
    }
    no(404, 'NotFound', 'Resource not found')
  })
  await new Promise<void>((ok) => { server.listen(port, '127.0.0.1', ok) })
  fake.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  return fake
}

const eur = (n: number) => ({ amount: n.toFixed(2), currencyCode: 'EUR' })
export interface AmazonSpec {
  items: { name: string; sku?: string; qty: number; /** Endpreis je Stück */ price: number; off?: number; ship?: number; gift?: number; /** Satz, wenn Amazon die Steuer getrennt nennt */ rate?: number }[]
  at?: string; updated?: string; status?: string; to?: Record<string, unknown> | null; buyer?: Record<string, unknown>; vat?: { number: string; name: string; address?: Record<string, unknown> }; from?: string; market?: string; programs?: string[]; collected?: boolean; replaces?: boolean; fba?: boolean; shipped?: string
}
const HOME = { name: 'Karl Muster', addressLine1: 'Birkenweg 8', city: 'Leipzig', postalCode: '04109', countryCode: 'DE' }
/** Baut eine Bestellung, wie die Orders API 2026-01-01 sie liefert. */
export function amazonOrder(n: number, s: AmazonSpec): AmazonOrder {
  const id = `303-${String(1000000 + n)}-${String(2000000 + n)}`, at = s.at ?? '2026-12-10T09:15:00Z', status = s.status ?? 'SHIPPED'; let total = 0
  const orderItems = s.items.map((i, k) => {
    const all = i.price * i.qty, off = i.off ?? 0, ship = i.ship ?? 0, gift = i.gift ?? 0, sum = all + ship + gift - off, f = i.rate === undefined ? 0 : i.rate / (100 + i.rate), net = (x: number) => Math.round((x - x * f) * 100) / 100, tax = (x: number) => Math.round((x - net(x)) * 100) / 100
    total += sum
    const parts = [['ITEM', all], ['SHIPPING', ship], ['GIFT_WRAP', gift]].filter((x) => x[1]) as [string, number][]
    return { orderItemId: `${n}00${k + 1}`, quantityOrdered: i.qty, product: { asin: 'B000000001', title: i.name, sellerSku: i.sku ?? `SKU-${n}-${k}`, price: { unitPrice: eur(i.price) } }, fulfillment: status === 'SHIPPED' ? { quantityFulfilled: i.qty, quantityUnfulfilled: 0 } : { quantityFulfilled: 0, quantityUnfulfilled: i.qty }, tax: s.collected ? { taxCollections: [{ model: 'MARKETPLACE_FACILITATOR', responsibleParty: 'Amazon Services, Inc.' }] } : {},
      proceeds: { proceedsTotal: eur(sum), breakdowns: [...parts.map(([type, v]) => ({ type, subtotal: eur(net(v)) })), ...(off ? [{ type: 'DISCOUNT', subtotal: eur(net(off)), detailedBreakdowns: [{ subtype: 'ITEM', value: eur(net(off)) }] }] : []), ...(f ? [{ type: 'TAX', subtotal: eur(parts.reduce((t, [, v]) => t + tax(v), 0) - tax(off)), detailedBreakdowns: [...parts.map(([subtype, v]) => ({ subtype, value: eur(tax(v)) })), ...(off ? [{ subtype: 'DISCOUNT', value: eur(tax(off)) }] : [])] }] : [])] } }
  })
  return {
    orderId: id, createdTime: at, lastUpdatedTime: s.updated ?? '2026-12-12T08:00:00Z', programs: s.programs ?? ['PRIME'], ...(s.replaces ? { associatedOrders: [{ orderId: '1', associationType: 'REPLACEMENT_ORIGINAL_ID' }] } : {}), salesChannel: { channelName: 'AMAZON', marketplaceId: s.market ?? 'A1PA6795UKMFR9', marketplaceName: 'Amazon.de' } as AmazonOrder['salesChannel'], buyer: { buyerName: 'Karl Muster', ...s.buyer }, ...(s.to === null ? {} : { recipient: { deliveryAddress: { ...HOME, ...s.to } } }), proceeds: { grandTotal: eur(total) }, tax: s.vat ? { taxRegistrations: [{ entityType: 'BUYER', legalName: s.vat.name, taxRegistrationType: 'VAT', taxRegistrationNumber: s.vat.number, ...(s.vat.address ? { taxRegistrationAddress: s.vat.address } : {}) } as never] } : {},
    fulfillment: { fulfillmentStatus: status, fulfilledBy: s.fba ? 'AMAZON' : 'MERCHANT' }, ...(status === 'SHIPPED' ? { packages: [{ shipTime: s.shipped ?? '2026-12-11T16:00:00Z', packageStatus: { status: 'SHIPPED' }, shipFromAddress: { name: 'Lager', countryCode: s.from ?? 'DE' } }] } : {}), orderItems,
  }
}
