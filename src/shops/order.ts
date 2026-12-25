/** Bestellung aus einem Onlineshop, für alle Anbieter gleich, und der Weg von dort zur Rechnung. Beträge sind Endpreise in Euro. */
import type Big from 'big.js'
import { computeTotals, dec, localToday, m2, plain, r2 } from '../core/calc.ts'
import { abroadInEu, EU_RATES } from '../core/eu-rates.ts'
import { netOf } from '../core/goods.ts'
import { cleanVatId, isVatId } from '../core/ids.ts'
import { LEGAL } from '../core/legal-rules.ts'
import { ossCase, taxOf } from '../core/tax.ts'
import type { DocData, DocLine, Party, TaxCase } from '../core/types.ts'

export const SHOPS = ['shopify', 'amazon', 'gambio', 'xtcommerce', 'modified', 'oscommerce'] as const
export type ShopId = (typeof SHOPS)[number]
export const SHOP_NAMES: Record<ShopId, string> = { shopify: 'Shopify', amazon: 'Amazon', gambio: 'Gambio', xtcommerce: 'xt:Commerce', modified: 'modified', oscommerce: 'osCommerce' }
/** Diese Shops laufen auf dem Webspace des Nutzers. Das Programm liest sie über eine Datei, die er dort ablegt. */
export const FILE_SHOPS: readonly ShopId[] = ['xtcommerce', 'modified', 'oscommerce']
/** Nur Amazon stellt Rechnungen selbst zu. Bei allen anderen gehen sie per E-Mail an den Kunden. */
export const byMail = (shop: ShopId): boolean => shop !== 'amazon'
/** Diese Shops kennen keine Erstattungen und sagen nur über den Status, was mit einer Bestellung ist. */
export const STATUS_SHOPS: readonly ShopId[] = ['gambio', ...FILE_SHOPS]
/** Berechtigungen der Shopify-App. Ohne die letzten beiden fehlen Barcode und USt-IdNr., der Rest geht. */
export const SHOPIFY_SCOPES = ['read_orders', 'read_products', 'read_customers']

export interface ShopParty { name?: string; company?: string; street?: string; street2?: string; zip?: string; city?: string; country?: string; phone?: string }
export interface ShopLine {
  /** Kennung beim Anbieter, zugleich die Kennung der Rechnungszeile */ ref: string
  kind: 'item' | 'ship' | 'gift'; name: string; sku?: string; gtin?: string; qty: string
  /** Summe der Zeile mit Steuer nach allen Rabatten */ gross: string
  /** Abgezogener Rabatt, nur zur Erklärung */ off?: string
  /** Steuersatz in Prozent. Fehlt, wenn der Anbieter keinen nennt. */ rate?: string
}
export interface ShopRefund {
  ref: string; at: string; gross: string; lines: { ref: string; qty: string }[]; /** Ware kommt zurück ins Lager */ restock?: boolean; /** Steckt schon in den Beträgen der Bestellung */ in?: boolean
  /** Der Betrag ist nur ein Vorschlag und braucht eine Bestätigung */ guess?: boolean
  /** Kein Geld zurück, die unbezahlte Bestellung ist kleiner geworden */ less?: boolean
}
export interface ShopOrder {
  shop: ShopId; ref: string; number: string; /** Tag der Bestellung */ date: string; currency: string; gross: string; lines: ShopLine[]
  bill?: ShopParty; ship?: ShopParty; email?: string; vatId?: string; /** Bestellnummer des Kunden */ po?: string
  /** Tag des Versands. Ohne ihn ist noch nichts verschickt. */ sent?: string; /** `true`: Der Versandtag ist nur geschätzt. `false`: Der Nutzer hat ihn eingetragen. */ guessed?: boolean
  paid?: { on: string; by: string }; /** Betrag in der Währung des Kunden */ paidAs?: string
  cancelled?: boolean; test?: boolean; /** Der Marktplatz schreibt die Rechnung selbst */ billed?: boolean; /** Der Marktplatz führt die Steuer selbst ab */ collected?: boolean
  /** Land des Lagers, wenn nicht Deutschland */ from?: string; /** Versand aus dem Lager des Marktplatzes */ away?: boolean; /** Marktplatz des Anbieters, für das Hochladen der Rechnung */ market?: string
  /** `tax`: Die ausgewiesene Steuer passt nicht zu den Sätzen. `voucher`: Ein Teil ist mit Gutschein bezahlt, der Rest offen. */ odd?: 'tax' | 'voucher'
  /** Kennzeichen des Stands, damit nur geholt wird, was sich geändert hat */ mark?: string
  refunds: ShopRefund[]
}
/** Warum eine Bestellung einen Blick braucht */
export type ShopIssue = 'currency' | 'sum' | 'cash' | 'from' | 'collected' | 'ku_tax' | 'oss' | 'rate' | 'zero' | 'vatid' | 'b2b' | 'export' | 'own_vat' | 'address' | 'area' | 'tax' | 'voucher'
export interface Verdict { state: 'wait' | 'ready' | 'check'; why?: ShopIssue; detail?: string; /** Steuerfall je Zeile */ cases: TaxCase[] }
export interface Rules { small: boolean; oss: boolean; ownVat: boolean; /** Steuerfall des Artikels, wenn es ihn hier gibt */ caseOf(l: ShopLine): TaxCase | undefined }

