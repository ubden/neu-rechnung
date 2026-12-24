import type { DocData, DocKind, DocLine } from '../core/types.ts'
import { dec, plain } from '../core/calc.ts'
import { DOC_TYPES } from '../core/doctypes.ts'
import type { App } from './app.ts'
import type { PayStatus } from './types.ts'

type Sum = Map<string, ReturnType<typeof dec>>
/** Mengen je Zeilenkennung: bestellt oder geliefert, davon geliefert, davon berechnet. */
export interface Chain { qty: Sum; delivered: Sum; billed: Sum; docs: Map<number, { kind: DocKind; lines: DocLine[] }>; links: { doc_id: number; ref_id: number; kind: DocKind }[]; /** Zurückgezogen, storniert oder durch eine Korrektur ersetzt */ gone: Set<number> }
// Abschläge und Vorkasse berechnen Beträge und keine Mengen, Storno und Erstattung heben nichts ab.
const NO_QTY = new Set<DocKind>(['partial', 'prepayment', 'cancellation', 'credit_note'])
const covers = (done: ReturnType<typeof dec> | undefined, q: ReturnType<typeof dec>) => (q.gte(0) ? dec(done?.toString()).gte(q) : dec(done?.toString()).lte(q))

/** Liest nur Belege, die von einem Auftrag oder Lieferschein abstammen. So bleibt die Übersicht auch bei vielen Rechnungen schnell. */
export function readChain(app: App, without: number[] = []): Chain {
  const c: Chain = { qty: new Map(), delivered: new Map(), billed: new Map(), docs: new Map(), links: [], gone: new Set() }
  const rows = app.db.all<{ id: number; kind: DocKind; data: string }>(`WITH RECURSIVE c(id) AS (SELECT id FROM documents WHERE status = 'final' AND kind IN ('order','delivery') UNION SELECT l.doc_id FROM doc_links l JOIN c ON c.id = l.ref_id)
    SELECT d.id, d.kind, d.data FROM documents d JOIN c ON c.id = d.id`)
  if (!rows.length) return c
  c.links = app.db.all('SELECT doc_id, ref_id, kind FROM doc_links')
  const gone = new Set([...without, ...app.db.all<{ doc_id: number }>('SELECT doc_id FROM doc_voids').map((r) => r.doc_id), ...c.links.filter((l) => l.kind === 'cancellation' || l.kind === 'correction').map((l) => l.ref_id)])
  c.gone = gone
  const full = new Set<string>(), add = (m: Sum, k: string, v: string) => m.set(k, (m.get(k) ?? dec(0)).plus(dec(v)))
  for (const r of rows) {
    const { lines } = JSON.parse(r.data) as DocData
    c.docs.set(r.id, { kind: r.kind, lines })
    if (r.kind === 'order' || r.kind === 'delivery') for (const l of lines) c.qty.set(l.id, dec(l.qty))
    if (gone.has(r.id) || NO_QTY.has(r.kind)) continue
    const target = r.kind === 'delivery' ? c.delivered : DOC_TYPES[r.kind].isInvoice ? c.billed : undefined
    if (target) for (const l of lines) for (const t of l.trace ?? []) { add(target, t, l.qty); if (l.measured && target === c.billed) full.add(t) }
  }
  // Ein Aufmaß ersetzt die beauftragte Menge. Auch wenn weniger herauskam, ist der Posten damit berechnet.
  for (const t of full) { const q = c.qty.get(t); if (q && c.billed.get(t)!.lt(q)) c.billed.set(t, q) }
  return c
}
/** Eine Lieferung gilt auch dann als berechnet, wenn die Rechnung direkt aus dem Auftrag kam. */
const lineBilled = (c: Chain, l: DocLine) => covers(c.billed.get(l.id), dec(l.qty)) || (l.trace ?? []).some((t) => c.qty.has(t) && c.billed.has(t) && covers(c.billed.get(t), c.delivered.get(t) ?? dec(0)))

export function orderStatus(c: Chain, id: number, linked: boolean): PayStatus {
  const d = c.docs.get(id)
  if (!d) return 'none'
  if (d.kind === 'delivery') return d.lines.every((l) => lineBilled(c, l)) ? 'settled' : 'unbilled'
  if (c.links.some((l) => l.ref_id === id && l.kind === 'final') || d.lines.every((l) => covers(c.billed.get(l.id), dec(l.qty)))) return 'settled'
  if (d.lines.every((l) => covers(c.delivered.get(l.id), dec(l.qty)))) return 'delivered'
  return linked ? 'in_progress' : 'pending'
}
/** Was für den nächsten Beleg noch offen ist. Vollständig erledigte Zeilen fallen weg. */
export function openLines(c: Chain, lines: DocLine[], to: 'delivery' | 'invoice'): DocLine[] {
  return lines.flatMap((l) => {
    const q = dec(l.qty), up = (l.trace ?? []).filter((t) => c.qty.has(t))
    let rest = q.minus((to === 'delivery' ? c.delivered : c.billed).get(l.id) ?? dec(0))
    if (to === 'invoice') for (const t of up) { const r = c.qty.get(t)!.minus(c.billed.get(t) ?? dec(0)); if (q.gte(0) ? r.lt(rest) : r.gt(rest)) rest = r }
    return rest.eq(0) || rest.gt(0) !== q.gt(0) ? [] : [{ ...l, qty: plain(rest) }]
  })
}
/** Zeilen eines Entwurfs, mit denen mehr geliefert oder berechnet würde als vereinbart. */
export function exceeded(c: Chain, d: DocData): number[] {
  if (d.kind !== 'delivery' && (!DOC_TYPES[d.kind].isInvoice || NO_QTY.has(d.kind))) return []
  const done = d.kind === 'delivery' ? c.delivered : c.billed
  return d.lines.flatMap((l, i) => ((l.trace ?? []).some((t) => { const q = c.qty.get(t); return q && q.gt(0) && (l.measured ? (done.get(t) ?? dec(0)).gte(q) : (done.get(t) ?? dec(0)).plus(dec(l.qty)).gt(q)) }) ? [i] : []))
}
