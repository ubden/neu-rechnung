/** Zahlen für die Meldung im One-Stop-Shop (§ 18j UStG): Umsätze eines Quartals je Land und Steuersatz. */
import type Big from 'big.js'
import { computeTotals, dec, m2 } from '../core/calc.ts'
import { landName, ossOf } from '../core/tax.ts'
import type { DocData } from '../core/types.ts'
import type { App } from './app.ts'
import { csv } from './exports.ts'
import type { OssRow } from './types.ts'
import { safeName } from './zip.ts'

const quarterOf = (d: string) => `${d.slice(0, 4)}-Q${Math.ceil(Number(d.slice(5, 7)) / 3)}`
const dayOf = (d: DocData, date: string) => d.serviceDate || d.periodEnd || date
/** Maßgeblich ist der Tag der Lieferung. Eine Erstattung zählt im Quartal ihres Belegs und nennt das Quartal, das sie berichtigt (Art. 61 Abs. 2 MwStVO-DVO). */
export function ossReport(app: App, year: number, quarter: number): OssRow[] {
  const at = `${year}-Q${quarter}`, sums = new Map<string, { net: Big; tax: Big }>()
  // Der Belegtag kann vom Liefertag abweichen, deshalb wird erst nach dem Lesen gefiltert. Eine Korrektur zählt auch, wenn erst der Beleg davor OSS-Umsätze hat.
  for (const r of app.db.all<{ kind: string; date: string; data: string }>("SELECT kind, date, data FROM documents WHERE status = 'final' AND kind NOT IN ('quote','order','delivery','proforma') AND (kind = 'correction' OR data LIKE '%\"OSS:%')")) {
    const d = JSON.parse(r.data) as DocData, back = ['cancellation', 'credit_note', 'correction'].includes(r.kind), first = d.preceding?.[0], src = back && first?.id !== undefined ? app.source(first.id) : undefined, was = src ? quarterOf(dayOf(src.data, src.date)) : undefined
    if ((back ? quarterOf(r.date) : quarterOf(dayOf(d, r.date))) !== at) continue
    const add = (data: DocData, sign: 1 | -1, fixes: string | null) => { for (const g of computeTotals(data).groups) { const o = ossOf(g.taxCase); if (!o) continue; const k = JSON.stringify([o.land, o.rate, fixes]), s = sums.get(k) ?? { net: dec(0), tax: dec(0) }; sums.set(k, { net: s.net.plus(dec(g.basis).times(sign)), tax: s.tax.plus(dec(g.tax).times(sign)) }) } }
    const fixes = was && was !== at ? was : null
    // Ein Storno trägt schon negative Mengen. Eine Korrektur ersetzt den ersten Beleg ganz.
    if (r.kind === 'correction' && src) add(src.data, -1, fixes)
    add(d, r.kind === 'credit_note' ? -1 : 1, fixes)
  }
  return [...sums].map(([k, s]) => { const [country, rate, fixes] = JSON.parse(k) as [string, string, string | null]; return { country, rate, fixes, net: m2(s.net), tax: m2(s.tax) } }).filter((x) => x.net !== '0.00' || x.tax !== '0.00').sort((a, b) => (a.fixes ?? '').localeCompare(b.fixes ?? '') || a.country.localeCompare(b.country) || Number(b.rate) - Number(a.rate))
}
export function ossExport(app: App, year: number, quarter: number): { name: string; bytes: Uint8Array } {
  const de = (s: string) => s.replace('.', ','), rows = ossReport(app, year, quarter)
  return { name: safeName(`OSS_${year}_Q${quarter}_${app.company().name}.csv`), bytes: new TextEncoder().encode(csv([['Land', 'Name', 'Steuersatz', 'Netto EUR', 'Steuer EUR', 'Berichtigt Quartal'], ...rows.map((r) => [r.country, landName(r.country), de(r.rate), de(r.net), de(r.tax), r.fixes ?? ''])])) }
}
