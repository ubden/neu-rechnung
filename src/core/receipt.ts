import { dec, m2 } from './calc.ts'
import { EU_RATES } from './eu-rates.ts'
import { guessVat, type VatKind } from './vat.ts'

/** Was sich aus dem Text eines Belegs lesen lässt. Alles sind Vorschläge, der Nutzer sieht den Beleg daneben. */
export interface ReceiptGuess { supplier?: string; number?: string; date?: string; dueDate?: string; gross?: string; taxes?: { rate: string; tax: string }[]; iban?: string; /** Keine Steuer ausgewiesen, weil der Käufer sie schuldet */ vat?: VatKind }

const AMOUNT = /(?<![\d.,])-?\d{1,3}(?:[. ]\d{3})*,\d{2}(?!\d)|(?<![\d.,])-?\d{1,3}(?:,\d{3})+\.\d{2}(?!\d)|(?<![\d.,])-?\d+[.,]\d{2}(?![\d.,]*\d)/g
const value = (s: string): string => m2(dec(/,\d{2}$/.test(s) ? s.replace(/[. ]/g, '').replace(',', '.') : s.replace(/[, ](?=\d{3})/g, '')))
const amounts = (line: string): string[] => [...line.matchAll(AMOUNT)].map((m) => value(m[0]))
const MONTHS = ['januar', 'februar', 'märz', 'april', 'mai', 'juni', 'juli', 'august', 'september', 'oktober', 'november', 'dezember']
export function findDate(s: string): string | undefined {
  const ok = (y: number, m: number, d: number) => { const yy = y < 100 ? 2000 + y : y, t = new Date(Date.UTC(yy, m - 1, d)); return yy > 1999 && yy < 2100 && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? t.toISOString().slice(0, 10) : undefined }
  const a = /(?<!\d)(\d{1,2})\s?[./-]\s?(\d{1,2})\s?[./-]\s?(\d{4}|\d{2})(?!\d)/.exec(s); if (a) { const r = ok(+a[3], +a[2], +a[1]); if (r) return r }
  const b = /(?<!\d)(\d{4})-(\d{2})-(\d{2})(?!\d)/.exec(s); if (b) return ok(+b[1], +b[2], +b[3])
  const c = /(?<!\d)(\d{1,2})\.?\s+([a-zä]{3,9})\.?\s+(\d{4})(?!\d)/i.exec(s)
  if (c) { const m = MONTHS.findIndex((x) => x.startsWith(c[2].toLowerCase())); if (m >= 0) return ok(+c[3], m + 1, +c[1]) }
  return undefined
}
const TOTAL: RegExp[] = [/zahlbetrag|zu zahlen(?:der betrag)?|rechnungsendbetrag|endbetrag|gesamtbetrag|rechnungsbetrag|bruttobetrag|gesamtsumme|amount due|grand total/i, /summe brutto|gesamt brutto|brutto gesamt|total|gesamt|summe|betrag eur/i]
const NOT_TOTAL = /netto|zwischen|mwst|ust\b|steuer|rabatt|skonto|subtotal|gegeben|rückgeld|rueckgeld/i
const OWED = /reverse.?charge|steuerschuldnerschaft des leistungsempfängers|steuerschuldner(?: ist)? der leistungsempfänger|§\s?13b|vat (?:to be )?(?:paid|accounted for) by the (?:recipient|customer)|btw verlegd|autoliquidation|inversione contabile/i
const GOODS = /innergemeinschaftliche(?:r|n)? (?:waren)?lieferung|intra.?(?:eu|community|communautaire) (?:supply|delivery|livraison)|livraison intracommunautaire/i
const LEGAL = /\b(gmbh|mbh|ag|kg|ug|ohg|gbr|e\.\s?k\.|e\.\s?v\.|eg|se|ltd|limited|inc|s\.?à\.?r\.?l|b\.?v\.?|kgaa|partg)\b/i

