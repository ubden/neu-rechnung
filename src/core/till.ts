/**
 * Kassenbelege nach DSFinV-K 2.4: Steuerschlüssel, Vorgangsdaten für die TSE, Prüfwert als QR-Code und Summen für den Tagesabschluss.
 * Reine Rechenregeln ohne Datenbank und Netz.
 */
import type { CardNote, DocData, TaxCase, TillMark } from './types.ts'
import { computeTotals, dec, lineGross, m2, plain, r2, taxIn } from './calc.ts'
import { unitLabel } from './units.ts'

/** Fassung der DSFinV-K, nach der exportiert wird. 3.0 ist erst für Aufzeichnungen ab 2029 Pflicht. */
export const DSFINVK = '2.4'
export const PROCESS_TYPE = 'Kassenbeleg-V1'

export type GvType = 'Umsatz' | 'Pfand' | 'PfandRueckzahlung' | 'Forderungsentstehung' | 'Forderungsaufloesung' | 'Anfangsbestand' | 'Privatentnahme' | 'Privateinlage' | 'Geldtransit' | 'Einzahlung' | 'Auszahlung' | 'DifferenzSollIst'
/** Was an der Kasse geschah. Danach richten sich Beschriftung, Ausdruck und Buchung. */
export type BonKind = 'sale' | 'cancel' | 'return' | 'settle' | 'opening' | 'count' | 'bank_out' | 'bank_in' | 'private_out' | 'private_in' | 'expense' | 'income' | 'undo' | 'abort'
export type MoveKind = Extract<BonKind, 'bank_out' | 'bank_in' | 'private_out' | 'private_in' | 'expense' | 'income'>
export interface VatPart { key: number; gross: string; net: string; tax: string }
export interface BonLine {
  text: string; gv: GvType; /** Genauere Bezeichnung des Geschäftsvorfalls */ name?: string; qty: string; unit?: string; /** Einzelpreis mit Steuer */ price: string
  vat: VatPart[]; articleNo?: string; gtin?: string; group?: string
  /** Grundpreis und Rabatt, wenn der Betrag der Zeile schon ermäßigt ist */ parts?: ({ type: 'base_amount' | 'discount' } & VatPart)[]
}
export interface BonPay { type: 'Bar' | 'Unbar'; name: string; amount: string; /** Genauere Zahlungsart der DSFinV-K, bekannt nur bei angeschlossenem Kartengerät */ card?: 'ECKarte' | 'Kreditkarte' }
/** Bezug auf einen früheren Bon dieser Kasse oder auf eine Rechnung, die nicht an der Kasse entstand */
export interface BonRef { bon?: number; invoice?: string }
export interface BonPartner { name: string; id?: string; street?: string; zip?: string; city?: string; country?: string; vatId?: string; isPrivate?: boolean }
export interface Bon {
  type: 'Beleg' | 'AVBelegabbruch'; kind: BonKind; storno?: boolean; start: string; end: string; operator: string; gross: string
  lines: BonLine[]; vat: VatPart[]; pays: BonPay[]; refs: BonRef[]; partner?: BonPartner; note?: string; /** Nummer des Belegs, den der Kunde bekommt */ number?: string
  /** Kartenzahlung zu einem Vorgang ohne eigenen Beleg */ card?: CardNote
  /** Programmversion. Wechselt sie, gehört ein Abschluss dazwischen, weil sie zu den Stammdaten zählt. */ sw: string
}
/** Was die TSE zu einem Vorgang geliefert hat. Ohne Signatur steht in `error`, warum sie fehlt. */
export interface BonTse { tseId: number; tx?: number; start?: string; end?: string; counter?: number; signature?: string; type?: string; data?: string; qr?: string; error?: string }