/** Bar kassiert wird nur an einer Kasse. Die schreibt den Beleg, hier darf keiner entstehen. Das gilt auch, wenn nur ein Teil bar bezahlt ist. */
export const isCash = (o: ShopOrder): boolean => (o.paid?.by ?? '').split(' und ').some((x) => /^(cash|bar|barzahlung|bargeld)$|\b(cash|bar)\b.*(pickup|abholung)/i.test(x.trim()))
/** Gebiete, in denen eigene Steuerregeln gelten, obwohl das Land zur EU gehört oder umgekehrt */
const AREAS: Record<string, RegExp> = { DE: /^(27498|78266)$/, ES: /^(35|38|51|52)\d{3}$/, IT: /^(23041|2206[01])$/, GR: /^63086$/, FR: /^9[78]\d{3}$/, FI: /^22\d{3}$/, PT: /^9\d{3}/, MC: /^/, IM: /^/, GB: /^BT/i }
export const sumOf = (l: { gross: string }[]): Big => l.reduce((s, x) => s.plus(x.gross), dec(0))
/** Centdifferenzen aus der Rechnung des Anbieters gehen auf die größte Zeile. Mehr als ein Cent je Zeile ist kein Rundungsfehler. */
export function settle(lines: ShopLine[], total: string): ShopLine[] {
  const diff = dec(total).minus(sumOf(lines))
  if (diff.eq(0) || diff.abs().gt(dec('0.01').times(lines.length))) return lines
  const big = lines.reduce((a, b) => (dec(b.gross).gt(a.gross) ? b : a))
  return lines.map((l) => (l === big ? { ...l, gross: m2(dec(l.gross).plus(diff)) } : l))
}
export const landOf = (o: ShopOrder): string => o.ship?.country || o.bill?.country || 'DE'
const whole = (p?: ShopParty) => !!((p?.company || p?.name) && p.street && p.zip && p.city)

