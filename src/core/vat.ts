/** Umsatzsteuer-Voranmeldung: Felder des amtlichen Vordrucks USt 1 A, Zeiträume, Fristen und die Datei für Mein ELSTER. */
import type Big from 'big.js'
import { addDays, dec, m2, r2 } from './calc.ts'
import { fold, type CategoryId } from './categories.ts'
import { ossOf } from './tax.ts'
import type { Lang3, TaxCase } from './types.ts'

const l = (de: string, tr: string, en: string): Lang3 => ({ de, tr, en })
export interface VatField {
  /** Kennzahl des Betrags, bei Leistungen nach § 13b die Bemessungsgrundlage */
  kz: string
  /** Zeile im Vordruck 2026 */
  line: number
  /** `net`: volle Euro ohne Steuer, `tax`: Steuer mit Cent */
  unit: 'net' | 'tax'
  /** Satz, nach dem die Steuer aus der Bemessungsgrundlage folgt */
  rate?: '19' | '7'
  /** Kennzahl der Steuer, wenn der Vordruck sie als eigenes Feld verlangt */
  taxKz?: string
  /** Zählt zur Summe: Umsatzsteuer (1), Vorsteuer und Abzüge (-1), nur Information (0) */
  sign: 1 | -1 | 0
  /** Lässt sich als eigener Betrag eintragen */
  own?: true
  label: Lang3
}
export const VAT_FIELDS: readonly VatField[] = [
  { kz: '81', line: 13, unit: 'net', rate: '19', sign: 1, own: true, label: l('Umsätze zu 19 %', '%19 KDV’li satışlar', 'Sales at 19 %') },
  { kz: '86', line: 14, unit: 'net', rate: '7', sign: 1, own: true, label: l('Umsätze zu 7 %', '%7 KDV’li satışlar', 'Sales at 7 %') },
  { kz: '87', line: 15, unit: 'net', sign: 0, label: l('Umsätze zu 0 % (Photovoltaik)', '%0 KDV’li satışlar (fotovoltaik)', 'Sales at 0 % (photovoltaics)') },
  { kz: '35', line: 16, unit: 'net', taxKz: '36', sign: 1, label: l('Umsätze zu anderen Steuersätzen', 'Diğer oranlardaki satışlar', 'Sales at other rates') },
  { kz: '41', line: 19, unit: 'net', sign: 0, label: l('Innergemeinschaftliche Lieferungen', 'AB içi teslimler', 'Intra-EU supplies of goods') },
  { kz: '43', line: 22, unit: 'net', sign: 0, own: true, label: l('Steuerfreie Umsätze mit Vorsteuerabzug, etwa Ausfuhr', 'İndirim hakkı veren KDV’siz satışlar, örneğin ihracat', 'Exempt sales with input tax deduction, such as exports') },
  { kz: '48', line: 23, unit: 'net', sign: 0, own: true, label: l('Steuerfreie Umsätze ohne Vorsteuerabzug', 'İndirim hakkı vermeyen KDV’siz satışlar', 'Exempt sales without input tax deduction') },
  { kz: '89', line: 25, unit: 'net', rate: '19', sign: 1, label: l('Waren aus dem EU-Ausland zu 19 %', 'AB’den alınan mal, %19', 'Goods from other EU countries at 19 %') },
  { kz: '93', line: 26, unit: 'net', rate: '7', sign: 1, label: l('Waren aus dem EU-Ausland zu 7 %', 'AB’den alınan mal, %7', 'Goods from other EU countries at 7 %') },
  { kz: '46', line: 30, unit: 'net', rate: '19', taxKz: '47', sign: 1, label: l('Dienstleistungen aus dem EU-Ausland (§ 13b Abs. 1)', 'AB’den alınan hizmetler (§ 13b Abs. 1)', 'Services from other EU countries (§ 13b (1))') },
  { kz: '84', line: 32, unit: 'net', rate: '19', taxKz: '85', sign: 1, label: l('Andere Leistungen, für die Sie die Steuer schulden (§ 13b Abs. 2)', 'Vergisini sizin ödediğiniz diğer alımlar (§ 13b Abs. 2)', 'Other purchases for which you owe the tax (§ 13b (2))') },
  { kz: '42', line: 33, unit: 'net', sign: 0, label: l('Dreiecksgeschäfte als erster Abnehmer', 'Üçgen işlemler, ilk alıcı olarak', 'Triangular transactions as first buyer') },
  { kz: '60', line: 34, unit: 'net', sign: 0, label: l('Eigene Umsätze, für die der Kunde die Steuer schuldet (§ 13b)', 'Vergisini müşterinin ödediği satışlar (§ 13b)', 'Own sales for which the customer owes the tax (§ 13b)') },
  { kz: '21', line: 35, unit: 'net', sign: 0, label: l('Dienstleistungen an Unternehmen im EU-Ausland', 'AB’deki işletmelere verilen hizmetler', 'Services to businesses in other EU countries') },
  { kz: '45', line: 36, unit: 'net', sign: 0, label: l('Übrige nicht steuerbare Umsätze, auch Fernverkäufe über OSS', 'Almanya’da vergiye tabi olmayan diğer satışlar, OSS dahil', 'Other sales not taxable in Germany, including OSS') },
  { kz: '66', line: 38, unit: 'tax', sign: -1, own: true, label: l('Vorsteuer aus Rechnungen', 'Faturalardaki indirilecek KDV', 'Input tax from invoices') },
  { kz: '61', line: 39, unit: 'tax', sign: -1, label: l('Vorsteuer aus Waren aus dem EU-Ausland', 'AB’den alınan malların indirilecek KDV’si', 'Input tax on goods from other EU countries') },
  { kz: '62', line: 40, unit: 'tax', sign: -1, own: true, label: l('Einfuhrumsatzsteuer', 'İthalatta ödenen KDV', 'Import VAT') },
  { kz: '67', line: 41, unit: 'tax', sign: -1, label: l('Vorsteuer aus Leistungen nach § 13b', '§ 13b alımlarının indirilecek KDV’si', 'Input tax on § 13b purchases') },
  { kz: '64', line: 44, unit: 'tax', sign: -1, own: true, label: l('Berichtigung des Vorsteuerabzugs (§ 15a)', 'İndirilen KDV düzeltmesi (§ 15a)', 'Correction of input tax (§ 15a)') },
  { kz: '65', line: 46, unit: 'tax', sign: 1, own: true, label: l('Steuer wegen Wechsel der Besteuerungsform', 'Vergilendirme yönteminin değişmesinden doğan KDV', 'Tax due to a change in the taxation method') },
  { kz: '69', line: 47, unit: 'tax', sign: 1, own: true, label: l('Zu Unrecht ausgewiesene Steuer (§ 14c) und Ähnliches', 'Haksız gösterilen KDV (§ 14c) ve benzeri', 'Tax shown in error (§ 14c) and similar') },
  { kz: '39', line: 49, unit: 'tax', sign: -1, label: l('Abzug der Sondervorauszahlung', 'Özel ön ödemenin düşülmesi', 'Deduction of the special prepayment') },
  { kz: '50', line: 51, unit: 'net', sign: 0, label: l('Darin enthalten: uneinbringliche Forderungen', 'Bunun içinde: tahsil edilemeyen alacaklar', 'Included above: bad debts') },
  { kz: '37', line: 52, unit: 'tax', sign: 0, label: l('Darin enthalten: Vorsteuer aus eigenen unbezahlten Rechnungen', 'Bunun içinde: ödenmeyen faturaların KDV’si', 'Included above: input tax on invoices you never paid') },
]
export const vatField = (kz: string): VatField | undefined => VAT_FIELDS.find((f) => f.kz === kz)

