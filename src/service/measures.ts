import type { DocData, DocLine, TaxCase } from '../core/types.ts'
import { dec, localToday, m2, r2 } from '../core/calc.ts'
import { AppError } from '../core/errors.ts'
import { deductions } from '../core/partials.ts'
import { billQty, fromLine, measure, type MeasureData, type MeasurePos } from '../core/measure.ts'
import { measurePdf } from '../pdf/worksheets.ts'
import type { App } from './app.ts'
import { followUp, type SourceDoc } from './followup.ts'
import type { MeasureBill, MeasureDetail, MeasureSummary } from './types.ts'
import { contactOf, measureData, partnerFields, putWork, VALID, workOf, type Work } from './work.ts'

const uid = () => Math.random().toString(36).slice(2, 10)
const price = (p: MeasurePos, d: MeasureData) => dec(d.prices === 'gross' && p.gross ? p.gross : p.unitPrice).times(dec(100).minus(dec(p.discountPct)).div(100))
const worth = (d: MeasureData) => m2(d.positions.reduce((s, p) => s.plus(r2(dec(billQty(p, measure(p, d.rooms)).qty).times(price(p, d)))), dec(0)))
/** Belege, in denen ein Aufmaß gerade gilt */
const docsOf = (app: App, id: number) => app.db.all<MeasureDetail['docs'][number]>(`SELECT DISTINCT d.id, d.number, d.kind, d.status, d.gross FROM doc_work w JOIN documents d ON d.id = w.doc_id WHERE w.measure_id = ? AND ${VALID} ORDER BY d.id`, id)
export function listMeasures(app: App): MeasureSummary[] {
  return app.db.all<{ id: number; title: string; customer: string; date: string; data: string }>('SELECT id, title, customer, date, data FROM measures ORDER BY date DESC, id DESC').map((r) => {
    const d = JSON.parse(r.data) as MeasureData, docs = docsOf(app, r.id), done = docs.filter((x) => x.status === 'final' && x.kind !== 'partial'), draft = docs.find((x) => x.status === 'draft'), part = docs.filter((x) => x.status === 'final'), at = done.at(-1) ?? draft ?? part.at(-1)
    return { id: r.id, title: r.title, customer: r.customer, date: r.date, source: d.source?.number ?? null, positions: d.positions.length, net: worth(d), state: done.length ? 'billed' : draft ? 'draft' : part.length ? 'partial' : 'open', docId: at?.id ?? null, number: at?.number ?? null }
  })
}
export const getMeasure = (app: App, id: number): MeasureDetail => ({ id, data: measureData(app, id), at: stamp(app, id), docs: docsOf(app, id) })
const stamp = (app: App, id: number): string => app.db.get<{ at: string }>('SELECT updated_at at FROM measures WHERE id = ?', id)?.at ?? ''
const row = (d: MeasureData) => [d.title.trim(), d.customer.trim(), d.contactId ?? null, d.date || localToday(), d.source?.id ?? null, JSON.stringify(d), new Date().toISOString()]
/** Neues Aufmaß, leer oder mit den Positionen eines Auftrags oder Angebots. Gibt es zu dem Beleg schon eins, geht es dort weiter. */
export function newMeasure(app: App, docId?: number | null): number {
  let d: MeasureData = { title: '', customer: '', date: localToday(), rooms: [], positions: [] }
  if (docId) {
    const known = app.db.get<{ id: number }>('SELECT id FROM measures WHERE source_id = ? ORDER BY id DESC', docId)
    if (known) return known.id
    const s = app.source(docId), x = s.data, rule = app.prefs().work.openings
    if (x.kind !== 'order' && x.kind !== 'quote') throw new AppError('not_found')
    d = { ...d, title: x.projectRef || [x.deliverTo?.street, x.deliverTo?.city].filter(Boolean).join(', '), customer: x.partner.name, contactId: x.contactId, prices: x.prices, source: { id: docId, kind: x.kind, number: s.number, date: s.date }, positions: x.lines.filter((l) => !l.optional).map((l) => fromLine(l, uid(), rule)) }
  }
  return app.db.run('INSERT INTO measures (title, customer, contact_id, date, source_id, data, updated_at, created_at) VALUES (?,?,?,?,?,?,?,?)', ...row(d), new Date().toISOString())
}
/** `at`: der Stand, auf dem die Eingaben beruhen. Hat inzwischen jemand anderes gesichert, wird nichts überschrieben. */
export function saveMeasure(app: App, id: number, d: MeasureData, at?: string | null): string {
  const old = measureData(app, id), contact = contactOf(app, d.contactId), next = { ...d, customer: contact?.name ?? d.customer, source: old.source }
  if (at && stamp(app, id) !== at) throw new AppError('draft_changed')
  app.db.tx(() => {
    app.db.run('UPDATE measures SET title=?, customer=?, contact_id=?, date=?, source_id=?, data=?, updated_at=? WHERE id=?', ...row(next), id)
    // Entwürfe ziehen mit, solange dort niemand die Menge von Hand geändert hat.
    for (const x of docsOf(app, id).filter((x) => x.status === 'draft')) {
      const doc = app.getDoc(x.id).data, work = workOf(app, x.id).filter((w) => w.measure_id === id), qty = (m: MeasureData, w: Work) => { const p = m.positions.find((k) => k.id === w.pos_id); return p && billQty(p, measure(p, m.rooms)).qty }
      const lines = doc.lines.map((l) => { const w = work.find((k) => k.line_id === l.id), was = w && qty(old, w), now = w && qty(next, w); return was && now && was !== now && dec(l.qty).eq(dec(was)) ? { ...l, qty: now } : l })
      if (lines.some((l, i) => l !== doc.lines[i])) app.saveDraft({ ...doc, lines }, x.id)
    }
  })
  const rule = d.positions.find((p) => p.rule !== old.positions.find((o) => o.id === p.id)?.rule && old.positions.some((o) => o.id === p.id))?.rule, prefs = app.prefs()
  if (rule && rule !== prefs.work.openings) app.savePrefs({ work: { ...prefs.work, openings: rule } })
  return stamp(app, id)
}
export function deleteMeasure(app: App, id: number): void {
  const kept = app.db.get<{ number: string }>("SELECT d.number FROM doc_work w JOIN documents d ON d.id = w.doc_id WHERE w.measure_id = ? AND d.status = 'final' ORDER BY d.id DESC", id)
  if (kept) throw new AppError('measure_kept', kept.number)
  app.db.tx(() => { app.db.audit('measure_delete', 'measures', id, measureData(app, id)); app.db.run('DELETE FROM doc_work WHERE measure_id = ?', id); app.db.run('DELETE FROM measures WHERE id = ?', id) })
}

