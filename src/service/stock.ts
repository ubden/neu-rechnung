import type Big from 'big.js'
import type { DocData, DocKind, DocLine } from '../core/types.ts'
import { codeKey, isGtin } from '../core/barcode.ts'
import { dec, localToday, m2, plain, r2 } from '../core/calc.ts'
import { AppError } from '../core/errors.ts'
import { byCode, toUnit } from '../core/goods.ts'
import type { App } from './app.ts'
import { inventoryPdf } from '../pdf/inventory.ts'
import { fmtDate, fmtNum } from '../core/format.ts'
import { unitLabel } from '../core/units.ts'
import { readChain, type Chain } from './chain.ts'
import { csv } from './exports.ts'
import type { Product, StockArrival, StockMove, StockState } from './types.ts'

const DAY = /^\d{4}-\d{2}-\d{2}$/
const clean = (s: string) => s.trim().toLocaleLowerCase('de').replace(/\s+/g, ' ')
const q4 = (b: Big): string => plain(b.round(4))

// ---- Bestand ----
/** Bestand je Artikel, auf Wunsch zu einem früheren Tag. Gerechnet wird in Zehntausendsteln, damit nichts gerundet wird. */
export function onHand(app: App, until?: string): Map<number, string> {
  return new Map(app.db.all<{ id: number; n: number }>('SELECT product_id id, sum(CAST(round(CAST(qty AS NUMERIC) * 10000) AS INTEGER)) n FROM stock_moves WHERE date <= ? GROUP BY product_id', until ?? '9999-12-31').map((r) => [r.id, plain(dec(r.n).div(10000))]))
}
const low = (p: Product, q: string) => dec(q).lte(dec(p.minStock))
export const tracked = (app: App): Product[] => app.listProducts().filter((p) => p.stock)
export function lowCount(app: App): number { const h = onHand(app); return tracked(app).filter((p) => low(p, h.get(p.id) ?? '0')).length }
/** Aufgehobene Buchungen und ihre Gegenbuchungen zählen weder für den Preis noch als Zählung. */
const LIVE = 'undo_of IS NULL AND NOT EXISTS (SELECT 1 FROM stock_moves u WHERE u.undo_of = m.id)'
/** Gleitender Durchschnitt der Einkaufspreise. Ohne Preis am Wareneingang gilt der Einkaufspreis des Artikels. */
function averages(app: App, products: Map<number, Product>, until: string): Map<number, Big | null> {
  const at = new Map<number, { q: Big; avg: Big | null }>()
  for (const m of app.db.all<{ product_id: number; kind: string; qty: string; cost: string | null }>(`SELECT product_id, kind, qty, cost FROM stock_moves m WHERE date <= ? AND ${LIVE} ORDER BY date, id`, until)) {
    const x = at.get(m.product_id) ?? { q: dec(0), avg: null }, q = dec(m.qty)
    if (m.cost !== null && q.gt(0)) { const old = x.q.gt(0) && x.avg ? x.q : dec(0); x.avg = (x.avg ?? dec(0)).times(old).plus(dec(m.cost).times(q)).div(old.plus(q)) }
    x.q = x.q.plus(q); at.set(m.product_id, x)
  }
  return new Map([...products].map(([id, p]) => [id, at.get(id)?.avg ?? (p.cost ? dec(p.cost) : null)]))
}
export function stockState(app: App, until?: string | null): StockState {
  const day = until && DAY.test(until) ? until : '9999-12-31', list = tracked(app), hand = onHand(app, day), avg = averages(app, new Map(list.map((p) => [p.id, p])), day)
  const last = new Map(app.db.all<{ id: number; d: string }>(`SELECT product_id id, max(date) d FROM stock_moves m WHERE kind = 'count' AND date <= ? AND ${LIVE} GROUP BY product_id`, day).map((r) => [r.id, r.d]))
  const rows = list.map((p) => { const qty = hand.get(p.id) ?? '0', cost = avg.get(p.id) ?? null; return { product: p, qty, cost: cost && m2(r2(cost)), value: cost && dec(qty).gt(0) ? m2(r2(cost.times(qty))) : null, low: low(p, qty), counted: last.get(p.id) ?? null } })
  return { rows, value: m2(rows.reduce((s, r) => s.plus(dec(r.value)), dec(0))), low: rows.filter((r) => r.low).length, noCost: rows.filter((r) => r.cost === null && dec(r.qty).gt(0)).length, untracked: app.listProducts().length - list.length }
}
export function stockMoves(app: App, productId?: number | null, limit = 200): StockMove[] {
  return app.db.all<StockMove>(`SELECT m.id, m.product_id productId, p.name, json_extract(p.data, '$.unit') unit, m.kind, m.qty, m.counted, m.date, m.cost, m.note, m.doc_id docId, d.number, m.incoming_id incomingId, m.undo_of undoOf, m.created_at at,
    (SELECT u.id FROM stock_moves u WHERE u.undo_of = m.id) IS NOT NULL undone FROM stock_moves m JOIN products p ON p.id = m.product_id LEFT JOIN documents d ON d.id = m.doc_id ${productId ? 'WHERE m.product_id = ?' : ''} ORDER BY m.id DESC LIMIT ?`, ...(productId ? [productId] : []), Math.min(limit, 2000)).map((m) => ({ ...m, undone: !!m.undone }))
}

