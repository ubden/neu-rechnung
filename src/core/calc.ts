import Big from 'big.js'
import type { DocData, TaxCase, TaxGroup, Totals } from './types.ts'
import { TAX } from './tax.ts'

Big.DP = 20
Big.RM = Big.roundHalfUp

export const dec = (v: string | number | undefined | null): Big => {
  if (v === undefined || v === null || v === '') return new Big(0)
  try { return new Big(String(v).replace(/\s/g, '').replace(',', '.')) } catch { return new Big(0) }
}
export const r2 = (b: Big): Big => b.round(2, Big.roundHalfUp)
export const m2 = (b: Big): string => { const s = b.toFixed(2); return s === '-0.00' ? '0.00' : s }
/** kürzeste exakte Schreibweise ohne Exponent */
/** Steuer, die in einem Bruttobetrag steckt */
export const taxIn = (gross: Big | string, rate: string): string => m2(r2(dec(String(gross)).times(rate).div(dec(rate).plus(100))))
export const plain = (v: string | Big): string => {
  const s = (typeof v === 'string' ? dec(v) : v).toFixed()
  return s === '-0' ? '0' : s
}

/** Rechnet nach EN 16931: Zeilen auf 2 Stellen runden, Steuer je Steuergruppe berechnen. */
export function computeTotals(d: Pick<DocData, 'lines' | 'docDiscountPct' | 'shipping' | 'shippingTaxCase'>): Totals {
  const perCase = new Map<TaxCase, Big>()
  const add = (t: TaxCase, b: Big) => perCase.set(t, (perCase.get(t) ?? new Big(0)).plus(b))

  let lineNet = new Big(0)
  const lines = d.lines.map((l) => {
    const raw = r2(dec(l.qty).times(dec(l.unitPrice)))
    const discount = r2(raw.times(dec(l.discountPct)).div(100))
    const net = raw.minus(discount)
    // Wahl- und Alternativpositionen eines Angebots zeigen ihren Preis, zählen aber nicht mit.
    if (!l.optional) { lineNet = lineNet.plus(net); add(l.taxCase, net) }
    return { id: l.id, net: m2(net), discount: m2(discount) }
  })

  const allowances: Totals['allowances'] = []
  let docDiscount = new Big(0)
  const pct = dec(d.docDiscountPct)
  if (pct.gt(0)) {
    for (const [t, basis] of [...perCase]) {
      const a = r2(basis.times(pct).div(100))
      if (a.eq(0)) continue
      allowances.push({ taxCase: t, amount: m2(a) })
      docDiscount = docDiscount.plus(a)
      add(t, a.neg())
    }
  }

  const shipping = r2(dec(d.shipping))
  if (!shipping.eq(0)) add(d.shippingTaxCase ?? d.lines[0]?.taxCase ?? 'S19', shipping)

  // Fälle mit gleicher Kategorie und gleichem Satz gehören in dieselbe Steuergruppe (BG-23).
  const merged = new Map<string, { taxCase: TaxCase; basis: Big }>()
  for (const [t, basis] of perCase) {
    const key = `${TAX[t].category}|${TAX[t].rate}`
    const g = merged.get(key)
    if (g) g.basis = g.basis.plus(basis)
    else merged.set(key, { taxCase: t, basis })
  }
  let tax = new Big(0)
  const groups: TaxGroup[] = [...merged.values()].map(({ taxCase, basis }) => {
    const t = r2(basis.times(TAX[taxCase].rate).div(100))
    tax = tax.plus(t)
    return { taxCase, category: TAX[taxCase].category, rate: TAX[taxCase].rate, basis: m2(basis), tax: m2(t) }
  }).sort((a, b) => Number(b.rate) - Number(a.rate))

  const net = lineNet.minus(docDiscount).plus(shipping)
  const gross = net.plus(tax)
  return {
    lines, lineNet: m2(lineNet), docDiscount: m2(docDiscount), shipping: m2(shipping), allowances,
    net: m2(net), tax: m2(tax), gross: m2(gross), payable: m2(gross), groups,
  }
}

export const addDays = (iso: string, days: number): string => {
  const d = new Date(`${iso}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

export const localToday = (d = new Date()): string => {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
