/** Fragt die Verbindungsdatei im Shop ab und übersetzt die Zeilen aus dessen Datenbank. */
import { setTimeout as sleep } from 'node:timers/promises'
import type { Fetch } from '../cloud/store.ts'
import { dec, plain, r2 } from '../core/calc.ts'
import { AppError } from '../core/errors.ts'
import { clean, mend, signed, totalKind, variants, type Rough, type RoughExtra, type RoughLine } from './classic.ts'
import type { ShopParty } from './order.ts'

export interface ConnectorAccess { url: string; file: string; key: string }
type Row = Record<string, string | null | undefined>
interface Reply { v?: number; kind?: 'osc' | 'xtc' | 'xt'; error?: string; base?: string; statuses?: Row[]; more?: boolean; orders?: Row[]; products?: Row[]; attributes?: Row[]; totals?: Row[]; history?: Row[]; stats?: Row[]; lands?: Row[] }
const PAGE = 50

const num = (v: string | null | undefined) => { try { return plain(dec(v || '0')) } catch { return '0' } }
const text = (v: string | null | undefined) => mend(String(v ?? '')).trim()
const has = (v: string) => v || undefined

function party(o: Row, who: 'billing_' | 'delivery_' | 'customers_', lands: Map<string, string>): ShopParty | undefined {
  const g = (k: string) => text(o[who + k]), name = g('name') || `${g('firstname')} ${g('lastname')}`.trim(), code = (g('country_iso_code_2') || g('country_code')).toUpperCase(), land = /^[A-Z]{2}$/.test(code) ? code : lands.get(text(o[`${who}country`]))
  const x: ShopParty = { name: has(name), company: has([g('company'), g('company_2')].filter(Boolean).join(' ')), street: has([g('street_address'), g('house_number')].filter(Boolean).join(' ')), street2: has([g('additional_info'), g('suburb')].filter(Boolean).join(', ')), zip: has(g('postcode')), city: has(g('city')), country: land }
  return x.name || x.company || x.street ? x : undefined
}
/** Eine Zeile mit allen Lesarten. Was der Shop wirklich meint, zeigt erst die Summe der Bestellung. */
function line(kind: Reply['kind'], p: Row, options: string): RoughLine {
  const qty = dec(num(p.products_quantity)), rate = dec(num(p.products_tax)), up = rate.plus(100).div(100), name = text(p.products_name), sums: RoughLine['sums'] = []
  const each = (net: ReturnType<typeof dec>, taxed: boolean) => { sums.push(taxed ? { net: plain(net.times(qty)), gross: plain(r2(net.times(up)).times(qty)) } : { net: plain(net.times(qty)) }); if (taxed && !qty.eq(1)) sums.push({ gross: plain(r2(net.times(qty).times(up))) }) }
  if (kind === 'xt') {
    // Einzelpreis ohne Steuer. Ob ein Rabatt schon abgezogen ist, zeigt die Summe.
    const net = dec(num(p.products_price)), taxed = p.allow_tax !== '0', off = dec(num(p.products_discount))
    each(net, taxed); if (off.gt(0)) each(net.times(dec(100).minus(off)).div(100), taxed)
  } else if (kind === 'xtc') {
    // Zeilensumme, mit Steuer, wenn der Kunde Preise mit Steuer sieht
    const f = dec(num(p.final_price)), put = (v: typeof f) => sums.push(p.allow_tax === '0' ? { net: plain(v) } : { gross: plain(v) })
    put(f); if (!qty.eq(1)) put(f.times(qty))
  } else { const f = dec(num(p.final_price)); each(f, true); sums.push({ gross: plain(f.times(qty)) }) }
  return { ref: String(p.orders_products_id), name: clean(name) + (options ? ` (${options})` : ''), sku: has(text(p.products_model)), gtin: has(text(p.products_ean)), qty: plain(qty), rate: plain(rate), sums }
}
/** Übersetzt eine Antwort in Bestellungen. */
export function readReply(j: Reply, base: string): Rough[] {
  const group = (l: Row[] | undefined, k = 'orders_id') => { const m = new Map<string, Row[]>(); for (const x of l ?? []) m.set(String(x[k]), [...(m.get(String(x[k])) ?? []), x]); return m }
  const products = group(j.products), attributes = group(j.attributes, 'orders_products_id'), totals = group(j.totals), history = group(j.history), stats = group(j.stats), lands = new Map((j.lands ?? []).map((l) => [text(l.name), text(l.code).toUpperCase()]))
  return (j.orders ?? []).map((o) => {
    const id = String(o.orders_id), rows = totals.get(id) ?? [], extras: RoughExtra[] = []
    let total: string | undefined, tax: string | undefined, voucher = dec(0)
    if (j.kind === 'xt') {
      const all = stats.get(id)?.[0]?.orders_stats_price
      if (all) total = num(all)
      rows.forEach((t, i) => {
        const net = dec(num(t.orders_total_price)).times(num(t.orders_total_quantity ?? '1')), rate = num(t.orders_total_tax), k = text(t.orders_total_key)
        if (totalKind(k) === 'extra' && !net.eq(0)) extras.push({ ref: `z${i}`, title: clean(text(t.orders_total_name)) || k, net: signed(k, plain(net)), ...(t.allow_tax === '0' ? {} : { gross: signed(k, plain(r2(net.times(dec(rate).plus(100)).div(100)))), rate }) })
      })
    } else rows.forEach((t, i) => {
      const cls = text(t.class), kind = totalKind(cls), v = num(t.value)
      if (kind === 'total') total = v
      else if (kind === 'tax') tax = plain(dec(tax ?? '0').plus(v))
      else if (kind === 'voucher') voucher = voucher.plus(dec(v).abs())
      else if (kind === 'extra' && !dec(v).eq(0)) { const s = signed(cls, v, text(t.text)); extras.push({ ref: `z${i}`, title: clean(text(t.title)) || cls, gross: s, net: s }) }
    })
    const lines = (products.get(id) ?? []).filter((p) => dec(num(p.products_quantity)).gt(0)).map((p) => line(j.kind, p, (attributes.get(String(p.orders_products_id)) ?? []).map((a) => `${clean(text(a.products_options))}: ${clean(text(a.products_options_values))}`).join(', ')))
    // osCommerce speichert Beträge in der Währung des Shops, die anderen in der Währung der Bestellung.
    const code = text(o.currency) || text(o.currency_code) || base || 'EUR', currency = j.kind === 'osc' && base ? base : code, pay = text(o.payment_class) || text(o.payment_code) || text(o.payment_method), sub = text(o.subpayment_code)
    return {
      ref: id, at: text(o.date_purchased), changed: text(o.nr_changed), status: String(o.orders_status), currency: currency.toUpperCase(), email: has(text(o.customers_email_address)), vatId: has(text(o.customers_vat_id) || text(o.customers_company_vat)),
      bill: party(o, 'billing_', lands) ?? party(o, 'customers_', lands), ship: party(o, 'delivery_', lands), pay: { id: sub ? `${pay}-${sub}` : pay, name: clean(text(o.payment_method)) || (sub ? `${pay} ${sub}` : pay) },
      history: (history.get(id) ?? []).map((h) => ({ status: String(h.orders_status_id), at: text(h.date_added) })), lines, extras, ...(total === undefined ? {} : { total }), ...(tax === undefined ? {} : { tax }), ...(voucher.gt(0) ? { voucher: plain(voucher) } : {}),
    }
  })
}
/** Deutsche Namen gehen vor, sonst zählt der erste. */
export function readStatuses(list: Row[]): { id: string; name: string }[] {
  const out = new Map<string, { id: string; name: string; de: boolean }>()
  for (const s of list) { const id = String(s.id), name = clean(text(s.name)), de = /^de/i.test(s.code ?? ''); if (name && (!out.has(id) || (de && !out.get(id)!.de))) out.set(id, { id, name, de }) }
  return [...out.values()].map(({ id, name }) => ({ id, name }))
}