/** Inventarliste zum Stichtag als PDF oder Tabelle, oder eine leere Zählliste */
export async function stockExport(app: App, until: string | null, as: 'pdf' | 'csv' | 'count'): Promise<{ name: string; bytes: Uint8Array }> {
  const on = until && DAY.test(until) ? until : localToday(), s = stockState(app, on)
  if (as !== 'csv') return { name: `${as === 'count' ? 'Zaehlliste' : 'Inventar'}-${on}.pdf`, bytes: await inventoryPdf(s, on, app.company(), app.opt.fontsDir, as === 'count') }
  const rows = s.rows.map((r) => [r.product.articleNo ?? '', r.product.gtin ?? '', r.product.name, fmtNum(r.qty, 0, 4), unitLabel(r.product.unit), r.cost === null ? '' : fmtNum(r.cost), r.value === null ? '' : fmtNum(r.value), r.counted ? fmtDate(r.counted) : ''])
  return { name: `Inventar-${on}.csv`, bytes: new TextEncoder().encode(csv([['Artikelnummer', 'GTIN', 'Artikel', 'Bestand', 'Einheit', 'Einkaufspreis netto', 'Wert netto', 'Zuletzt gezählt'], ...rows])) }
}

// ---- Buchen ----
interface Move { productId: number; kind: StockMove['kind']; qty: string; date: string; counted?: string; cost?: string | null; docId?: number; incomingId?: number | null; undoOf?: number; note?: string }
const write = (app: App, m: Move): number => app.db.run('INSERT INTO stock_moves (product_id, kind, qty, counted, date, cost, doc_id, incoming_id, undo_of, note, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)', m.productId, m.kind, m.qty, m.counted ?? null, m.date, m.cost || null, m.docId ?? null, m.incomingId ?? null, m.undoOf ?? null, (m.note ?? '').slice(0, 300), new Date().toISOString())
const day = (d?: string | null) => { if (!d) return localToday(); if (!DAY.test(d) || d > localToday()) throw new AppError('stock_date'); return d }
const track = (app: App, id: number): Product => { const p = app.product(id); if (!p) throw new AppError('not_found'); return p.stock ? p : app.saveProductRow({ ...p, stock: true }) }