/** Steuerfälle, die einem Feld folgen. Mit Zahlung: Vor der Leistung und bei Ist-Versteuerung zählt der Geldeingang. */
const SALES: Partial<Record<string, string>> = { S19: '81', S7: '86', Z0: '87', RC13B: '60', RC_EU: '21', IC: '41', TRIANGLE: '42', EX: '43', E4: '48', KU: '48', O: '45' }
export const PAID_KZ: ReadonlySet<string> = new Set(['81', '86', '87', '35', '60'])
/** Feld eines eigenen Umsatzes. Differenzbesteuerung und Reiseleistungen (`margin`) kann das Programm nicht ausrechnen. */
export const saleKz = (t: TaxCase): string => (ossOf(t) ? '45' : SALES[t] ?? 'margin')
/** Gutschriften nach § 14 Abs. 2 sind Einkäufe */
export const buyKz = (t: TaxCase): string | undefined => ({ S19: '66', S7: '66', RC_EU: '46', RC13B: '84', IC: '89' } as Partial<Record<string, string>>)[t]

// ---- Einkäufe ohne ausgewiesene Steuer ----
export const VAT_KINDS = ['eu_service', 'eu_goods', 'eu_goods7', 'rc'] as const
/** Einkauf, bei dem der Käufer die Steuer schuldet */
export type VatKind = (typeof VAT_KINDS)[number]
export const isVatKind = (s: unknown): s is VatKind => typeof s === 'string' && (VAT_KINDS as readonly string[]).includes(s)
/** Wer was bei wem gekauft hat, in Worten eines Belegs */
export const KIND_LABEL: Record<VatKind, Lang3> = {
  eu_service: l('Dienstleistung aus dem EU-Ausland, etwa Google oder Meta', 'AB’den hizmet, örneğin Google veya Meta', 'Service from another EU country, such as Google or Meta'),
  eu_goods: l('Ware aus dem EU-Ausland', 'AB’den mal', 'Goods from another EU country'),
  eu_goods7: l('Ware aus dem EU-Ausland mit 7 %, etwa Bücher', 'AB’den %7’lik mal, örneğin kitap', 'Goods from another EU country at 7 %, such as books'),
  rc: l('Dienstleistung von außerhalb der EU oder Bauleistung (§ 13b)', 'AB dışından hizmet veya inşaat işi (§ 13b)', 'Service from outside the EU or construction work (§ 13b)'),
}
export const KIND_KZ: Record<VatKind, string> = { eu_service: '46', eu_goods: '89', eu_goods7: '93', rc: '84' }
const EU_NAMES = /\b(ireland|irland|luxembourg|luxemburg)\b|google (ads|cloud|workspace)|meta platforms|facebook|instagram|linkedin|adobe|microsoft (ireland|online)|dropbox|shopify|etsy|openai|anthropic|tiktok|pinterest|spotify/
const EU_FORMS = /\b(b\.? ?v\.?|n\.? ?v\.?|s\.? ?a\.? ?r\.? ?l\.?|s\.? ?a\.? ?s\.?|s\.? ?r\.? ?l\.?|s\.? ?r\.? ?o\.?|sp\.? ?z ?o\.? ?o\.?|a\/s|aps|oyj?|ges\.? ?m\.? ?b\.? ?h\.?)(?![a-z])/, FAR_FORMS = /\b(inc|llc|corp|corporation|pty|pte|limited liability company)\b\.?/
/** Rät am Namen, ob der Verkäufer im Ausland sitzt und keine deutsche Steuer ausweist. Nur ein Vorschlag, wenn der Beleg selbst nichts sagt. */
export function guessVat(name: string, category?: CategoryId): VatKind | '' {
  const s = fold(name)
  if (/\b(germany|deutschland)\b|gmbh(?! & co)/.test(s) && !/\b(ireland|irland)\b/.test(s)) return ''
  if (FAR_FORMS.test(s) && !/\b(ireland|irland)\b/.test(s)) return 'rc'
  if (EU_NAMES.test(s)) return 'eu_service'
  return EU_FORMS.test(s) ? (category && ['goods', 'gwg', 'asset', 'office'].includes(category) ? 'eu_goods' : 'eu_service') : ''
}

