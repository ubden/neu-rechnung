import Big from 'big.js'
import type { DocData, TaxCase, TaxGroup, Totals } from './types.ts'
import { taxOf } from './tax.ts'

Big.DP = 20
Big.RM = Big.roundHalfUp

export const dec = (v: string | number | undefined | null): Big => {
  if (v === undefined || v === null || v === '') return new Big(0)
  try { return new Big(String(v).replace(/\s/g, '').replace(',', '.')) } catch { return new Big(0) }
}
export const r2 = (b: Big): Big => b.round(2, Big.roundHalfUp)
export const m2 = (b: Big): string => { const s = b.toFixed(2); return s === '-0.00' ? '0.00' : s }
/** Steuer, die in einem Bruttobetrag steckt */
export const taxIn = (gross: Big | string, rate: string): string => m2(r2(dec(String(gross)).times(rate).div(dec(rate).plus(100))))
/** kürzeste exakte Schreibweise ohne Exponent */
export const plain = (v: string | Big): string => {
  const s = (typeof v === 'string' ? dec(v) : v).toFixed()
  return s === '-0' ? '0' : s
}

type Input = Pick<DocData, 'lines' | 'docDiscountPct' | 'shipping' | 'shippingTaxCase' | 'prices'>
/** Einzelpreis mit Steuer. Zeilen ohne eigenen Endpreis werden aus dem Nettopreis hochgerechnet. */
export const lineGross = (l: Pick<DocData['lines'][number], 'gross' | 'unitPrice' | 'taxCase'>): Big => (l.gross ? dec(l.gross) : dec(l.unitPrice).times(dec(taxOf(l.taxCase).rate).plus(100)).div(100))
/** Rechnet mit Endpreisen: Die Steuer wird je Satz aus der Summe herausgerechnet. So stimmt der Betrag immer mit dem Preisschild überein. */
function grossTotals(d: Input): Totals {
  interface Part { tax: TaxCase; gross: Big; net: Big; off: Big }
  const parts: Part[] = [], part = (tax: TaxCase, gross: Big): Part => { const x = { tax, gross, net: new Big(0), off: new Big(0) }; parts.push(x); return x }
  const perCase = new Map<TaxCase, Big>(), sum = (l: Big[]) => l.reduce((s, b) => s.plus(b), new Big(0))
  const rows = d.lines.map((l) => {
    const raw = r2(dec(l.qty).times(lineGross(l))), gross = raw.minus(r2(raw.times(dec(l.discountPct)).div(100)))
    if (!l.optional) perCase.set(l.taxCase, (perCase.get(l.taxCase) ?? new Big(0)).plus(gross))
    return { l, gross, p: l.optional ? { tax: l.taxCase, gross, net: r2(gross.minus(taxIn(gross, taxOf(l.taxCase).rate))), off: new Big(0) } : part(l.taxCase, gross) }
  })
  const pct = dec(d.docDiscountPct), cuts = pct.gt(0) ? [...perCase].flatMap(([t, b]) => { const a = r2(b.times(pct).div(100)); return a.eq(0) ? [] : [part(t, a.neg())] }) : []
  const freight = r2(dec(d.shipping)), ship = freight.eq(0) ? undefined : part(d.shippingTaxCase ?? d.lines[0]?.taxCase ?? 'S19', freight)
  const keys = [...new Set(parts.map((p) => `${taxOf(p.tax).category}|${taxOf(p.tax).rate}`))]
  const groups: TaxGroup[] = keys.map((k) => {
    const mine = parts.filter((p) => `${taxOf(p.tax).category}|${taxOf(p.tax).rate}` === k), { category, rate } = taxOf(mine[0].tax), all = sum(mine.map((p) => p.gross)), tax = dec(taxIn(all, rate)), net = all.minus(tax)
    // Die gerundeten Nettobeträge müssen zusammen genau das Netto der Gruppe ergeben. Fehlende Cents bekommen die Zeilen mit dem größten Rundungsrest.
    for (const p of mine) { const exact = p.gross.times(100).div(dec(rate).plus(100)); p.net = r2(exact); p.off = exact.minus(p.net) }
    const diff = net.minus(sum(mine.map((p) => p.net))), cent = new Big(diff.lt(0) ? '-0.01' : '0.01')
    const order = [...mine].sort((a, b) => (cent.gt(0) ? b.off.cmp(a.off) : a.off.cmp(b.off)))
    for (let i = 0, n = Number(diff.div(cent)); i < n; i++) order[i % order.length].net = order[i % order.length].net.plus(cent)
    return { taxCase: mine[0].tax, category, rate, basis: m2(net), tax: m2(tax) }
  }).sort((a, b) => Number(b.rate) - Number(a.rate))
  const lineNet = sum(rows.filter((x) => !x.l.optional).map((x) => x.p.net)), docDiscount = sum(cuts.map((c) => c.net)).neg(), net = sum(groups.map((g) => dec(g.basis))), tax = sum(groups.map((g) => dec(g.tax))), gross = net.plus(tax)
  return {
    lines: rows.map(({ l, gross: g, p }) => { const raw = r2(dec(l.qty).times(netUnit(l))); return { id: l.id, net: m2(p.net), discount: dec(l.discountPct).eq(0) ? '0.00' : m2(raw.minus(p.net)), gross: m2(g) } }),
    lineNet: m2(lineNet), docDiscount: m2(docDiscount), shipping: m2(ship?.net ?? new Big(0)), allowances: cuts.map((c) => ({ taxCase: c.tax, amount: m2(c.net.neg()) })),
    net: m2(net), tax: m2(tax), gross: m2(gross), payable: m2(gross), groups,
    shown: { lines: m2(sum(rows.filter((x) => !x.l.optional).map((x) => x.gross))), docDiscount: m2(sum(cuts.map((c) => c.gross)).neg()), shipping: m2(freight) },
  }
}
/** Nettoeinzelpreis zu einem Endpreis, wie ihn die E-Rechnung braucht */
export const netUnit = (l: Pick<DocData['lines'][number], 'gross' | 'unitPrice' | 'taxCase'>): Big => lineGross(l).times(100).div(dec(taxOf(l.taxCase).rate).plus(100)).round(6)

/** Rechnet nach EN 16931: Zeilen auf 2 Stellen runden, Steuer je Steuergruppe berechnen. */
export function computeTotals(d: Input): Totals {
  if (d.prices === 'gross') return grossTotals(d)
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
    const key = `${taxOf(t).category}|${taxOf(t).rate}`
    const g = merged.get(key)
    if (g) g.basis = g.basis.plus(basis)
    else merged.set(key, { taxCase: t, basis })
  }
  let tax = new Big(0)
  const groups: TaxGroup[] = [...merged.values()].map(({ taxCase, basis }) => {
    const t = r2(basis.times(taxOf(taxCase).rate).div(100))
    tax = tax.plus(t)
    return { taxCase, category: taxOf(taxCase).category, rate: taxOf(taxCase).rate, basis: m2(basis), tax: m2(t) }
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