export interface Booking { kind: 'in' | 'out'; items: { productId: number; qty: string; /** Einkaufspreis netto je Einheit */ cost?: string | null }[]; date?: string | null; note?: string; incomingId?: number | null }
/** Wareneingang oder Entnahme. Wer Ware einbucht, will den Bestand geführt haben, deshalb schaltet das die Führung ein. */
export function bookStock(app: App, b: Booking): number {
  const date = day(b.date), items = b.items.filter((i) => !dec(i.qty).eq(0))
  if (!items.length) throw new AppError('stock_empty')
  return app.db.tx(() => {
    if (b.incomingId && app.db.get(`SELECT 1 FROM stock_moves m WHERE incoming_id = ? AND ${LIVE}`, b.incomingId)) throw new AppError('stock_booked')
    for (const i of items) {
      if (dec(i.qty).lt(0)) throw new AppError('stock_negative')
      const p = track(app, i.productId), cost = b.kind === 'in' && i.cost ? plain(dec(i.cost).round(6)) : null
      write(app, { productId: p.id, kind: b.kind, qty: q4(b.kind === 'in' ? dec(i.qty) : dec(i.qty).neg()), date, cost, incomingId: b.incomingId, note: b.note })
      if (cost && cost !== p.cost) app.saveProductRow({ ...p, cost })
    }
    app.db.audit(b.kind === 'in' ? 'stock_in' : 'stock_out', 'stock', null, { date, items: items.map((i) => [i.productId, i.qty, i.cost ?? null]), incoming: b.incomingId ?? null, note: b.note ?? '' })
    return items.length
  })
}
/** Zählung. Gebucht wird der Unterschied zum Bestand jenes Tages, auch wenn er null ist: Das ist der Nachweis, dass gezählt wurde. */
export function countStock(app: App, items: { productId: number; counted: string }[], date?: string | null, note = ''): number { return app.db.tx(() => countRows(app, items, date, note)) }
/** Nur in einer Transaktion aufrufen. */
export function countRows(app: App, items: { productId: number; counted: string }[], date?: string | null, note = ''): number {
  const on = day(date), have = onHand(app, on), diffs: [number, string, string][] = []
  if (!items.length) throw new AppError('stock_empty')
  for (const i of items) {
    const p = track(app, i.productId), counted = q4(dec(i.counted)), diff = q4(dec(counted).minus(dec(have.get(p.id))))
    if (dec(counted).lt(0)) throw new AppError('stock_negative')
    write(app, { productId: p.id, kind: 'count', qty: diff, counted, date: on, note }); diffs.push([p.id, counted, diff])
  }
  app.db.audit('stock_count', 'stock', null, { date: on, items: diffs, note })
  return diffs.filter((d) => d[2] !== '0').length
}
/** Legt fest, für welche Artikel ein Bestand geführt wird. */
export function trackStock(app: App, ids: number[]): void {
  const on = new Set(ids)
  app.db.tx(() => { for (const p of app.listProducts()) if (!!p.stock !== on.has(p.id)) app.saveProductRow({ ...p, stock: on.has(p.id) || undefined }) })
}
/** Hebt eine Buchung von Hand auf. Was aus Belegen kommt, ändert sich nur über den Beleg. */
export function undoMove(app: App, id: number): void {
  const m = app.db.get<{ id: number; product_id: number; kind: StockMove['kind']; qty: string; date: string; doc_id: number | null; undo_of: number | null }>('SELECT * FROM stock_moves WHERE id = ?', id)
  if (!m) throw new AppError('not_found')
  if (m.doc_id !== null || m.undo_of !== null || app.db.get('SELECT 1 FROM stock_moves WHERE undo_of = ?', id)) throw new AppError('locked')
  app.db.tx(() => { write(app, { productId: m.product_id, kind: m.kind, qty: q4(dec(m.qty).neg()), date: m.date, undoOf: id }); app.db.audit('stock_undo', 'stock', id, { product: m.product_id, qty: m.qty }) })
}

// ---- Aus Belegen ----
/** Diese Belege bewegen nichts: Sie kündigen an, berechnen nur Beträge oder rechnen einen Einkauf ab. */
const STILL = new Set<DocKind>(['quote', 'order', 'proforma', 'partial', 'prepayment', 'self_billing'])
interface Doc { id: number; kind: DocKind; lines: DocLine[] }
type Flow = Map<number, Big>

/** Findet den Artikel zu einer Zeile, auch wenn sie von Hand getippt oder vor der Bestandsführung angelegt wurde. */
function finder(app: App): (l: DocLine) => Product | undefined {
  const all = tracked(app), byId = new Map(all.map((p) => [p.id, p])), byNo = new Map(all.filter((p) => p.articleNo).map((p) => [clean(p.articleNo!), p])), names = new Map(all.map((p) => [clean(p.name), p]))
  return (l) => {
    if (l.deductionOf || l.optional) return undefined
    if (l.productId) { const p = byId.get(l.productId); if (p) return p; const old = app.product(l.productId); return old?.stock ? old : undefined }
    return (l.articleNo ? byNo.get(clean(l.articleNo)) : undefined) ?? names.get(clean(l.name))
  }
}
/**
 * Wie viel Ware das Haus mit diesen Belegen verlassen hat. Lieferschein und Rechnung über dieselbe Auftragszeile sind dieselbe Ware,
 * deshalb zählt je Ursprungszeile die größere der beiden Mengen und nicht ihre Summe.
 */