// ---- Zeiträume und Fristen ----
export interface VatRule { period: 'month' | 'quarter'; /** Nach vereinbarten (`soll`) oder vereinnahmten Entgelten (`ist`) */ basis: 'soll' | 'ist'; /** Dauerfristverlängerung: ein Monat mehr Zeit */ extended: boolean }
const two = (n: number) => String(n).padStart(2, '0')
/** Schlüssel eines Zeitraums: `2026-11` oder `2026-Q4` */
export const periodOf = (day: string, kind: VatRule['period']): string => (kind === 'month' ? day.slice(0, 7) : `${day.slice(0, 4)}-Q${Math.ceil(Number(day.slice(5, 7)) / 3)}`)
export const isPeriod = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-(0[1-9]|1[0-2]|Q[1-4])$/.test(s)
export function rangeOf(p: string): { from: string; to: string } {
  const y = Number(p.slice(0, 4)), q = p[5] === 'Q', first = q ? (Number(p[6]) - 1) * 3 + 1 : Number(p.slice(5)), last = q ? first + 2 : first
  return { from: `${y}-${two(first)}-01`, to: addDays(last === 12 ? `${y + 1}-01-01` : `${y}-${two(last + 1)}-01`, -1) }
}
export const nextPeriod = (p: string): string => { const { to } = rangeOf(p); return periodOf(addDays(to, 1), p[5] === 'Q' ? 'quarter' : 'month') }
export const prevPeriod = (p: string): string => periodOf(addDays(rangeOf(p).from, -1), p[5] === 'Q' ? 'quarter' : 'month')
/** Zeiträume eines Jahres */
export const periodsOf = (year: number, kind: VatRule['period']): string[] => (kind === 'month' ? Array.from({ length: 12 }, (_, i) => `${year}-${two(i + 1)}`) : [1, 2, 3, 4].map((q) => `${year}-Q${q}`))

