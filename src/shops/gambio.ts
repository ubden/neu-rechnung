/** Gambio über seine eingebaute REST-Schnittstelle (Version 2). Der Nutzer erzeugt in der Verwaltung einen API-Token, das Programm liest nur. */
import { setTimeout as sleep } from 'node:timers/promises'
import type { Fetch } from '../cloud/store.ts'
import { dec, plain } from '../core/calc.ts'
import { AppError } from '../core/errors.ts'
import { clean, signed, totalKind, variants, type Rough, type RoughExtra } from './classic.ts'
import type { ShopParty } from './order.ts'

export interface GambioAccess { url: string; token: string }
type Num = number | string | null | undefined
interface Address { firstname?: string; lastname?: string; firstName?: string; lastName?: string; company?: string; street?: string; houseNumber?: string | number; additionalAddressInfo?: string; suburb?: string; postcode?: string; city?: string; country?: string; countryId?: Num; countryIsoCode?: string }
interface Item { id: Num; statusId: Num; totalSum?: string; purchaseDate: string; billingAddress?: Address; deliveryAddress?: Address }
interface Order {
  id: Num; statusId: Num; purchaseDate: string; currencyCode?: string; paymentType?: { title?: string; module?: string }; customer?: { email?: string; vatId?: Num }; addresses?: { customer?: Address; billing?: Address; delivery?: Address }
  items?: { id: Num; model?: string; name?: string; quantity: Num; price: Num; finalPrice: Num; tax: Num; isTaxAllowed?: boolean | string | number; attributes?: { name?: string; value?: string }[] | { name?: string; value?: string } | null }[]
  totals?: { title?: string; value: Num; valueText?: string; class: string }[]; statusHistory?: { statusId: Num; dateAdded: string }[]
}
const PAGE = 50
const num = (v: Num) => { try { return plain(dec(String(v ?? '0') || '0')) } catch { return '0' } }
const has = (v: unknown) => (v === undefined || v === null ? undefined : clean(v) || undefined)
const party = (a: Address | undefined, code: string | undefined): ShopParty | undefined => {
  if (!a) return undefined
  const x: ShopParty = { name: has(`${a.firstname ?? a.firstName ?? ''} ${a.lastname ?? a.lastName ?? ''}`), company: has(a.company), street: has(`${a.street ?? ''} ${a.houseNumber ?? ''}`), street2: has([a.additionalAddressInfo, a.suburb].filter(Boolean).join(', ')), zip: has(a.postcode), city: has(a.city), country: code }
  return x.name || x.company || x.street ? x : undefined
}
export function readGambio(o: Order, land: (a?: Address) => string | undefined): Rough {
  const extras: RoughExtra[] = []
  let total: string | undefined, tax: string | undefined, voucher = dec(0);
  (o.totals ?? []).forEach((t, i) => {
    const kind = totalKind(t.class), v = num(t.value)
    if (kind === 'total') total = v
    else if (kind === 'tax') tax = plain(dec(tax ?? '0').plus(v))
    else if (kind === 'voucher') voucher = voucher.plus(dec(v).abs())
    else if (kind === 'extra' && !dec(v).eq(0)) { const s = signed(t.class, v, t.valueText); extras.push({ ref: `z${i}`, title: clean(t.title) || t.class, gross: s, net: s }) }
  })
  const vat = typeof o.customer?.vatId === 'string' && /[A-Za-z]/.test(o.customer.vatId) ? o.customer.vatId.trim() : undefined, module = clean(o.paymentType?.module), title = clean(o.paymentType?.title)
  return {
    ref: String(o.id), at: o.purchaseDate, status: String(o.statusId), currency: (o.currencyCode || 'EUR').toUpperCase(), email: has(o.customer?.email), vatId: vat, bill: party(o.addresses?.billing, land(o.addresses?.billing)) ?? party(o.addresses?.customer, land(o.addresses?.customer)), ship: party(o.addresses?.delivery, land(o.addresses?.delivery)),
    pay: { id: module || title, name: title || module }, history: (o.statusHistory ?? []).map((h) => ({ status: String(h.statusId), at: h.dateAdded })), extras, ...(total === undefined ? {} : { total }), ...(tax === undefined ? {} : { tax }), ...(voucher.gt(0) ? { voucher: plain(voucher) } : {}),
    lines: (o.items ?? []).filter((l) => dec(num(l.quantity)).gt(0)).map((l) => {
      const qty = dec(num(l.quantity)), f = dec(num(l.finalPrice)), each = dec(num(l.price)).times(qty), taxed = l.isTaxAllowed === true || l.isTaxAllowed === 1 || /^(true|1)$/.test(String(l.isTaxAllowed)), sum = (v: typeof f) => (taxed ? { gross: plain(v) } : { net: plain(v) })
      const list = (Array.isArray(l.attributes) ? l.attributes : l.attributes ? [l.attributes] : []).filter((a) => a.name || a.value).map((a) => [clean(a.name), clean(a.value)].filter(Boolean).join(': ')).join(', ')
      return { ref: String(l.id), name: (clean(l.name) || 'Artikel') + (list ? ` (${list})` : ''), sku: has(l.model), qty: plain(qty), rate: num(l.tax), sums: [sum(f), ...(each.eq(f) ? [] : [sum(each)]), ...(qty.eq(1) ? [] : [sum(f.times(qty))])] }
    }),
  }
}

