/**
 * Shops aus der Familie von osCommerce: Gambio, modified, xt:Commerce und osCommerce selbst.
 * Sie speichern Beträge verschieden (mit oder ohne Steuer, je Stück oder je Zeile) und sagen es nicht dazu. Deshalb wird jede Lesart nachgerechnet.
 * Nur was mit Gesamtbetrag und Steuer der Bestellung übereinstimmt, wird ohne Rückfrage zur Rechnung.
 */
import type Big from 'big.js'
import { dec, m2, plain, r2 } from '../core/calc.ts'
import { settle, type ShopId, type ShopLine, type ShopOrder, type ShopParty } from './order.ts'

/** Was ein Status für die Rechnung bedeutet. `none`: Die Bestellung zählt noch nicht. */
export type StatusRole = 'open' | 'paid' | 'sent' | 'cancelled' | 'none'
export const STATUS_ROLES: readonly StatusRole[] = ['open', 'paid', 'sent', 'cancelled', 'none']
export interface ShopStatus { id: string; name: string; role: StatusRole }
/** `later`: Der Kunde zahlt erst nach der Lieferung. Bei allen anderen ist die Ware bezahlt, wenn sie hinausgeht. */
export interface ShopPay { id: string; name: string; later: boolean }
export interface Habits { statuses: ShopStatus[]; pays: ShopPay[] }

/** Betrag in beiden Lesarten. Fehlt eine, kommt sie nicht infrage. */
interface Sum { gross?: string; net?: string }
export interface RoughLine { ref: string; name: string; sku?: string; gtin?: string; qty: string; rate: string; /** Lesarten der Zeilensumme, die übliche zuerst */ sums: Sum[] }
export interface RoughExtra extends Sum { ref: string; title: string; rate?: string }
export interface Rough {
  ref: string; /** Zeitpunkt der Bestellung in der Zeit des Shops, JJJJ-MM-TT hh:mm:ss */ at: string; changed?: string; status: string; currency: string; email?: string; vatId?: string; bill?: ShopParty; ship?: ShopParty
  pay: { id: string; name: string }; history: { status: string; at: string }[]
  lines: RoughLine[]; extras: RoughExtra[]; /** Fehlt, wenn die Bestellung keinen Gesamtbetrag hat */ total?: string; /** Ausgewiesene Steuer, wenn der Shop sie nennt */ tax?: string; /** Mit einem Gutschein bezahlt */ voucher?: string
}

const low = (s: string) => s.trim().toLocaleLowerCase('de')
/** Vermutet die Bedeutung aus dem Namen. Der Nutzer kann sie in den Einstellungen ändern. */
export function guessRole(name: string): StatusRole {
  const s = low(name)
  if (/nicht best(ä|ae)tigt|not (yet )?confirmed|unvollst|incomplete|nicht abgeschlossen|tempor|fehlgeschlagen|failed|\bfehler\b|\berror\b/.test(s)) return 'none'
  if (/storn|abgebroch|abbruch|cancel|annul|widerruf|retour|returned|refund|erstattet|zurückgez/.test(s)) return 'cancelled'
  if (/unbezahlt|unpaid|nicht (bezahlt|versendet|verschickt|geliefert)|(zahlung|payment).*(offen|ausstehend|erwartet|pending|outstanding)|(wart|await).*(zahl|payment)|\bteil|partial/.test(s)) return 'open'
  if (/versendet|versandt|verschickt|geliefert|zugestellt|shipped|delivered|dispatched|abgeholt|abgeschlossen|complete|erledigt/.test(s)) return 'sent'
  if (/bezahlt|zahlung.*(eingegangen|erhalten|erfolgt)|zahlungseingang|payment received|\bpaid\b/.test(s)) return 'paid'
  return 'open'
}
/** Neue Status bekommen eine Vermutung, bekannte behalten, was der Nutzer festgelegt hat. */
export const mergeStatuses = (old: ShopStatus[] | undefined, now: { id: string; name: string }[]): ShopStatus[] => now.map((x) => ({ id: x.id, name: x.name, role: old?.find((o) => o.id === x.id)?.role ?? guessRole(x.name) }))
const isInvoice = (id: string, name: string) => /invoice|rechnung/i.test(`${id} ${name}`) && !/paypal|klarna|billpay|ratepay|unzer|heidelpay|payolution|afterpay|riverty|amazon|vorkasse/i.test(`${id} ${name}`)
export const guessPay = (p: { id: string; name: string }): ShopPay => ({ ...p, later: isInvoice(p.id, p.name) })
/** Barzahlung gehört in die Kasse, nicht hierher. */
export const isCashPay = (id: string) => /^(cash|cash_?on_?pickup|pickup|barzahlung)$/i.test(id)
/** Diese Zahlungen laufen schon beim Bestellen. */
const isInstant = (p: { id: string; name: string }) => /paypal|klarna|sofort|stripe|mollie|credit|kredit|visa|master|giropay|wero|amazon|apple|google|skrill|paydirekt|ideal/i.test(`${p.id} ${p.name}`)