/** Erster Zeitraum, der hier entsteht: der letzte abgelaufene, wenn er noch offen sein kann, sonst der laufende */
export function firstPeriod(rule: Pick<VatRule, 'period' | 'extended'>, today: string): string { const now = periodOf(today, rule.period), last = prevPeriod(now); return dueOf(last, rule.extended) >= today ? last : now }

/** Ostersonntag nach Gauß */
export function easter(y: number): string {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30, k = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7, m = Math.floor((a + 11 * h + 22 * k) / 451), n = h + k - 7 * m + 114
  return `${y}-${two(Math.floor(n / 31))}-${two((n % 31) + 1)}`
}
/** Samstag, Sonntag und Feiertage, die in ganz Deutschland gelten (§ 108 Abs. 3 AO) */
export function isFree(day: string): boolean {
  const y = Number(day.slice(0, 4)), e = easter(y)
  return [0, 6].includes(new Date(`${day}T12:00:00Z`).getUTCDay()) || ['01-01', '05-01', '10-03', '12-25', '12-26'].includes(day.slice(5)) || [-2, 1, 39, 50].some((n) => addDays(e, n) === day)
}
/** Letzter Tag für Abgabe und Zahlung: der zehnte Tag danach, mit Dauerfristverlängerung einen Monat später */
export function dueOf(period: string, extended: boolean): string {
  const { to } = rangeOf(period), next = addDays(to, 1), month = extended ? addDays(`${next.slice(0, 8)}28`, 5).slice(0, 7) : next.slice(0, 7)
  let d = `${month}-10`
  while (isFree(d)) d = addDays(d, 1)
  return d
}