/** Entscheidet, ob aus der Bestellung ohne Rückfrage eine richtige Rechnung wird, und mit welcher Steuer. */
export function judge(o: ShopOrder, r: Rules): Verdict {
  const land = landOf(o), eu = abroadInEu(land), vat = isVatId(o.vatId) ? o.vatId : undefined, out: Verdict = { state: 'ready', cases: [] }
  const no = (why: ShopIssue, detail?: string) => { if (!out.why) { out.why = why; if (detail) out.detail = detail } }
  if (o.currency !== 'EUR') no('currency', o.currency)
  if (!sumOf(o.lines).eq(o.gross)) no('sum', m2(dec(o.gross).minus(sumOf(o.lines))))
  if (o.odd) no(o.odd)
  if (o.from && o.from !== 'DE') no('from', o.from)
  if (o.collected) no('collected')
  if (AREAS[land]?.test((o.ship ?? o.bill)?.zip?.replace(/\s/g, '') ?? '')) no('area')
  if (isCash(o)) no('cash')
  const std: TaxCase = r.small ? 'KU' : 'S19'
  out.cases = o.lines.map((l): TaxCase => {
    // Versand und Verpackung folgen dem Artikel mit dem höchsten Wert, wenn der Shop keinen Satz nennt.
    const top = l.kind === 'item' ? l : o.lines.filter((x) => x.kind === 'item').sort((a, b) => dec(b.gross).cmp(a.gross))[0], own = (top && r.caseOf(top)) ?? std
    if (r.small) { if (l.rate && l.rate !== '0') no('ku_tax'); return 'KU' }
    if (land === 'DE') {
      if (l.rate === undefined) return own
      if (l.rate === '19') return 'S19'
      if (l.rate === '7') return 'S7'
      if (l.rate === '0' && taxOf(own).rate === '0') return own
      if (dec(l.gross).eq(0)) return std
      no(l.rate === '0' ? 'zero' : 'rate', `${l.rate} %`); return std
    }
    // Eine Beigabe folgt der bezahlten Ware.
    if (dec(l.gross).eq(0) && o.lines.some((x) => !dec(x.gross).eq(0))) return 'Z0'
    if (eu) {
      if (l.rate === '0' && !dec(l.gross).eq(0)) { if (!vat) no('vatid'); return 'IC' }
      if (l.rate === undefined) {
        if (vat) no('b2b')
        if (!r.oss) return own
        // Welcher ermäßigte Satz im anderen Land gilt, hängt von der Ware ab.
        if (taxOf(own).rate !== '19') no('rate', land)
        return ossCase(land, EU_RATES[land][0])
      }
      // Über OSS werden nur Verkäufe an Privatkunden gemeldet.
      if (r.oss && EU_RATES[land].includes(l.rate)) { if (vat) no('b2b'); return ossCase(land, l.rate) }
      if (!r.oss && (l.rate === '19' || l.rate === '7')) return l.rate === '19' ? 'S19' : 'S7'
      no(!r.oss && EU_RATES[land].includes(l.rate) ? 'oss' : 'rate', `${l.rate} %`); return std
    }
    if (l.rate !== undefined && l.rate !== '0') no('export', land)
    return 'EX'
  })
  if (land !== 'DE' && !r.small) { const top = o.lines.reduce((a, l, i) => (dec(l.gross).gt(o.lines[a].gross) ? i : a), 0); out.cases = out.cases.map((c, i) => (dec(o.lines[i].gross).eq(0) ? out.cases[top] : c)) }
  if (out.cases.some((c) => c === 'IC' || c === 'EX') && !r.ownVat) no('own_vat')
  if (!whole(o.bill ?? o.ship) && !isSmall(o, out.cases)) no('address')
  out.state = !o.sent ? 'wait' : out.why ? 'check' : 'ready'
  return out
}
/** Bis 250 Euro darf die Anschrift fehlen (§ 33 UStDV), aber nicht beim Versand über die Grenze. */
const isSmall = (o: ShopOrder, cases: TaxCase[]) => dec(o.gross).lte(LEGAL.smallInvoiceLimit) && landOf(o) === 'DE' && cases.every((c) => ['S19', 'S7', 'KU', 'Z0', 'E4'].includes(c))

const party = (p: ShopParty | undefined, o: ShopOrder): Party => {
  const vatId = isVatId(o.vatId) ? cleanVatId(o.vatId) : undefined, firm = p?.company?.trim()
  return { name: firm || p?.name?.trim() || '', ...(firm && p?.name?.trim() && p.name.trim() !== firm ? { contactName: p.name.trim() } : {}), street: p?.street, street2: p?.street2, zip: p?.zip, city: p?.city, country: p?.country || landOf(o), ...(vatId ? { vatId } : {}), ...(o.email ? { email: o.email } : {}), ...(firm || vatId ? {} : { isPrivate: true }) }
}
const place = (p?: ShopParty) => [p?.company, p?.name, p?.street, p?.street2, p?.zip, p?.city, p?.country].map((x) => x?.trim().toLowerCase() ?? '').join('|')
const deDate = (iso: string) => iso.split('-').reverse().join('.')
/** Einzelpreis mit so vielen Stellen, dass Menge mal Preis wieder genau die Zeilensumme ergibt */
export const unitGross = (gross: string, qty: string): string => { const u = dec(gross).div(qty); for (let n = 2; n < 8; n++) { const x = u.round(n); if (r2(x.times(qty)).eq(gross)) return x.toFixed(2).length > plain(x).length ? x.toFixed(2) : plain(x) } return plain(u.round(8)) }