// ---- Steuer ----
/** Schlüssel nach Anlage 2 der DSFinV-K. Ab 1000 darf jeder Hersteller eigene vergeben. */
const KEY: Record<TaxCase, number> = { S19: 1, S7: 2, Z0: 8, KU: 6, E4: 6, EX: 6, IC: 6, O: 5, RC13B: 1001, RC_EU: 1001, TRIANGLE: 1001, MARGIN_USED: 1002, MARGIN_ART: 1002, MARGIN_ANTIQUE: 1002, TRAVEL: 1003 }
export const vatKey = (t: TaxCase): number => KEY[t]
export const VAT_KEYS: Record<number, { rate: string; text: string }> = {
  1: { rate: '19', text: 'Allgemeiner Steuersatz (§ 12 Abs. 1 UStG)' }, 2: { rate: '7', text: 'Ermäßigter Steuersatz (§ 12 Abs. 2 UStG)' }, 5: { rate: '0', text: 'Nicht steuerbar' }, 6: { rate: '0', text: 'Umsatzsteuerfrei' }, 8: { rate: '0', text: 'Steuersatz 0 % (§ 12 Abs. 3 UStG)' },
  1001: { rate: '0', text: 'Steuerschuld des Leistungsempfängers (§ 13b UStG)' }, 1002: { rate: '0', text: 'Differenzbesteuerung (§ 25a UStG)' }, 1003: { rate: '0', text: 'Reiseleistungen (§ 25 UStG)' },
}
export const NO_VAT = 5
export const part = (key: number, gross: string): VatPart => { const tax = taxIn(gross, VAT_KEYS[key].rate); return { key, gross: m2(dec(gross)), net: m2(dec(gross).minus(tax)), tax } }
const sum = (l: string[]) => m2(l.reduce((s, x) => s.plus(dec(x)), dec(0)))
const flip = (v: string) => m2(dec(v).neg())
const flipPart = <T extends VatPart>(p: T): T => ({ ...p, gross: flip(p.gross), net: flip(p.net), tax: flip(p.tax) })
/** Fasst Steuerbeträge je Schlüssel zusammen */
export function mergeVat(parts: VatPart[]): VatPart[] {
  const by = new Map<number, VatPart>()
  for (const p of parts) { const x = by.get(p.key); by.set(p.key, x ? { key: p.key, gross: sum([x.gross, p.gross]), net: sum([x.net, p.net]), tax: sum([x.tax, p.tax]) } : { ...p }) }
  return [...by.values()].sort((a, b) => a.key - b.key)
}

// ---- Bon bauen ----
/** Setzt Summen und Steuer aus den Zeilen. Zahlungen über null Euro entfallen. */
export function bon(x: Omit<Bon, 'gross' | 'vat' | 'type' | 'refs'> & Partial<Pick<Bon, 'type' | 'refs'>>): Bon {
  const { lines, pays } = x
  return { type: 'Beleg', refs: [], ...x, gross: sum(lines.flatMap((l) => l.vat.map((v) => v.gross))), vat: mergeVat(lines.flatMap((l) => l.vat)), pays: pays.filter((p) => !dec(p.amount).eq(0)) }
}
/** Jeder Bon muss aufgehen: Was die Zeilen ergeben, ist auch bezahlt oder steht als Forderung in einer eigenen Zeile. */
export const balanced = (b: Pick<Bon, 'gross' | 'pays' | 'type'>): boolean => b.type !== 'Beleg' || dec(b.gross).eq(dec(sum(b.pays.map((p) => p.amount))))
export const cashOf = (b: Pick<Bon, 'pays'>): string => sum(b.pays.filter((p) => p.type === 'Bar').map((p) => p.amount))