export class Connector {
  access: ConnectorAccess
  private fetch: Fetch
  /** Pause vor einem neuen Versuch, im Test kürzer */ private beat: number
  private base = ''
  constructor(access: ConnectorAccess, fetch: Fetch) { this.access = access; this.fetch = fetch; this.beat = access.url.startsWith('https:') ? 1000 : 10 }
  private async ask(url: string, body: Record<string, string>, tries = 3): Promise<Reply> {
    const who = new URL(url).host
    for (let n = 0; ; n++) {
      const r = await this.fetch(`${url}/${this.access.file}`, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(90_000), headers: { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ key: this.access.key, ...body }).toString() }).catch(() => undefined)
      const t = r ? await r.text().catch(() => '') : '', j = ((): Reply | undefined => { try { const x = JSON.parse(t.replace(/^\ufeff/, '')) as unknown; return x && typeof x === 'object' ? x as Reply : undefined } catch { return undefined } })()
      if (r && r.ok && j?.v) return j
      if (j?.error === 'key') throw new AppError('shop_file_key')
      if (j?.error) throw new AppError(j.error === 'db' || j.error === 'mysqli' ? 'shop_file_db' : j.error === 'config' || j.error === 'tables' ? 'shop_file_place' : 'shop_reply', who)
      if (r && (r.status === 404 || r.status === 410 || (r.ok && /<html|<!doctype/i.test(t)))) throw new AppError('shop_file_missing', who)
      if (r && r.status < 500 && r.status !== 429) throw new AppError(r.status === 401 || r.status === 403 ? 'shop_file_blocked' : 'shop_reply', r.status === 401 || r.status === 403 ? who : `${who}, HTTP ${r.status}`)
      if (n >= tries) throw new AppError('shop_offline', who)
      await sleep(this.beat * 2 ** n)
    }
  }
  /** Prüft Adresse und Datei. Antwortet der Shop nur mit oder nur ohne www, gilt die Adresse, die antwortet. */
  async connect(): Promise<{ url: string; statuses: { id: string; name: string }[] }> {
    let first: unknown
    for (const url of variants(this.access.url)) {
      try { const statuses = await this.statuses(url, 0); this.access = { ...this.access, url }; return { url, statuses } } catch (e) { first ??= e; if (e instanceof AppError && !['shop_offline', 'shop_file_missing'].includes(e.code)) throw e }
    }
    throw first
  }
  /** Bestellstatus des Shops. Nebenbei erfährt das Programm seine Währung. */
  async statuses(url = this.access.url, tries?: number): Promise<{ id: string; name: string }[]> { const j = await this.ask(url, { do: 'hello' }, tries); this.base = text(j.base); return readStatuses(j.statuses ?? []) }
  /** Alle Bestellungen seit `from`, die sich seit `since` geändert haben, älteste zuerst. Beide in der Zeit des Shops. */
  async *orders(since: string, from: string): AsyncGenerator<{ list: Rough[]; until: string }> {
    for (let at = since, after = 0; ;) {
      const j = await this.ask(this.access.url, { do: 'orders', since: at, from, after: String(after), size: String(PAGE) }), list = readReply(j, this.base), last = j.orders?.at(-1)
      if (!last) return
      at = String(last.nr_changed); after = Number(last.orders_id)
      yield { list, until: at }
      if (!j.more) return
    }
  }
}