/** Baut die Rechnung zu einer Bestellung. `base` ist ein leerer Entwurf mit den Vorgaben der Firma. */
export function orderDoc(o: ShopOrder, cases: TaxCase[], base: DocData, x: { today: string; /** Zahlungsziel, wenn noch offen */ due: string; small: string; product(l: ShopLine): { id: number; unit: string } | undefined }): DocData {
  const bill = o.bill ?? o.ship, partner = party(bill, o), far = o.ship && o.bill && place(o.ship) !== place(o.bill) ? o.ship : undefined
  const lines = o.lines.map((l, i): DocLine => {
    const taxCase = cases[i], gross = unitGross(l.gross, l.qty), p = l.kind === 'item' ? x.product(l) : undefined
    return { id: l.ref, name: l.name.trim(), qty: l.qty, unit: p?.unit === 'C62' || !p ? 'C62' : p.unit, unitPrice: netOf(gross, taxCase), gross, taxCase, ...(l.sku ? { articleNo: l.sku } : {}), ...(p ? { productId: p.id } : {}), ...(l.off && dec(l.off).gt(0) ? { description: `Rabatt von ${m2(dec(l.off)).replace('.', ',')} € ist abgezogen` } : {}) }
  })
  const small = !whole(bill) && isSmall(o, cases)
  return {
    ...base, kind: small ? 'small' : 'invoice', lines, prices: 'gross', partner: small && !partner.name ? { name: '', country: 'DE', ...(o.email ? { email: o.email } : {}) } : partner,
    date: x.today, serviceDate: o.sent && o.sent <= x.today ? o.sent : x.today, orderRef: o.po || o.number, intro: `Ihre Bestellung ${o.number} vom ${deDate(o.date)} bei ${SHOP_NAMES[o.shop]}`,
    ...(o.paid && o.paidAs ? { closing: `Bezahlt in der Währung des Kunden: ${o.paidAs}` } : {}), ...(small ? { templateId: x.small } : {}),
    ...(far ? { deliverTo: { name: far.company || far.name || partner.name, street: far.street, street2: far.street2, zip: far.zip, city: far.city, country: far.country || 'DE' } } : {}),
    ...(o.paid ? { payment: 'card' as const, paidOn: o.paid.on > x.today ? x.today : o.paid.on, paidBy: o.paid.by, dueDate: x.today } : { payment: 'transfer' as const, dueDate: x.due }),
    eformat: small || partner.isPrivate ? 'pdf' : 'zugferd', ...(o.away ? { noStock: true } : {}),
  }
}
/** Macht aus dem Entwurf einer Rechnungskorrektur die Erstattung des Shops. Zeilen, die der Shop nennt, kommen mit ihrer Menge; was übrig bleibt, verteilt sich nach dem Anteil der Steuersätze. */
export function refundDoc(draft: DocData, src: DocData, x: ShopRefund, number: string): DocData {
  const lines: DocLine[] = x.lines.flatMap(({ ref, qty }) => { const l = src.lines.find((s) => s.id === ref); return l ? [{ ...l, id: `${ref}-r`, trace: undefined, qty: dec(qty).gt(l.qty) ? l.qty : qty, returns: ref }] : [] })
  const total = (l: DocLine[]) => dec(l.length ? computeTotals({ lines: l, prices: 'gross' }).gross : '0')
  // Oft kommt nur der Versand dazu. Dann steht er auch so da.
  const ship = src.lines.filter((l) => !x.lines.some((y) => y.ref === l.id) && !l.articleNo && !l.productId && /^(Versand|Geschenk)/.test(l.name)), left = dec(x.gross).minus(total(lines))
  if (ship.length && left.eq(total(ship))) lines.push(...ship.map((l) => ({ ...l, id: `${l.id}-r`, trace: undefined, returns: l.id })))
  const rest = dec(x.gross).minus(total(lines))
  if (!rest.eq(0)) {
    const by = new Map<TaxCase, Big>(), base = lines.length ? lines : src.lines
    for (const l of base) by.set(l.taxCase, (by.get(l.taxCase) ?? dec(0)).plus(total([l])))
    const all = [...by.values()].reduce((s, b) => s.plus(b), dec(0)), list = [...by].filter(([, b]) => !b.eq(0))
    let open = rest
    list.forEach(([taxCase, b], i) => { const g = i === list.length - 1 ? open : r2(rest.times(b).div(all)); open = open.minus(g); if (!g.eq(0)) lines.push({ id: `rest-${i}`, name: rest.gt(0) ? 'Preisnachlass' : 'Einbehalt bei der Erstattung', qty: '1', unit: 'C62', unitPrice: netOf(g, taxCase), gross: m2(g), taxCase }) })
  }
  return { ...draft, lines, prices: 'gross', shipping: undefined, docDiscountPct: undefined, restock: !!x.restock, reason: `Erstattung zur Bestellung ${number}`, orderRef: src.orderRef }
}
/** Tag eines Zeitpunkts in der Zeit dieses Rechners */
export const dayOf = (at: string): string => localToday(new Date(at))