const isDeposit = (l: DocData['lines'][number]) => !l.productId && l.name.startsWith('Pfand ')
/** Zeilen eines Verkaufs- oder Korrekturbelegs. Die Beträge kommen aus derselben Rechnung wie der gedruckte Beleg. */
export function docLines(d: DocData, info: (l: DocData['lines'][number]) => { gtin?: string; group?: string } = () => ({})): BonLine[] {
  const t = computeTotals(d), back = d.kind === 'credit_note'
  return d.lines.map((l, i): BonLine => {
    const key = vatKey(l.taxCase), gross = t.lines[i].gross!, net = t.lines[i].net, whole: VatPart = { key, gross, net, tax: m2(dec(gross).minus(net)) }, vat = back ? flipPart(whole) : whole
    const raw = m2(r2(dec(l.qty).times(lineGross(l)))), cut = !dec(raw).eq(dec(gross)), base = part(key, back ? flip(raw) : raw)
    return {
      text: l.name, gv: isDeposit(l) ? (back ? 'PfandRueckzahlung' : 'Pfand') : 'Umsatz', qty: back ? plain(dec(l.qty).neg()) : l.qty, unit: l.unit === 'C62' ? undefined : unitLabel(l.unit), price: m2(r2(lineGross(l))), vat: [vat], articleNo: l.articleNo, ...info(l),
      ...(cut ? { parts: [{ type: 'base_amount' as const, ...base }, { type: 'discount' as const, key, gross: m2(dec(vat.gross).minus(base.gross)), net: m2(dec(vat.net).minus(base.net)), tax: m2(dec(vat.tax).minus(base.tax)) }] } : {}),
    }
  })
}
/** Zeile ohne Ware, etwa eine Entnahme oder eine offene Forderung */
export const flat = (text: string, gv: GvType, gross: string, vat: VatPart[] = [part(NO_VAT, gross)], name?: string): BonLine => ({ text, gv, ...(name ? { name } : {}), qty: '1', price: m2(dec(gross)), vat })
/** Kehrt einen Bon um. Der ursprüngliche bleibt, wie er ist. */
export const reversed = (b: Bon): Pick<Bon, 'lines' | 'pays'> => ({
  lines: b.lines.map((l) => ({ ...l, qty: plain(dec(l.qty).neg()), vat: l.vat.map(flipPart), ...(l.parts ? { parts: l.parts.map(flipPart) } : {}) })),
  pays: b.pays.map((p) => ({ ...p, amount: flip(p.amount) })),
})

// ---- TSE ----
/** Brutto je Steuersatz in der festen Reihenfolge des Anhangs I: 19 %, 7 %, § 24 (Nr. 3), § 24 (Nr. 1), 0 % */
const bucket = (key: number): number => (key >= 1 && key <= 4 ? key - 1 : 4)
export function processData(b: Pick<Bon, 'type' | 'vat' | 'pays'>): string {
  const real = b.type === 'Beleg', g = [0, 1, 2, 3, 4].map((i) => sum(real ? b.vat.filter((v) => bucket(v.key) === i).map((v) => v.gross) : []))
  const pay = (['Bar', 'Unbar'] as const).map((t) => [t, sum(b.pays.filter((p) => p.type === t).map((p) => p.amount))] as const).filter(([, a]) => real && !dec(a).eq(0))
  return `${b.type}^${g.join('_')}^${pay.map(([t, a]) => `${a}:${t}`).join('_')}`
}
/** Ersetzt nach § 6 Satz 2 KassenSichV die Klarschriftangaben der TSE auf dem Beleg */
export const qrText = (q: { register: string; type: string; data: string; tx: number; counter: number; start: string; end: string; algorithm: string; timeFormat: string; signature: string; publicKey: string }): string =>
  ['V0', q.register, q.type, q.data, q.tx, q.counter, q.start, q.end, q.algorithm, q.timeFormat, q.signature, q.publicKey].join(';')