export class Gambio {
  access: GambioAccess
  private fetch: Fetch
  private beat: number
  private lands = new Map<string, string>()
  constructor(access: GambioAccess, fetch: Fetch) { this.access = access; this.fetch = fetch; this.beat = access.url.startsWith('https:') ? 1000 : 10 }
  private async get<T>(path: string, url = this.access.url, tries = 3): Promise<T> {
    const who = new URL(url).host
    for (let n = 0; ; n++) {
      const r = await this.fetch(`${url}/api.php/v2${path}`, { redirect: 'error', signal: AbortSignal.timeout(60_000), headers: { accept: 'application/json', authorization: `Bearer ${this.access.token}` } }).catch(() => undefined)
      if (r?.ok) { const t = await r.text().catch(() => ''); try { return JSON.parse(t.replace(/^\ufeff/, '')) as T } catch { throw new AppError(/<html|<!doctype/i.test(t) ? 'shop_no_api' : 'shop_reply', who) } }
      if (r && r.status < 500 && r.status !== 429) throw new AppError(r.status === 401 || r.status === 403 ? 'shop_token' : r.status === 404 ? 'shop_no_api' : 'shop_reply', r.status === 401 || r.status === 403 || r.status === 404 ? who : `${who}, HTTP ${r.status}`)
      if (n >= tries) throw new AppError('shop_offline', who)
      await sleep(this.beat * 2 ** n)
    }
  }
  /** Prüft Adresse und Token und liest die Bestellstatus. */
  async connect(): Promise<{ url: string; statuses: { id: string; name: string }[] }> {
    let first: unknown
    for (const url of variants(this.access.url)) {
      try { const list = await this.statuses(url, 0); this.access = { ...this.access, url }; return { url, statuses: list } } catch (e) { first ??= e; if (e instanceof AppError && !['shop_offline', 'shop_no_api'].includes(e.code)) throw e }
    }
    throw first
  }
  async statuses(url?: string, tries?: number): Promise<{ id: string; name: string }[]> {
    const list = await this.get<{ id: Num; names?: Record<string, string>; name?: string }[]>('/order_statuses?per_page=200', url, tries)
    if (!Array.isArray(list)) throw new AppError('shop_reply', 'Gambio')
    return list.map((s) => { const n = s.names ?? {}; return { id: String(s.id), name: clean(n.de ?? n.DE ?? Object.values(n)[0] ?? s.name) } }).filter((s) => s.name)
  }
  private async land(a?: Address): Promise<string | undefined> {
    const own = a?.countryIsoCode?.toUpperCase(), id = String(a?.countryId ?? '')
    if (own && /^[A-Z]{2}$/.test(own)) return own
    if (!/^[1-9]\d*$/.test(id)) return undefined
    if (!this.lands.has(id)) { const c = await this.get<{ iso2?: string }>(`/countries/${id}`).catch((e: AppError) => { if (e.code === 'shop_offline') throw e; return {} as { iso2?: string } }); this.lands.set(id, (c.iso2 ?? '').toUpperCase()) }
    return this.lands.get(id) || undefined
  }
  /** Bestellungen seit dem Tag `from`, neueste zuerst. `known` nennt den Stand, den das Programm schon hat: Nur was neu ist oder sich geändert hat, wird ganz geholt. */
  async *orders(from: string, known: (ref: string) => string | undefined): AsyncGenerator<{ list: Rough[]; marks: string[] }> {
    const seen = new Set<string>()
    // Je nach Version beginnt Gambio bei Seite 0 oder 1. Doppelte fallen weg.
    for (let page = 0; ; page++) {
      const got = await this.get<Item[]>(`/orders?page=${page}&per_page=${PAGE}&sort=-id`), items = Array.isArray(got) ? got : [], fresh = items.filter((i) => !seen.has(String(i.id))), list: Rough[] = [], marks: string[] = []
      for (const i of fresh) {
        const ref = String(i.id), mark = `${i.statusId}|${i.totalSum ?? ''}`
        seen.add(ref)
        if (i.purchaseDate.slice(0, 10) < from || known(ref) === mark) continue
        const raw = await this.get<Order | Order[]>(`/orders/${ref}`), o = Array.isArray(raw) ? raw[0] : raw
        if (!o) continue
        const codes = new Map<Address, string | undefined>()
        for (const [a, b] of [[o.addresses?.billing, i.billingAddress], [o.addresses?.delivery, i.deliveryAddress], [o.addresses?.customer, undefined]] as const) if (a) codes.set(a, (await this.land(b)) ?? (await this.land(a)))
        list.push(readGambio(o, (a) => (a ? codes.get(a) : undefined))); marks.push(mark)
      }
      if (list.length) yield { list, marks }
      const down = fresh.length > 1 && Number(fresh[0].id) > Number(fresh.at(-1)!.id), old = fresh.some((i) => i.purchaseDate.slice(0, 10) < from)
      if (items.length < PAGE || (page > 1 && !fresh.length) || (down && old)) return
    }
  }
}