function gone(docs: Doc[], chain: Chain | undefined, find: (l: DocLine) => Product | undefined, only: Set<string>): Flow {
  const kind = (id: string) => origin.get(id), origin = new Map<string, DocKind>()
  for (const d of chain?.docs.values() ?? []) if (d.kind === 'order' || d.kind === 'delivery') for (const l of d.lines) origin.set(l.id, d.kind)
  const roots = new Map<string, { p: number; sent: Big; billed: Big }>()
  for (const d of docs) for (const l of d.lines) {
    const root = (l.trace ?? []).find((t) => kind(t) === 'order') ?? (l.trace ?? []).find((t) => kind(t) === 'delivery') ?? l.id
    if (only.size && !only.has(root) && !only.has(l.id)) continue
    const p = find(l); if (!p) continue
    const k = `${root}|${p.id}`, r = roots.get(k) ?? { p: p.id, sent: dec(0), billed: dec(0) }, q = toUnit(dec(l.qty), l.unit, p.unit)
    if (d.kind === 'delivery') r.sent = r.sent.plus(q); else r.billed = r.billed.plus(q)
    roots.set(k, r)
  }
  const out: Flow = new Map()
  for (const r of roots.values()) out.set(r.p, (out.get(r.p) ?? dec(0)).plus(r.sent.abs().gte(r.billed.abs()) ? r.sent : r.billed))
  return out
}
const load = (app: App, id: number): (Doc & { data: DocData }) | undefined => { const r = app.db.get<{ id: number; kind: DocKind; data: string }>("SELECT id, kind, data FROM documents WHERE id = ? AND status = 'final'", id); if (!r) return undefined; const data = JSON.parse(r.data) as DocData; return { id, kind: r.kind, lines: data.lines, data } }
const before = (app: App, d: DocData): (Doc & { data: DocData })[] => (d.preceding ?? []).flatMap((r) => { const x = r.id === undefined ? undefined : load(app, r.id); return x ? [x] : [] })
/** Teilrechnungen, an deren Stelle eine Schlussrechnung tritt. Sie enthält deren Ware noch einmal vollständig. */
function replaced(app: App, x: { kind: DocKind; data: DocData }): Doc[] {
  if (x.kind === 'final' || x.kind === 'partial_final') return before(app, x.data).filter((d) => d.kind === 'part_invoice')
  return x.kind === 'correction' ? before(app, x.data).flatMap((d) => replaced(app, d)) : []
}
/** Veränderung des Bestands durch einen Beleg, je Artikel. Funktioniert vor und nach dem Festschreiben gleich. */
function effect(app: App, id: number, d: DocData, act: 'issue' | 'void' | 'restore'): Flow {
  const out: Flow = new Map()
  if (STILL.has(d.kind) || d.noStock || !tracked(app).length) return out
  const find = finder(app), me: Doc = { id, kind: d.kind, lines: d.lines }
  if (d.kind === 'credit_note') {
    if (d.restock !== false) for (const l of d.lines) { const p = find(l); if (p) out.set(p.id, (out.get(p.id) ?? dec(0)).plus(toUnit(dec(l.qty), l.unit, p.unit))) }
    return out
  }
  const prev = d.kind === 'cancellation' || d.kind === 'correction' ? before(app, d) : [], old = act === 'issue' ? [...prev, ...(d.kind === 'correction' ? [] : replaced(app, { kind: d.kind, data: d }))] : []
  const now = d.kind === 'cancellation' ? prev.flatMap((p) => replaced(app, p)) : [me]
  const mine = new Set([id, ...old.map((x) => x.id), ...now.map((x) => x.id)]), traced = [...old, ...now].some((x) => x.lines.some((l) => l.trace?.length)) || act !== 'issue'
  const chain = traced ? readChain(app) : undefined
  const others: Doc[] = chain ? [...chain.docs].flatMap(([k, x]) => (mine.has(k) || chain.gone.has(k) || STILL.has(x.kind) || x.kind === 'credit_note' || x.kind === 'cancellation' ? [] : [{ id: k, ...x }])) : []
  const only = new Set([...old, ...now].flatMap((x) => x.lines.flatMap((l) => [l.id, ...(l.trace ?? [])])))
  const a = gone([...others, ...(act === 'void' ? now : old)], chain, find, only), b = gone([...others, ...(act === 'void' ? [] : now)], chain, find, only)
  for (const p of new Set([...a.keys(), ...b.keys()])) out.set(p, dec(a.get(p)?.toString()).minus(dec(b.get(p)?.toString())))
  return out
}
/** Nur in der Transaktion des Festschreibens oder Stornierens aufrufen. */
export function moveForDoc(app: App, id: number, d: DocData, act: 'issue' | 'void' | 'restore' = 'issue'): void {
  const today = localToday(), left = d.serviceDate || d.date, date = act !== 'issue' || left > today || !DAY.test(left) ? today : left
  for (const [productId, q] of effect(app, id, d, act)) if (!q.eq(0)) write(app, { productId, kind: q.lt(0) ? 'sale' : 'return', qty: q4(q), date, docId: id })
}
/** Zeilen eines Entwurfs, für die der Bestand nicht reicht. */
export function shortages(app: App, d: DocData): { line: number; product: Product; have: string }[] {
  const flow = effect(app, -1, d, 'issue')
  if (![...flow.values()].some((q) => q.lt(0))) return []
  const hand = onHand(app), find = finder(app), seen = new Set<number>()
  return d.lines.flatMap((l, line) => {
    const p = find(l), q = p && flow.get(p.id)
    if (!p || !q || seen.has(p.id) || q.gte(0)) return []
    seen.add(p.id); const have = hand.get(p.id) ?? '0'
    return dec(have).plus(q).lt(0) ? [{ line, product: p, have }] : []
  })
}