/** Überschriften in Bestellungen tragen oft Doppelpunkt und HTML. */
export const clean = (s: unknown): string => String(s ?? '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&euro;/g, '€').replace(/\s+/g, ' ').trim().replace(/\s*:$/, '')

/** Art einer Zeile aus der Zusammenfassung der Bestellung. Was hier nicht steht, ist ein Zuschlag oder Abzug. */
export function totalKind(cls: string): 'total' | 'tax' | 'voucher' | 'skip' | 'extra' {
  const c = cls.toLowerCase().replace(/^ot_/, '')
  if (c === 'total') return 'total'
  if (c === 'tax') return 'tax'
  if (c === 'gv' || c === 'giftvoucher') return 'voucher'
  if (/^(subtotal|total)|^(paid|due|refund)$/.test(c)) return 'skip'
  return 'extra'
}
/** Abzüge stehen je nach Modul mit oder ohne Minus in der Datenbank. */
export function signed(cls: string, value: string, text?: string): string {
  const v = dec(value)
  return v.gt(0) && (/coupon|discount|rabatt|bonus/i.test(cls) || /^[^\d]*[-−–]\s*\d/.test(clean(text))) ? plain(v.neg()) : plain(v)
}

const sumBig = (l: Big[]) => l.reduce((s, x) => s.plus(x), dec(0))
/** Verteilt einen Abzug nach dem Wert auf die Artikel. */
function spread(amounts: Big[], off: Big): Big[] {
  const all = sumBig(amounts)
  if (off.eq(0) || all.lte(0)) return amounts.map(() => dec(0))
  const out = amounts.map((a) => r2(off.times(a).div(all))), top = amounts.reduce((m, a, i) => (a.gt(amounts[m]) ? i : m), 0)
  out[top] = out[top].plus(off.minus(sumBig(out)))
  return out
}
interface Reading { mode: 'gross' | 'net' | 'free'; items: Big[]; offs: Big[]; extras: { x: RoughExtra; amount: Big; rate?: string }[]; /** Steuer passt zur Bestellung */ sure: boolean }
const RATE = (r: string) => plain(dec(r || '0'))

/** Sucht die Lesart, die Gesamtbetrag und Steuer der Bestellung ergibt. */
function readSums(x: Rough): Reading | undefined {
  if (x.total === undefined) return undefined
  const total = dec(x.total).plus(x.voucher ?? '0'), tax = x.tax === undefined ? undefined : dec(x.tax), count = x.lines.length + x.extras.length, near = (a: Big, b: Big, n: number) => a.minus(b).abs().lte(dec('0.01').times(n)), rates = x.lines.map((l) => RATE(l.rate)), max = Math.max(1, ...x.lines.map((l) => l.sums.length))
  let close: Reading | undefined
  for (let i = 0; i < max; i++) for (const mode of ['gross', 'net', 'free'] as const) {
    const key = mode === 'gross' ? 'gross' : 'net', raw = x.lines.map((l) => (l.sums[i] ?? l.sums[0])[key]), more = x.extras.map((e) => e[key])
    if (raw.includes(undefined) || more.includes(undefined)) continue
    if (mode === 'net' ? !tax || tax.eq(0) : mode === 'free' && tax && !tax.eq(0)) continue
    const all = raw.map((v) => dec(v)), plus = x.extras.map((e, k) => ({ x: e, amount: dec(more[k]) })), sum = sumBig([...all, ...plus.map((e) => e.amount)]).plus(mode === 'net' ? tax! : 0)
    if (!near(sum, total, count)) continue
    const offs = spread(all, sumBig(plus.filter((e) => e.amount.lt(0)).map((e) => e.amount))), items = all.map((a, k) => a.plus(offs[k])), extras = plus.filter((e) => e.amount.gt(0)), base = { mode, items, offs }
    if (mode === 'free') return { ...base, extras: extras.map((e) => ({ ...e, rate: '0' })), sure: rates.every((r) => r === '0') || tax !== undefined || x.lines.every((l) => l.sums[0].gross === undefined) }
    const part = (a: Big, r: string) => (mode === 'net' ? a.times(r).div(100) : a.times(r).div(dec(r).plus(100))), own = sumBig(items.map((a, k) => part(a, rates[k]))), by = new Map<string, Big>()
    items.forEach((a, k) => by.set(rates[k], (by.get(rates[k]) ?? dec(0)).plus(a)))
    const order = [...by].sort((a, b) => b[1].cmp(a[1])).map(([r]) => r)
    if (!tax) return { ...base, extras: extras.map((e) => ({ ...e, rate: e.x.rate ?? (order.length === 1 ? order[0] : undefined) })), sure: true }
    // Welcher Satz gilt für Versand und Zuschläge? Der, mit dem die ausgewiesene Steuer aufgeht.
    const fits = (list: { amount: Big; rate?: string }[]) => near(own.plus(sumBig(list.map((e) => part(e.amount, e.rate ?? '0')))), tax, count + 2)
    for (const r of [...new Set([...order, '19', '0'])]) { const list = extras.map((e) => ({ ...e, rate: e.x.rate ?? r })); if (fits(list)) return { ...base, extras: list, sure: true } }
    // Manche Shops teilen den Versand nach dem Wert der Artikel auf die Sätze auf.
    const worth = sumBig(items)
    if (order.length > 1 && worth.gt(0)) {
      const list = extras.flatMap((e) => { let left = e.amount; return order.map((r, k) => { const a = k === order.length - 1 ? left : r2(e.amount.times(by.get(r)!).div(worth)); left = left.minus(a); return { x: { ...e.x, ref: `${e.x.ref}-${r}` }, amount: a, rate: r } }) }).filter((e) => e.amount.gt(0))
      if (fits(list)) return { ...base, extras: list, sure: true }
    }
    close ??= { ...base, extras: extras.map((e) => ({ ...e, rate: e.x.rate ?? order[0] })), sure: false }
  }
  return close
}

const day = (at: string) => at.slice(0, 10)
/** Macht aus den Angaben des Shops eine Bestellung. Ohne Ergebnis zählt sie noch nicht als Bestellung. */
export function readRough(shop: ShopId, x: Rough, h: Habits): ShopOrder | undefined {
  const role = (id: string) => h.statuses.find((s) => s.id === id)?.role ?? 'open', now = role(x.status)
  if (now === 'none') return undefined
  const r = readSums(x), voucher = dec(x.voucher ?? '0')
  const taxed = (a: Big, rate: string) => (r?.mode === 'net' ? r2(a.times(dec(rate).plus(100)).div(100)) : r2(a))
  // Passt keine Lesart, steht die übliche da. Die Summe stimmt dann nicht, und die Bestellung wartet auf einen Blick.
  const lines: ShopLine[] = x.lines.map((l, i) => {
    const rate = r?.mode === 'free' ? '0' : RATE(l.rate), a = r ? taxed(r.items[i], rate) : r2(dec(l.sums[0].gross ?? l.sums[0].net)), off = r ? taxed(r.offs[i].neg(), rate) : dec(0)
    return { ref: l.ref, kind: 'item', name: l.name, qty: l.qty, gross: m2(a), rate, ...(l.sku ? { sku: l.sku } : {}), ...(l.gtin ? { gtin: l.gtin } : {}), ...(off.gt(0) ? { off: m2(off) } : {}) }
  })
  for (const e of r?.extras ?? x.extras.map((y) => ({ x: y, amount: dec(y.gross ?? y.net), rate: y.rate }))) if (!e.amount.eq(0)) lines.push({ ref: e.x.ref, kind: 'ship', name: /versand|ship|geb(ü|ue)hr|zuschlag|fee/i.test(e.x.title) ? e.x.title : `Versand: ${e.x.title}`, qty: '1', gross: m2(taxed(e.amount, e.rate ?? '0')), ...(e.rate === undefined ? {} : { rate: e.rate }) })
  const gross = m2(x.total === undefined ? sumBig(lines.map((l) => dec(l.gross))) : dec(x.total).plus(voucher))
  const past = [...x.history].sort((a, b) => (a.at < b.at ? -1 : 1)), first = (k: StatusRole) => past.find((p) => role(p.status) === k)?.at, touched = x.changed ?? past.at(-1)?.at ?? x.at
  const shipped = now === 'sent' || now === 'paid' || now === 'cancelled' ? first('sent') : undefined, sent = shipped ?? (now === 'sent' ? touched : undefined)
  const pay = h.pays.find((p) => p.id === x.pay.id) ?? guessPay(x.pay), cash = isCashPay(pay.id), got = first('paid') ?? (now === 'paid' ? touched : undefined), by = cash ? 'Barzahlung' : pay.name || pay.id || 'Onlineshop'
  const paid = cash ? day(x.at) : got ? day(got) : pay.later || !sent ? undefined : isInstant(pay) ? day(x.at) : day(sent), part = voucher.gt(0)
  return {
    shop, ref: x.ref, number: x.ref, date: day(x.at), currency: x.currency, gross, lines: settle(lines, gross), refunds: [],
    ...(x.bill ? { bill: x.bill } : {}), ...(x.ship ? { ship: x.ship } : {}), ...(x.email ? { email: x.email } : {}), ...(x.vatId ? { vatId: x.vatId } : {}),
    ...(sent ? { sent: day(sent), ...(shipped ? {} : { guessed: true }) } : {}), ...(now === 'cancelled' ? { cancelled: true } : {}),
    ...(paid ? { paid: { on: paid, by: part ? `Gutschein und ${by}` : by } } : {}), ...((r && !r.sure) || x.total === undefined ? { odd: 'tax' as const } : part && !paid ? { odd: 'voucher' as const } : {}),
  }
}

/** Text, der doppelt als UTF-8 gespeichert wurde: aus „MÃ¼ller“ wird wieder „Müller“. */
const WIN = '€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ'
export function mend(s: string): string {
  if (!/[ÂÃ][\u0080-\u00bf€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]/.test(s)) return s
  const bytes: number[] = []
  for (const c of s) { const n = c.charCodeAt(0), w = WIN.indexOf(c); if (n < 256) bytes.push(n); else if (w >= 0) bytes.push(128 + w); else return s }
  try { return new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(bytes)) } catch { return s }
}
/** Adresse des Shops aus dem, was in der Adresszeile steht. Unverschlüsselt geht nichts hinaus, ausgenommen auf diesem Rechner. */
export function shopUrl(v: string): string | undefined {
  const s = v.trim(), here = /^(https?:\/\/)?(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(s)
  let u: URL
  try { u = new URL(/^https?:\/\//i.test(s) ? s : `${here ? 'http' : 'https'}://${s}`) } catch { return undefined }
  if (!here) { u.protocol = 'https:'; if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(u.hostname)) return undefined }
  const path = u.pathname.replace(/\/(admin|xtAdmin|api\.php)(\/.*)?$/i, '/').replace(/\/[^/]*\.(php|html?)$/i, '/').replace(/\/+$/, '')
  return `${u.protocol}//${u.host}${path}`
}
/** Der API-Token von Gambio nennt meist selbst, zu welchem Shop er gehört. */
export function gambioUrl(token: string): string | undefined {
  try { const iss = (JSON.parse(atob(token.trim().split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))) as { iss?: unknown }).iss; return typeof iss === 'string' && /\./.test(iss) ? shopUrl(iss) : undefined } catch { return undefined }
}
/** Mit und ohne www, falls der Shop nur unter einer der beiden Adressen antwortet */
export const variants = (url: string): string[] => { const m = /^(https:\/\/)(www\.)?(.+)$/.exec(url); return m ? [url, m[2] ? m[1] + m[3] : `${m[1]}www.${m[3]}`] : [url] }