/** Seriennummer der Kasse. Schräg- und Unterstrich sind nicht erlaubt. */
export const validRegister = (s: string): boolean => /^(?!\s)[A-Za-z0-9 '()+,\-.:=?]{1,70}(?<!\s)$/.test(s)

// ---- Zeit ----
const two = (n: number) => String(n).padStart(2, '0')
/** Ortszeit mit Abstand zu UTC nach RFC 3339 */
export function localIso(d: Date): string {
  const o = -d.getTimezoneOffset(), a = Math.abs(o)
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}${o < 0 ? '-' : '+'}${two(Math.floor(a / 60))}:${two(a % 60)}`
}
export const unixIso = (s: number): string => new Date(s * 1000).toISOString()
/** Tag und Uhrzeit für den Ausdruck. `iso` darf Ortszeit oder UTC sein. */
export const clock = (iso: string, seconds = true): string => { const l = localIso(new Date(iso)); return `${l.slice(8, 10)}.${l.slice(5, 7)}.${l.slice(0, 4)} ${l.slice(11, seconds ? 19 : 16)}` }

// ---- Tagesabschluss ----
export interface GvSum extends VatPart { gv: GvType; name: string }
export interface PaySum { type: string; name: string; amount: string }
export interface TillSums {
  /** Umsätze und Geldbewegungen je Art und Steuerschlüssel */ cases: GvSum[]; pays: PaySum[]; total: string; /** Bargeld in der Lade, also einschließlich Anfangsbestand */ cash: string
  /** Steuer auf die Umsätze ohne reine Geldbewegungen */ vat: VatPart[]; turnover: string; receipts: number; sales: number; returns: number; cancels: number; aborted: number; unsigned: number
}
const SALES = new Set<GvType>(['Umsatz', 'Pfand', 'PfandRueckzahlung'])
export function closingSums(list: { bon: Bon; signed: boolean }[]): TillSums {
  const real = list.filter((x) => x.bon.type === 'Beleg').map((x) => x.bon), cases = new Map<string, GvSum>(), pays = new Map<string, PaySum>()
  for (const b of real) {
    for (const l of b.lines) for (const v of l.vat) { const k = `${l.gv}|${l.name ?? ''}|${v.key}`, x = cases.get(k); cases.set(k, x ? { ...x, gross: sum([x.gross, v.gross]), net: sum([x.net, v.net]), tax: sum([x.tax, v.tax]) } : { gv: l.gv, name: l.name ?? '', ...v }) }
    for (const p of b.pays) { const type = p.card ?? p.type, k = `${type}|${p.name}`, x = pays.get(k); pays.set(k, { type, name: p.name, amount: sum([x?.amount ?? '0', p.amount]) }) }
  }
  const all = [...cases.values()], paid = [...pays.values()].sort((a, b) => a.type.localeCompare(b.type) || a.name.localeCompare(b.name)), sold = all.filter((c) => SALES.has(c.gv)), n = (f: (b: Bon) => boolean) => real.filter(f).length
  return {
    cases: all, pays: paid, total: sum(paid.map((p) => p.amount)), cash: sum(paid.filter((p) => p.type === 'Bar').map((p) => p.amount)), vat: mergeVat(sold.map(({ key, gross, net, tax }) => ({ key, gross, net, tax }))), turnover: sum(sold.map((c) => c.gross)),
    receipts: real.length, sales: n((b) => b.kind === 'sale'), returns: n((b) => b.kind === 'return'), cancels: n((b) => !!b.storno), aborted: list.length - real.length, unsigned: list.filter((x) => !x.signed).length,
  }
}

/** Passende Scheine über dem Betrag, damit niemand den gegebenen Betrag tippen muss */
export function notes(total: string): string[] {
  const t = dec(total), out: string[] = []
  for (const n of [5, 10, 20, 50, 100, 200]) { const up = t.div(n).round(0, 3).times(n); if (up.gt(t) && !out.includes(m2(up))) out.push(m2(up)) }
  return out.sort((a, b) => Number(a) - Number(b)).slice(0, 4)
}

export const TEST_NOTE = 'TESTBELEG, kein gültiger Kassenbeleg'
/** Zeilen über Kasse und TSE für den gedruckten Beleg (§ 6 KassenSichV) */
export function tillText(t: TillMark): string[] {
  const l = [`Beginn ${clock(t.start)}, Ende ${clock(t.end)}`, `Kassenbeleg ${t.nr}, Kasse ${t.register}`]
  if (t.outage) return [...l, 'TSE ausgefallen, Beleg ohne Signatur']
  // Der QR-Code ersetzt Seriennummer, Signaturzähler und Prüfwert der TSE (§ 6 Satz 2 KassenSichV).
  return [...l, `TSE-Transaktion ${t.tx}`, ...(t.qr ? [] : [`Signaturzähler ${t.counter}`, `TSE ${t.tse}`, `Prüfwert ${t.signature}`])]
}