/** Liest Betrag, Steuer, Datum und Nummer aus den Textzeilen eines Belegs. `own` ist der eigene Firmenname, der nie Lieferant ist. */
export function readReceipt(lines: string[], own = '', today = '9999'): ReceiptGuess {
  const text = lines.map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean), out: ReceiptGuess = {}
  const all = text.flatMap(amounts).filter((a) => dec(a).gt(0))
  for (const re of TOTAL) {
    if (out.gross) break
    const hits = text.flatMap((x, i) => { if (!re.test(x) || NOT_TOTAL.test(x)) return []; const a = amounts(x), b = a.length ? a : amounts(text[i + 1] ?? ''); return b.length ? [b[b.length - 1]] : [] }).filter((a) => dec(a).gt(0))
    if (hits.length) out.gross = hits.reduce((a, b) => (dec(b).gt(a) ? b : a))
  }
  if (!out.gross && all.length) out.gross = all.reduce((a, b) => (dec(b).gt(a) ? b : a))
  if (out.gross) {
    const near = (a: string, b: ReturnType<typeof dec>) => dec(a).minus(b).abs().lte('0.02'), g = dec(out.gross), pct = (r: string) => new RegExp(`(?<!\\d)${r}(?:[.,]0{1,2})?\\s?%`), has = (r: string) => text.some((x) => pct(r).test(x))
    // Netto und Steuer müssen zusammenpassen, sonst bleibt die Steuer offen.
    const taxOf = (r: string) => all.find((t) => dec(t).lt(g) && all.some((n) => near(t, dec(n).times(r).div(100)) && dec(n).plus(t).lte(g.plus('0.02'))))
    const t19 = has('19') ? taxOf('19') : undefined, t7 = has('7') ? taxOf('7') : undefined
    const one = (r: string) => all.find((t) => near(t, g.times(r).div(dec(r).plus(100))))
    const full = one('19') && has('19') ? [{ rate: '19', tax: one('19')! }] : one('7') && has('7') ? [{ rate: '7', tax: one('7')! }] : undefined
    out.taxes = full ?? [...(t19 ? [{ rate: '19', tax: t19 }] : []), ...(t7 ? [{ rate: '7', tax: t7 }] : [])]
    if (!out.taxes.length) delete out.taxes
  }
  const dated = (re: RegExp) => { for (const [i, x] of text.entries()) if (re.test(x)) { const d = findDate(x.slice(x.search(re))) ?? findDate(text[i + 1] ?? ''); if (d) return d } return undefined }
  out.date = dated(/rechnungsdatum|belegdatum|invoice date|date of issue|ausstellungsdatum/i) ?? dated(/\bdatum\b|\bdate\b/i) ?? text.map(findDate).find((d) => d && d <= today)
  const due = dated(/zahlbar bis|fällig(?:keit)?(?: am| bis)?|zahlungsziel|due date/i); if (due && out.date && due > out.date) out.dueDate = due
  for (const [i, x] of text.entries()) {
    const m = /(?:rechnungs?(?:-?\s?nummer|-?\s?nr\.?)|rechnung\s+nr\.?|beleg-?\s?(?:nr\.?|nummer)|bon-?\s?nr\.?|invoice\s?(?:no\.?|number|#))\s*[:#.]?\s*([a-z0-9][\w./-]{2,30})?/i.exec(x)
    if (!m) continue
    const n = m[1] ?? /^([a-z0-9][\w./-]{2,30})/i.exec(text[i + 1] ?? '')?.[1]
    if (n && /\d/.test(n) && !findDate(n)) { out.number = n.replace(/[.,:]$/, ''); break }
  }
  const iban = /\b([A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){3,7}(?:\s?[A-Z0-9]{1,3})?)\b/.exec(text.join('\n').toUpperCase())?.[1]?.replace(/\s/g, ''); if (iban) out.iban = iban
  const me = own.toLowerCase().replace(/[^a-z0-9äöüß]/g, ''), name = text.slice(0, 25).concat(text.slice(-12)).find((x) => LEGAL.test(x) && x.length < 120 && !(me && x.toLowerCase().replace(/[^a-z0-9äöüß]/g, '').includes(me)))
  if (name) { const m = LEGAL.exec(name)!, end = m.index + m[0].length; out.supplier = name.slice(0, end).split(/[|•·]| {2,}| - /).pop()!.replace(/^[^\p{L}\d]+/u, '').trim().slice(0, 80) }
  // Die eigene USt-IdNr. beginnt mit DE. Steht eine andere auf dem Beleg, gehört sie dem Verkäufer.
  if (!out.taxes) {
    const eu = text.some((x) => [...x.matchAll(/\b([A-Z]{2})[A-Z0-9+*]{8,12}\b/g)].some((m) => m[1] !== 'DE' && /\d{5}/.test(m[0]) && Object.hasOwn(EU_RATES, m[1] === 'EL' ? 'GR' : m[1])))
    if (text.some((x) => GOODS.test(x))) out.vat = 'eu_goods'; else if (text.some((x) => OWED.test(x))) out.vat = eu ? 'eu_service' : guessVat(out.supplier ?? '') || 'rc'
  }
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v !== undefined)) as ReceiptGuess
}