// ---- Rechnen wie der Vordruck ----
/** Volle Euro, Cent fallen weg (§ 18 UStG, Anleitung zum Vordruck) */
export const whole = (b: Big): Big => b.round(0, 0)
export interface VatFigures { /** Werte je Kennzahl, wie sie in den Vordruck gehören */ kz: Record<string, string>; /** Steuer je Zeile, die der Vordruck selbst ausrechnet */ tax: Record<string, string>; /** Kz 83: positiv ist zu zahlen, negativ kommt zurück */ result: string }
/** `sums` enthält Netto oder Steuer in Cent je Feld. `deduct`: Die Steuer aus § 13b und EU-Einkäufen ist zugleich Vorsteuer. */
export function vatFigures(sums: ReadonlyMap<string, Big>, deduct: boolean): VatFigures {
  const kz: Record<string, string> = {}, tax: Record<string, string> = {}, at = (k: string) => sums.get(k) ?? dec(0), of = (k: string, r: string) => r2(whole(at(k)).times(r).div(100))
  let total = dec(0), own13b = dec(0), ownEu = dec(0)
  for (const f of VAT_FIELDS) {
    if (f.kz === '61' || f.kz === '67') continue
    const v = f.unit === 'net' ? whole(at(f.kz)) : r2(at(f.kz)), extra = f.taxKz === '36' ? r2(at('36')) : undefined
    if (v.eq(0) && (extra ?? v).eq(0)) continue
    kz[f.kz] = f.unit === 'net' ? v.toFixed(0) : m2(v)
    const t = extra ?? (f.rate ? of(f.kz, f.rate) : f.unit === 'tax' ? v : dec(0))
    if (f.unit === 'net' && f.sign) tax[f.kz] = m2(t)
    if (f.taxKz) kz[f.taxKz] = m2(t)
    if (f.kz === '46' || f.kz === '84') own13b = own13b.plus(t)
    if (f.kz === '89' || f.kz === '93') ownEu = ownEu.plus(t)
    total = total.plus(t.times(f.sign))
  }
  if (deduct) for (const [k, v] of [['61', ownEu], ['67', own13b]] as const) if (!v.eq(0)) { kz[k] = m2(v); total = total.minus(v) }
  return { kz, tax, result: m2(total) }
}

// ---- Datei für Mein ELSTER ----
/** Erstes Jahr, dessen Dateiformat wir kennen */
export const XML_FROM = 2026
/** Letztes Jahr, dessen Felder und Zeilen mit dem Schema der Steuerverwaltung verglichen sind. 2027 gleicht 2026. */
export const XML_KNOWN = 2027
export const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
/** Zeichen, die ISO 8859-15 nicht kennt, werden zum Grundbuchstaben. */
export const latin9 = (s: string): string => [...s.normalize('NFC')].map((c) => (c.codePointAt(0)! < 256 || '€ŠšŽžŒœŸ'.includes(c) ? c : fold(c).slice(0, 1) || '?')).join('')
const LATIN9: Record<string, number> = { '€': 0xa4, Š: 0xa6, š: 0xa8, Ž: 0xb4, ž: 0xb8, Œ: 0xbc, œ: 0xbd, Ÿ: 0xbe }
/** Nur `Steuerfall` übernimmt Mein ELSTER. Name und Anschrift kommen dort aus dem Benutzerkonto. */
export function vatXml(x: { period: string; taxNo: string; name: string; made: string; kz: Record<string, string>; corrected: boolean }): Uint8Array {
  const y = x.period.slice(0, 4), q = x.period[5] === 'Q', order = Object.keys(x.kz).filter((k) => k !== '83').sort((a, b) => Number(a) - Number(b))
  const text = `<?xml version="1.0" encoding="ISO-8859-15" standalone="no"?>
<Anmeldungssteuern xmlns="http://finkonsens.de/elster/elsteranmeldung/ustva/v${y}" version="${y}">
  <DatenLieferant>
    <Name>${esc(latin9(x.name).slice(0, 45))}</Name>
  </DatenLieferant>
  <Erstellungsdatum>${x.made.replaceAll('-', '')}</Erstellungsdatum>
  <Steuerfall>
    <Umsatzsteuervoranmeldung>
      <Jahr>${y}</Jahr>
      <Zeitraum>${q ? `4${x.period[6]}` : x.period.slice(5)}</Zeitraum>
      <Steuernummer>${x.taxNo}</Steuernummer>
${[...(x.corrected ? ['10'] : []), ...order].map((k) => `      <Kz${k}>${k === '10' ? '1' : x.kz[k]}</Kz${k}>`).join('\n')}
    </Umsatzsteuervoranmeldung>
  </Steuerfall>
</Anmeldungssteuern>
`
  return Uint8Array.from(text, (c) => LATIN9[c] ?? c.charCodeAt(0))
}