/** Abschläge, die zu diesem Aufmaß oder seinem Auftrag gehören, und weitere desselben Kunden */
function partials(app: App, id: number, d: MeasureData): MeasureBill['partials'] {
  if (!d.customer.trim()) return []
  const own = new Set([...app.db.all<{ doc_id: number }>('SELECT DISTINCT doc_id FROM doc_work WHERE measure_id = ?', id).map((r) => r.doc_id), ...(d.source ? app.db.all<{ doc_id: number }>('SELECT doc_id FROM doc_links WHERE ref_id = ?', d.source.id).map((r) => r.doc_id) : [])])
  return app.partialsFor(d.contactId, d.customer).map((x) => ({ ...x, own: own.has(x.id) }))
}
export function measureBill(app: App, id: number): MeasureBill {
  const d = measureData(app, id), list = partials(app, id, d)
  const done = new Map(app.db.all<{ pos_id: string; number: string }>(`SELECT w.pos_id, d.number FROM doc_work w JOIN documents d ON d.id = w.doc_id WHERE w.measure_id = ? AND d.status = 'final' AND d.kind <> 'partial' AND ${VALID} ORDER BY d.id`, id).map((k) => [k.pos_id, k.number]))
  return {
    positions: d.positions.map((p) => { const q = billQty(p, measure(p, d.rooms)); return { id: p.id, name: p.name, qty: q.qty, unit: p.unit, net: m2(r2(dec(q.qty).times(price(p, d)))), how: q.how, billed: done.get(p.id) } }),
    partials: list, kind: list.some((x) => x.own) ? 'final' : 'invoice',
  }
}
export interface MeasureInvoice { positions: string[]; kind: 'invoice' | 'partial' | 'final'; /** Abschläge, die abgezogen werden */ deduct: number[]; sheet: boolean }
/** Legt aus dem Aufmaß einen Rechnungsentwurf an. Ein Abschlag rechnet den ganzen Stand ab und zieht frühere Abschläge ab. */
export function billMeasure(app: App, id: number, x: MeasureInvoice): number {
  const d = measureData(app, id), small = app.company().smallBusiness, open = docsOf(app, id).find((k) => k.status === 'draft')
  if (open) throw new AppError('measure_draft')
  if (!d.customer.trim()) throw new AppError('measure_customer')
  const chosen = d.positions.filter((p) => x.positions.includes(p.id)).map((p) => ({ p, q: billQty(p, measure(p, d.rooms)) })).filter((k) => !dec(k.q.qty).eq(0))
  if (!chosen.length) throw new AppError('measure_empty')
  const known = partials(app, id, d), minus: SourceDoc[] = x.kind === 'invoice' ? [] : x.deduct.filter((k) => known.some((p) => p.id === k)).map((k) => app.source(k))
  const lines = chosen.map(({ p, q }): DocLine => ({ id: uid(), name: p.name, description: p.description, articleNo: p.articleNo, productId: p.productId, qty: q.qty, unit: p.unit, unitPrice: p.unitPrice, gross: p.gross, discountPct: p.discountPct, taxCase: (small ? 'KU' : p.taxCase) as TaxCase, labor: p.labor, ...(p.trace && x.kind !== 'partial' ? { trace: p.trace, measured: q.how === 'measured' || undefined } : {}) }))
  const src = d.source && app.source(d.source.id), day = d.date <= localToday() ? d.date : localToday(), who = partnerFields(app, d.contactId, d.customer)
  let doc: DocData
  if (src) {
    // Kopfdaten und Verweise kommen wie bei jedem Folgebeleg aus dem Auftrag, die Zeilen aus dem Aufmaß.
    const base = followUp({ ...src, data: { ...src.data, lines: [] } }, x.kind, app.prefs().paymentDays, x.kind === 'final' ? minus : [])
    doc = { ...base, templateId: app.templateFor(x.kind), eformat: who.eformat ?? (small ? 'zugferd' : app.prefs().defaultEFormat), lines: [...lines, ...base.lines] }
  } else {
    const base = app.newDraft(x.kind)
    doc = { ...base, partner: who.partner, contactId: who.contactId, eformat: who.eformat ?? base.eformat, projectRef: d.title.trim() || undefined, prices: d.prices, preceding: x.kind === 'final' && minus.length ? minus.map((s) => ({ id: s.id, number: s.number, date: s.date })) : undefined, lines: [...lines, ...(x.kind === 'final' ? deductions(minus) : [])] }
  }
  if (x.kind === 'partial') doc.lines = [...doc.lines, ...deductions(minus)]
  // Arbeiten am Haus einer Privatperson: Der Hinweis auf die Aufbewahrung gehört in die Rechnung (§ 14 Abs. 4 Nr. 9 UStG).
  if (doc.partner.isPrivate) doc.retentionNotice = true
  doc = { ...doc, serviceDate: day, periodStart: undefined, periodEnd: undefined, sheet: x.sheet ? undefined : false }
  return app.db.tx(() => { const n = app.saveDraft(doc); chosen.forEach(({ p }, i) => putWork(app, { doc_id: n, line_id: lines[i].id, measure_id: id, pos_id: p.id })); return n })
}
/** Aufmaßblatt zum Unterschreiben oder leer für die Baustelle. `data` zeigt einen noch nicht gesicherten Stand. */
export async function measureSheet(app: App, id: number, blank: boolean, data?: MeasureData | null): Promise<{ name: string; bytes: Uint8Array }> {
  const d = data ?? measureData(app, id), src = d.source && app.source(d.source.id), partner = contactOf(app, d.contactId) ?? src?.data.partner ?? { name: d.customer }
  return { name: `Aufmass_${d.title || d.customer || id}_${d.date}.pdf`, bytes: await measurePdf({ company: app.company(), partner, fontsDir: app.opt.fontsDir, data: d, blank, sign: true }) }
}
/** Alle Aufmaßzeilen eines Zeitraums für das Archiv */
export function measureRows(app: App, from: string, to: string): (string | number | null)[][] {
  return app.db.all<{ id: number; date: string; data: string }>('SELECT id, date, data FROM measures WHERE date BETWEEN ? AND ? ORDER BY id', from, to).flatMap((r) => { const d = JSON.parse(r.data) as MeasureData; return d.positions.flatMap((p) => { const m = measure(p, d.rooms); return [...m.rows.map((k) => [r.id, r.date, d.customer, d.title, d.source?.number ?? null, p.name, k.text, k.part, k.formula, k.value, p.unit]), [r.id, r.date, d.customer, d.title, d.source?.number ?? null, p.name, 'Summe', '', '', billQty(p, m).qty, p.unit]] }) })
}