// ---- Wareneingang aus einer Eingangsrechnung ----
const alias = (l: { articleNo?: string; name: string }) => clean(`${l.articleNo ?? ''}|${l.name}`).slice(0, 200)
/** Ordnet die Zeilen einer Eingangsrechnung den eigenen Artikeln zu. Eine einmal getroffene Wahl merkt sich das Programm samt Umrechnung, etwa Karton zu Stück. */
export function arrivals(app: App, incomingId: number): StockArrival[] {
  const r = app.db.get<{ parsed: string | null; supplier: string | null }>('SELECT parsed, supplier FROM incoming WHERE id = ?', incomingId)
  if (!r) throw new AppError('not_found')
  const lines = r.parsed ? (JSON.parse(r.parsed) as { lines: { name: string; articleNo?: string; gtin?: string; qty: string; unit: string; net: string }[] }).lines : [], list = app.listProducts(), from = clean(r.supplier ?? '')
  return lines.filter((l) => dec(l.qty).gt(0)).map((l) => {
    const known = list.flatMap((p) => (p.alias ?? []).filter((a) => a.s === from && a.k === alias(l)).map((a) => ({ p, f: a.f })))[0]
    const p = known?.p ?? (l.gtin && isGtin(l.gtin) ? byCode(list, l.gtin) : undefined) ?? list.find((x) => clean(x.name) === clean(l.name))
    const f = dec(known?.f ?? '1'), qty = known ? dec(l.qty).times(f) : p ? toUnit(dec(l.qty), l.unit, p.unit) : dec(l.qty)
    return { name: l.name, articleNo: l.articleNo, gtin: l.gtin && isGtin(l.gtin) ? codeKey(l.gtin) : undefined, billed: plain(dec(l.qty)), unit: l.unit, qty: q4(qty), net: m2(dec(l.net)), productId: p?.id ?? null }
  })
}
export function bookArrival(app: App, incomingId: number, items: { index: number; productId: number; qty: string }[]): number {
  const lines = arrivals(app, incomingId), r = app.db.get<{ supplier: string | null; number: string | null; date: string | null }>('SELECT supplier, number, date FROM incoming WHERE id = ?', incomingId)!, from = clean(r.supplier ?? '')
  const raw = (JSON.parse(app.db.get<{ parsed: string }>('SELECT parsed FROM incoming WHERE id = ?', incomingId)!.parsed) as { lines: { name: string; articleNo?: string; qty: string }[] }).lines.filter((l) => dec(l.qty).gt(0))
  const take = items.filter((i) => lines[i.index] && dec(i.qty).gt(0))
  const n = bookStock(app, { kind: 'in', incomingId, note: [r.supplier, r.number].filter(Boolean).join(', '), items: take.map((i) => ({ productId: i.productId, qty: i.qty, cost: dec(lines[i.index].net).gt(0) ? plain(dec(lines[i.index].net).div(dec(i.qty)).round(6)) : null })) })
  app.db.tx(() => {
    for (const i of take) {
      const p = app.product(i.productId)!, k = alias(raw[i.index]), f = plain(dec(i.qty).div(dec(raw[i.index].qty)).round(6))
      for (const o of app.listProducts()) if (o.id !== p.id && o.alias?.some((a) => a.s === from && a.k === k)) app.saveProductRow({ ...o, alias: o.alias.filter((a) => a.s !== from || a.k !== k) })
      app.saveProductRow({ ...p, alias: [...(p.alias ?? []).filter((a) => a.s !== from || a.k !== k), { s: from, k, f }].slice(-30) })
    }
  })
  return n
}
/** Tag, an dem die Ware dieser Rechnung eingebucht wurde */
export const arrivedOn = (app: App, incomingId: number): string | null => app.db.get<{ d: string }>(`SELECT date d FROM stock_moves m WHERE incoming_id = ? AND ${LIVE} ORDER BY id LIMIT 1`, incomingId)?.d ?? null
