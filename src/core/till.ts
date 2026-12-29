/**
 * Kassenbelege früherer Versionen (bis 0.8), aufgebaut nach DSFinV-K 2.4. Neue entstehen nicht mehr.
 * Die alten müssen lesbar und auswertbar bleiben, solange die Aufbewahrungsfrist läuft. Reine Rechenregeln ohne Datenbank und Netz.
 */
import type { CardNote } from './types.ts'
import { dec, m2 } from './calc.ts'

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
/** Angaben zur Technischen Sicherheitseinrichtung (TSE), mit der die Belege signiert wurden */
export interface TseInfo {
  /** Seriennummer in Hexadezimalschreibweise */ serial: string; publicKey: string; algorithm: string; timeFormat: string; encoding: string; certificate: string
  /** Zertifizierungsnummer des BSI, etwa BSI-K-TR-0717-2025 */ certId: string
  /** Zugang zum Ausprobieren: Signaturen gelten nicht */ test: boolean
  /** Bauform, ohne Angabe eine Cloud-TSE */ form?: 'usb' | 'sd'; /** Das Zertifikat gilt bis zu diesem Tag */ until?: string
}
/** Was die TSE zu einem Vorgang geliefert hat. Ohne Signatur steht in `error`, warum sie fehlt. */
export interface BonTse { tseId: number; tx?: number; start?: string; end?: string; counter?: number; signature?: string; type?: string; data?: string; qr?: string; error?: string }

// ---- Steuer ----
/** Schlüssel nach Anlage 2 der DSFinV-K. Ab 1000 darf jeder Hersteller eigene vergeben. */
export const VAT_KEYS: Record<number, { rate: string; text: string }> = {
  1: { rate: '19', text: 'Allgemeiner Steuersatz (§ 12 Abs. 1 UStG)' }, 2: { rate: '7', text: 'Ermäßigter Steuersatz (§ 12 Abs. 2 UStG)' }, 5: { rate: '0', text: 'Nicht steuerbar' }, 6: { rate: '0', text: 'Umsatzsteuerfrei' }, 8: { rate: '0', text: 'Steuersatz 0 % (§ 12 Abs. 3 UStG)' },
  1001: { rate: '0', text: 'Steuerschuld des Leistungsempfängers (§ 13b UStG)' }, 1002: { rate: '0', text: 'Differenzbesteuerung (§ 25a UStG)' }, 1003: { rate: '0', text: 'Reiseleistungen (§ 25 UStG)' },
}
export const NO_VAT = 5
const sum = (l: string[]) => m2(l.reduce((s, x) => s.plus(dec(x)), dec(0)))
/** Fasst Steuerbeträge je Schlüssel zusammen */
function mergeVat(parts: VatPart[]): VatPart[] {
  const by = new Map<number, VatPart>()
  for (const p of parts) { const x = by.get(p.key); by.set(p.key, x ? { key: p.key, gross: sum([x.gross, p.gross]), net: sum([x.net, p.net]), tax: sum([x.tax, p.tax]) } : { ...p }) }
  return [...by.values()].sort((a, b) => a.key - b.key)
}

// ---- Zeit ----
const two = (n: number) => String(n).padStart(2, '0')
/** Ortszeit mit Abstand zu UTC nach RFC 3339 */
export function localIso(d: Date): string {
  const o = -d.getTimezoneOffset(), a = Math.abs(o)
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}${o < 0 ? '-' : '+'}${two(Math.floor(a / 60))}:${two(a % 60)}`
}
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
