/** Umsatzsteuer-Voranmeldung aus Rechnungen, Zahlungen und Ausgaben. Gesendet wird sie vom Nutzer in Mein ELSTER oder, wenn er das eingerichtet hat, direkt (elster.ts). */
import type Big from 'big.js'
import { addDays, computeTotals, dec, localToday, m2, r2 } from '../core/calc.ts'
import { category, entryTitle, type CategoryId } from '../core/categories.ts'
import { DOC_TYPES } from '../core/doctypes.ts'
import { AppError } from '../core/errors.ts'
import { taxOf } from '../core/tax.ts'
import { findTaxNo, isLand, type Land } from '../core/taxno.ts'
import type { DocData, DocKind, TaxCase } from '../core/types.ts'
import { buyKz, dueOf, firstPeriod, isPeriod, KIND_KZ, nextPeriod, PAID_KZ, periodOf, periodsOf, prevPeriod, rangeOf, saleKz, VAT_FIELDS, vatField, vatFigures, vatXml, whole, XML_FROM, XML_KNOWN, type VatKind, type VatRule } from '../core/vat.ts'
import { vatPdf } from '../pdf/vat.ts'
import type { App } from './app.ts'
import { bankOpen } from './bank.ts'
import { livePays, waiting, type Pay } from './entries.ts'
import { csv } from './exports.ts'
import type { EntryTax, VatChange, VatItem, VatLine, VatOwn, VatPage, VatPeriod, VatReport, VatSetup } from './types.ts'
import { safeName } from './zip.ts'

/** Alles, was der Nutzer festlegt. Regeln gelten ab ihrem Jahr, bis eine neue kommt. */
interface Config { since: string; land?: Land; years: Record<string, VatRule>; /** Sondervorauszahlung je Jahr */ special: Record<string, string>; own: VatOwn[] }
interface Filed { id: number; period: string; at: string; corrected: number; data: string }
export interface Snapshot { kz: Record<string, string>; result: string; /** Feld, Beleg und Betrag, damit eine spätere Abweichung erklärt werden kann */ items: [string, string, string][] }
const config = (app: App): Config | undefined => app.setting<Config>('vat')
const filings = (app: App): Filed[] => app.db.all<Filed>('SELECT id, period, at, corrected, data FROM vat_returns WHERE voided = 0 ORDER BY id')
const DEFAULT: VatRule = { period: 'quarter', basis: 'soll', extended: false }
/** Regel eines Jahres: die letzte, die bis dahin gespeichert wurde, sonst die erste danach */
export function ruleOf(c: Pick<Config, 'years'> | undefined, year: number): VatRule {
  const years = Object.keys(c?.years ?? {}).map(Number).sort((a, b) => a - b), y = years.filter((x) => x <= year).at(-1) ?? years[0]
  return y === undefined ? DEFAULT : c!.years[y]
}

// ---- Was wann entsteht ----
/** Ein Beleg verändert an einem Tag die Beträge einzelner Felder. `36` und `39` sind Steuer, alles andere folgt dem Feld. */
interface Move { date: string; party: string; number: string; ref: string; docId?: number; entryId?: number; kz: Map<string, Big> }
interface Doc { /** Tag, ab dem eine stornierte Gutschrift nicht mehr zählt */ gone?: string; id: number; kind: DocKind; number: string; date: string; partner: string; made: string; data: DocData }
interface Content { gross: Big; tax: Big; parts: Map<string, Big> }
const NONE: Content = { gross: dec(0), tax: dec(0), parts: new Map() }
const NEVER = '9999-12-31'
const put = (m: Map<string, Big>, k: string, v: Big) => { m.set(k, (m.get(k) ?? dec(0)).plus(v)) }
const endOfNext = (day: string): string => { const y = Number(day.slice(0, 4)), m = Number(day.slice(5, 7)); return addDays(new Date(Date.UTC(y, m + 1, 1, 12)).toISOString().slice(0, 10), -1) }
export const supplyDay = (d: DocData, date: string): string => d.serviceDate || d.periodEnd || date

/** Netto und Steuer je Steuerfall. Die Rechnung fasst Fälle mit gleicher Kategorie zusammen, der Vordruck trennt sie. */
function casesOf(d: DocData): { taxCase: TaxCase; net: Big; tax: Big }[] {
  const t = computeTotals(d), ship = d.shippingTaxCase ?? d.lines[0]?.taxCase ?? 'S19'
  return t.groups.flatMap((g) => {
    const key = (c: TaxCase) => taxOf(c).category === g.category && taxOf(c).rate === g.rate, all = [...new Set([...d.lines.filter((x) => !x.optional).map((x) => x.taxCase), ...(dec(t.shipping).eq(0) ? [] : [ship])])].filter(key)
    if (all.length < 2) return [{ taxCase: all[0] ?? g.taxCase, net: dec(g.basis), tax: dec(g.tax) }]
    let left = dec(g.basis), tax = dec(g.tax)
    return all.map((taxCase, i) => {
      const last = i === all.length - 1, sum = d.lines.reduce((s, x, n) => (x.taxCase === taxCase && !x.optional ? s.plus(t.lines[n].net) : s), dec(0)).minus(t.allowances.filter((a) => a.taxCase === taxCase).reduce((s, a) => s.plus(a.amount), dec(0))).plus(ship === taxCase ? t.shipping : 0)
      const net = last ? left : sum, x = last ? tax : r2(net.times(g.rate).div(100)); left = left.minus(net); tax = tax.minus(x)
      return { taxCase, net, tax: x }
    })
  })
}
function contentOf(d: DocData, kind: DocKind, buy: boolean): Content {
  const c: Content = { gross: dec(0), tax: dec(0), parts: new Map() }
  for (const x of casesOf(d)) {
    c.gross = c.gross.plus(x.net).plus(x.tax); c.tax = c.tax.plus(x.tax)
    const kz = buy ? buyKz(x.taxCase) : saleKz(x.taxCase)
    if (kz) put(c.parts, kz, kz === '66' ? x.tax : kz === 'margin' ? x.net.plus(x.tax) : x.net)
  }
  return kind === 'credit_note' ? less(NONE, c) : c
}
const less = (a: Content, b: Content): Content => { const parts = new Map(a.parts); for (const [k, v] of b.parts) put(parts, k, v.neg()); return { gross: a.gross.minus(b.gross), tax: a.tax.minus(b.tax), parts } }

interface Context { cfg?: Config; /** Wann ein Zeitraum zum ersten Mal gesendet wurde. Alles vor dem Beginn gilt als längst gesendet. */ sent: (day: string) => string | undefined }
const context = (app: App, cfg: Config | undefined): Context => {
  const first = new Map<string, string>(); for (const f of filings(app)) if (!first.has(f.period)) first.set(f.period, f.at)
  return { cfg, sent: (day) => (cfg && day < rangeOf(cfg.since).from ? '' : first.get(periodOf(day, ruleOf(cfg, Number(day.slice(0, 4))).period))) }
}

function docMoves(app: App, cx: Context): Move[] {
  const docs = new Map(app.db.all<Omit<Doc, 'data'> & { data: string }>("SELECT id, kind, number, date, partner, coalesce(finalized_at, date) made, data FROM documents WHERE status = 'final'").filter((d) => DOC_TYPES[d.kind].isInvoice).map((d) => [d.id, { ...d, data: JSON.parse(d.data) as DocData } as Doc]))
  const links = app.db.all<{ doc_id: number; ref_id: number; kind: DocKind }>("SELECT doc_id, ref_id, kind FROM doc_links WHERE kind IN ('correction','cancellation','credit_note','final','partial_final')").filter((x) => docs.has(x.doc_id) && docs.has(x.ref_id))
  const prev = new Map(links.filter((x) => x.kind === 'correction' || x.kind === 'cancellation').map((x) => [x.doc_id, x.ref_id]))
  const periodAt = (d: Doc) => { const s = supplyDay(d.data, d.date); return periodOf(s, ruleOf(cx.cfg, Number(s.slice(0, 4))).period) }
  // Storno und neue Rechnung über dieselbe Leistung sind zusammen eine Berichtigung.
  const taken = new Set<number>()
  for (const c of [...docs.values()].filter((d) => d.kind === 'cancellation').sort((a, b) => a.id - b.id)) {
    const old = docs.get(prev.get(c.id) ?? -1); if (!old || old.kind === 'credit_note') continue
    const until = addDays(c.made.slice(0, 10), 31), again = [...docs.values()].filter((d) => d.id > c.id && !taken.has(d.id) && !prev.has(d.id) && d.kind !== 'credit_note' && (d.kind === 'self_billing') === (old.kind === 'self_billing') && d.partner === old.partner && d.made.slice(0, 10) <= until && periodAt(d) === periodAt(old)).sort((a, b) => a.id - b.id)[0]
    if (again) { taken.add(again.id); prev.set(again.id, c.id) }
  }
  const root = (id: number): number => { let r = id; for (let n = 0; n < 200 && prev.has(r); n++) r = prev.get(r)!; return r }
  // Erstattungen gehören zu ihrer Rechnung. Ohne Bezug stehen sie für sich.
  const credits = new Map<number, Doc[]>(), linked = new Set(links.filter((x) => x.kind === 'credit_note').map((x) => x.doc_id))
  for (const id of linked) {
    const x = links.find((n) => n.doc_id === id && n.kind === 'credit_note')!, d = docs.get(id)!, undo = [...docs.values()].find((n) => prev.get(n.id) === id), k = root(x.ref_id), l = credits.get(k), sent = undo && cx.sent(d.date)
    if (undo && (sent === undefined || sent >= undo.made)) continue
    const it: Doc = { ...d, gone: undo?.date }; if (l) l.push(it); else credits.set(k, [it])
  }
  const chains = new Map<number, Doc[]>(); for (const d of docs.values()) { const k = root(d.id), l = chains.get(k); if (linked.has(k)) continue; if (l) l.push(d); else chains.set(k, [d]) }
  const pays = new Map<number, Pay[]>(); for (const p of livePays(app, 'doc_id IS NOT NULL')) { const l = pays.get(p.doc_id!); if (l) l.push(p); else pays.set(p.doc_id!, [p]) }
  // Eine Schlussrechnung sagt, wann die Leistung hinter den Abschlägen erbracht war.
  const live = (k: number): Doc | undefined => { const l = chains.get(k)?.toSorted((a, b) => a.id - b.id).at(-1); return l?.kind === 'cancellation' ? undefined : l }
  const settled = new Map<number, string>(); for (const x of links) if (x.kind === 'final' || x.kind === 'partial_final') { const f = live(root(x.doc_id)); if (f) settled.set(root(x.ref_id), supplyDay(f.data, f.date)) }

  const out: Move[] = []
  for (const [k, list] of chains) {
    const chain = list.sort((a, b) => a.id - b.id), buy = chain[0].kind === 'self_billing', back = credits.get(k) ?? [], mine = [...chain, ...back].flatMap((d) => pays.get(d.id) ?? []).sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id)
    const day = (d: Doc) => settled.get(k) ?? (d.kind === 'partial' || d.kind === 'prepayment' ? NEVER : supplyDay(d.data, d.date)), start = day(chain[0]), first = start < NEVER ? start : mine[0]?.date ?? chain[0].date
    const ist = ruleOf(cx.cfg, Number(first.slice(0, 4))).basis === 'ist'
    // Stände der Rechnung: Eine Berichtigung wirkt zurück, solange der Zeitraum noch nicht gesendet ist oder wenn die Steuer zu niedrig war. Sonst zählt sie ab ihrem Tag (§ 17 UStG).
    const steps: { from: string; doc: Doc; c: Content; day: string }[] = []
    for (const d of chain) {
      const x = { from: '', doc: d, c: d.kind === 'cancellation' ? NONE : contentOf(d.data, d.kind, buy), day: day(d) }, was = steps.at(-1)
      if (!was) { steps.push(x); continue }
      if (d.kind === 'cancellation') { x.day = was.day; if (chain.some((n) => prev.get(n.id) === d.id)) continue }
      const base = ist && !buy ? mine[0]?.date : was.day === NEVER ? mine[0]?.date : was.day, sent = base === undefined ? undefined : cx.sent(base)
      if (sent === undefined || sent >= d.made || (!buy && x.c.tax.gt(was.c.tax))) steps[steps.length - 1] = { ...x, from: was.from }
      else steps.push({ ...x, from: d.date })
    }
    const goods = (x: (typeof steps)[number]) => (x.day === NEVER || x.doc.date < x.day ? x.day : x.doc.date < endOfNext(x.day) ? x.doc.date : endOfNext(x.day))
    const at = (D: string): Map<string, Big> => {
      const m = new Map<string, Big>(), s = steps.filter((x) => x.from <= D).at(-1)!, now = back.filter((b) => b.date <= D && !(b.gone && b.gone <= D)).reduce((c, b) => { const n = contentOf(b.data, b.kind, buy); return less(c, less(NONE, n)) }, s.c), sum = (type: Pay['type']) => mine.filter((p) => p.type === type && p.date <= D).reduce((a, p) => a.plus(p.amount), dec(0))
      const paid = sum('payment'), lost = sum('writeoff'), cut = sum('skonto').plus(lost)
      // Ist alles storniert oder erstattet, verteilt sich noch nicht zurückgezahltes Geld wie in der letzten Rechnung.
      const shape = now.gross.eq(0) ? steps.filter((x) => !x.c.gross.eq(0) && x.from <= D).at(-1)?.c ?? NONE : now
      for (const [kz, v] of now.parts) {
        if (now.gross.eq(0)) break
        const full = now.gross.minus(cut).div(now.gross), part = (f: Big) => { const x = r2(v.times(f)); if (!x.eq(0)) put(m, kz, x) }
        if (PAID_KZ.has(kz)) { if (ist) continue; if (D >= s.day) { part(full); if (!lost.eq(0) && kz !== '60') put(m, '50', r2(v.times(lost).div(now.gross))) } else part(paid.div(now.gross).gt(1) ? dec(1) : paid.div(now.gross)) }
        else if (D >= (kz === '41' || kz === '89' ? goods(s) : s.day)) part(full)
      }
      if (ist && !shape.gross.eq(0)) for (const [kz, v] of shape.parts) if (PAID_KZ.has(kz)) put(m, kz, r2(v.times(paid).div(shape.gross)))
      return m
    }
    const days = [...new Set([...steps.flatMap((x) => [x.from, x.day, goods(x)]), ...back.flatMap((b) => [b.date, b.gone ?? '']), ...mine.map((p) => p.date)])].filter((d) => d && d !== NEVER).sort()
    let before = new Map<string, Big>()
    for (const D of days) {
      const now = at(D), diff = new Map<string, Big>(); for (const kz of new Set([...now.keys(), ...before.keys()])) { const v = (now.get(kz) ?? dec(0)).minus(before.get(kz) ?? 0); if (!v.eq(0)) diff.set(kz, v) }
      before = now; if (!diff.size) continue
      const d = back.find((b) => b.date === D) ?? steps.find((x) => x.from === D)?.doc ?? steps.filter((x) => x.from <= D).at(-1)!.doc
      out.push({ date: D, party: d.partner, number: d.number, ref: `d${d.id}`, docId: d.id, kz: diff })
    }
  }
  return out
}

interface EntryRaw { id: number; incoming_id: number | null; supplier: string; number: string; date: string; category: CategoryId; gross: string; taxes: string; vat: VatKind | ''; note: string }
function entryMoves(app: App, cx: Context): { moves: Move[]; untaxed: Move[] } {
  const moves: Move[] = [], untaxed: Move[] = [], pays = new Map<number, Pay[]>()
  for (const p of livePays(app, 'entry_id IS NOT NULL')) { const g = pays.get(p.entry_id!); if (g) g.push(p); else pays.set(p.entry_id!, [p]) }
  for (const e of app.db.all<EntryRaw>('SELECT id, incoming_id, supplier, number, date, category, gross, taxes, vat, note FROM live_entries')) {
    const c = category(e.category), gross = dec(e.gross), taxes = JSON.parse(e.taxes) as EntryTax[], mine = pays.get(e.id) ?? [], full = new Map<string, Big>()
    const add = (date: string, kz: Map<string, Big>) => { for (const [k, v] of kz) if (v.eq(0)) kz.delete(k); if (kz.size) moves.push({ date, party: entryTitle(e), number: e.number, ref: `e${e.id}`, entryId: e.id, kz }) }, share = (f: Big) => new Map([...full].map(([k, v]) => [k, r2(v.times(f))]))
    if (c.dir === 'out') { if (e.vat) put(full, KIND_KZ[e.vat], gross); else for (const t of taxes) put(full, t.rate === 'import' ? '62' : '66', dec(t.tax)) }
    else for (const t of taxes) {
      const net = taxes.length === 1 ? gross.minus(t.tax) : r2(dec(t.tax).times(100).div(t.rate)), kz = t.rate === '19' ? '81' : t.rate === '7' ? '86' : '35'
      put(full, kz, net); if (kz === '35') put(full, '36', dec(t.tax))
    }
    if (!full.size) { if (c.dir === 'in' && c.tax !== undefined) untaxed.push({ date: e.date, party: entryTitle(e), number: e.number, ref: `e${e.id}`, entryId: e.id, kz: new Map([['', gross]]) }); continue }
    if (c.dir === 'in' && ruleOf(cx.cfg, Number(e.date.slice(0, 4))).basis === 'ist') {
      let sum = dec(0), was = new Map<string, Big>()
      for (const p of mine.filter((x) => x.type === 'payment')) { sum = sum.plus(p.amount); const now = share(sum.div(gross)); add(p.date, new Map([...now].map(([k, v]) => [k, v.minus(was.get(k) ?? 0)]))); was = now }
      continue
    }
    add(e.date, new Map(full))
    // Skonto und nie bezahlte Rechnungen mindern Entgelt und Vorsteuer an dem Tag, an dem sie feststehen.
    let cut = dec(0), was = share(dec(0))
    for (const p of mine.filter((x) => x.type !== 'payment')) {
      cut = cut.plus(p.amount); const now = share(cut.div(gross)), diff = new Map([...now].map(([k, v]) => [k, v.minus(was.get(k) ?? 0).neg()])), tax = diff.get('66')
      if (p.type === 'writeoff' && tax) diff.set('37', tax.neg()); if (p.type === 'writeoff' && c.dir === 'in') for (const k of ['81', '86', '35']) if (diff.has(k)) put(diff, '50', diff.get(k)!.neg())
      add(p.date, diff); was = now
    }
  }
  return { moves, untaxed }
}
const ownIn = (cfg: Config | undefined, p: string): VatOwn[] => { const { from } = rangeOf(p); return (cfg?.own ?? []).filter((o) => o.from === p || (o.each && rangeOf(o.from).from <= from && (!o.to || rangeOf(o.to).from >= from))) }

// ---- Voranmeldung eines Zeitraums ----
interface Sums { sums: Map<string, Big>; items: Map<string, VatItem[]>; refs: [string, string, string][] }
function sumUp(cfg: Config | undefined, moves: Move[], p: string): Sums {
  const { from, to } = rangeOf(p), sums = new Map<string, Big>(), items = new Map<string, VatItem[]>(), byRef = new Map<string, Big>()
  const add = (kz: string, v: Big, x: Omit<VatItem, 'amount'>, ref: string) => { if (v.eq(0)) return; put(sums, kz, v); put(byRef, `${kz}|${ref}`, v); const it = { ...x, amount: m2(v) }, l = items.get(kz); if (l) l.push(it); else items.set(kz, [it]) }
  for (const m of moves) if (m.date >= from && m.date <= to) for (const [kz, v] of m.kz) add(kz, v, { date: m.date, party: m.party, number: m.number, ...(m.docId ? { docId: m.docId } : { entryId: m.entryId }) }, m.ref)
  for (const o of ownIn(cfg, p)) add(o.kz, dec(o.amount), { date: to, party: o.note, number: '', own: o.id }, `o${o.id}`)
  const y = Number(p.slice(0, 4)), rule = ruleOf(cfg, y), special = cfg?.special[y]
  if (special && rule.extended && rule.period === 'month' && p === periodsOf(y, rule.period).at(-1)) add('39', dec(special), { date: to, party: '', number: '' }, 's')
  for (const l of items.values()) l.sort((a, b) => a.date.localeCompare(b.date))
  return { sums, items, refs: [...byRef].filter(([, v]) => !v.eq(0)).map(([k, v]) => [k.split('|')[0], k.split('|')[1], m2(v)]) }
}
const same = (a: Record<string, string>, b: Record<string, string>): boolean => { const k = Object.keys(a); return k.length === Object.keys(b).length && k.every((x) => a[x] === b[x]) }
const smallNow = (app: App): boolean => !!app.setting<{ smallBusiness?: boolean }>('company')?.smallBusiness
/** Wer erst später Kleinunternehmer wurde, hat davor noch Vorsteuer und versteuerte Umsätze. */
const deducts = (app: App, sums: Map<string, Big>): boolean => !smallNow(app) || ['66', '81', '86'].some((k) => sums.has(k))
/** Kleinunternehmer geben nur ab, wenn sie für einen Einkauf selbst Steuer schulden (§ 18 Abs. 4a UStG). */
const owes = (app: App, p?: string): boolean => { const { from, to } = p ? rangeOf(p) : { from: '', to: NEVER }; return !!app.db.get("SELECT 1 FROM live_entries WHERE (vat <> '' OR taxes <> '[]') AND date BETWEEN ? AND ? LIMIT 1", from, to) }

function reports(app: App) {
  const cfg = config(app), cx = context(app, cfg), { moves, untaxed } = entryMoves(app, cx), all = [...docMoves(app, cx), ...moves], sent = filings(app)
  const figures = (p: string) => { const s = sumUp(cfg, all, p); return { ...s, ...vatFigures(s.sums, deducts(app, s.sums)) } }
  return { cfg, untaxed, sent, figures }
}
/** Zeitraum, der als Erstes fällig ist. Ohne Belege zu lesen, weil die Startseite danach fragt. */
export function vatDue(app: App): { period: string; due: string; days: number } | null {
  const cfg = config(app); if (!cfg || !app.prefs().modules.includes('vat')) return null
  const today = localToday(), done = new Set(filings(app).map((f) => f.period)), small = smallNow(app)
  for (let p = cfg.since, n = 0; rangeOf(p).to < today && n < 600; p = step(cfg, p), n++) if (!done.has(p) && (!small || owes(app, p))) { const due = dueOf(p, ruleOf(cfg, Number(p.slice(0, 4))).extended); return { period: p, due, days: Math.round((Date.parse(due) - Date.parse(today)) / 864e5) } }
  return null
}
/** Zeitraum bis zu diesem Tag, für den noch keine Voranmeldung vermerkt ist */
export function vatOpen(app: App, to: string): string | null { const d = vatDue(app); return d && rangeOf(d.period).to <= to ? d.period : null }
export const vatShown = (app: App): boolean => app.prefs().modules.includes('vat') && (!smallNow(app) || owes(app))
/** Nächster Zeitraum. Zum Jahreswechsel kann sich der Rhythmus ändern. */
const step = (cfg: Config, p: string): string => { const n = nextPeriod(p); return periodOf(rangeOf(n).from, ruleOf(cfg, Number(n.slice(0, 4))).period) }

export function vatPage(app: App, want?: string | null): VatPage {
  const today = localToday(), { cfg, untaxed, sent, figures } = reports(app), c = app.setting<{ taxNumber?: string; zip?: string }>('company'), small = smallNow(app)
  const setup: VatSetup = { since: cfg?.since ?? firstPeriod(DEFAULT, today), land: cfg?.land ?? null, special: cfg?.special ?? {}, own: cfg?.own ?? [], ready: !!cfg, small }
  if (!cfg) return { setup, rule: ruleOf(cfg, Number(today.slice(0, 4))), periods: [], report: null, years: [] }
  const known: VatPeriod[] = []
  for (let p = cfg.since, n = 0; rangeOf(p).from <= today && n < 600; p = step(cfg, p), n++) {
    const rule = ruleOf(cfg, Number(p.slice(0, 4))), last = sent.filter((f) => f.period === p).at(-1), due = dueOf(p, rule.extended), over = rangeOf(p).to < today
    if (small && !last && !owes(app, p)) continue
    known.push({ period: p, due, state: last ? (same(figures(p).kz, (JSON.parse(last.data) as Snapshot).kz) ? 'filed' : 'changed') : !over ? 'running' : due < today ? 'late' : 'open' })
  }
  const pick = isPeriod(want) ? want : (known.find((p) => p.state === 'late' || p.state === 'open') ?? known.find((p) => p.state === 'changed') ?? known.at(-1))?.period
  const years = [...new Set([...known.map((p) => Number(p.period.slice(0, 4))), Number(today.slice(0, 4))])].sort((a, b) => b - a)
  if (!pick) return { setup, rule: ruleOf(cfg, Number(today.slice(0, 4))), periods: known, report: null, years }

  const y = Number(pick.slice(0, 4)), rule = ruleOf(cfg, y), f = figures(pick), { from, to } = rangeOf(pick), mine = sent.filter((x) => x.period === pick), last = mine.at(-1)
  const lines: VatLine[] = VAT_FIELDS.flatMap((d) => (f.kz[d.kz] === undefined && !(d.taxKz && f.kz[d.taxKz] !== undefined) && !f.items.has(d.kz) ? [] : [{ kz: d.kz, line: y >= XML_FROM && y <= XML_KNOWN ? d.line : null, label: d.label, unit: d.unit, sign: d.sign, value: f.kz[d.kz] ?? '0', taxKz: d.taxKz ?? null, tax: d.unit === 'net' && d.sign ? f.tax[d.kz] ?? '0.00' : null, items: f.items.get(d.kz) ?? [] }]))
  const inside = (d: string) => d >= from && d <= to, sumItems = (l: VatItem[]) => m2(l.reduce((s, x) => s.plus(x.amount), dec(0)))
  const files = new Set(app.db.all<{ entry_id: number }>('SELECT DISTINCT entry_id FROM entry_files WHERE voided = 0').map((r) => r.entry_id)), linked = new Set(app.db.all<{ id: number }>('SELECT id FROM entries WHERE incoming_id IS NOT NULL').map((r) => r.id))
  const noFile = (f.items.get('66') ?? []).filter((x) => x.entryId && !files.has(x.entryId) && !linked.has(x.entryId)), plain = untaxed.filter((x) => inside(x.date)), tax = findTaxNo(c?.taxNumber, c?.zip, cfg.land)
  const report: VatReport = {
    period: pick, from, to, due: dueOf(pick, rule.extended), year: y, lines, kz: f.kz, result: f.result, filed: mine.map((x) => ({ id: x.id, at: x.at, corrected: !!x.corrected, result: (JSON.parse(x.data) as Snapshot).result })), changes: last ? changesOf(app, JSON.parse(last.data) as Snapshot, f) : [],
    state: known.find((p) => p.period === pick)?.state ?? (last ? 'filed' : to >= today ? 'running' : dueOf(pick, rule.extended) < today ? 'late' : 'open'), taxNo: tax?.number ?? null, land: tax?.land ?? null, xml: y >= XML_FROM, fresh: y > XML_KNOWN,
    hints: {
      noTaxNo: !c?.taxNumber, badTaxNo: !!c?.taxNumber && !tax, waiting: waiting(app).length, bankOpen: rule.basis === 'ist' ? bankOpen(app, y) : 0, drafts: Number(app.db.get<{ n: number }>("SELECT count(*) n FROM documents WHERE status = 'draft' AND kind NOT IN ('quote','order','delivery','proforma') AND date BETWEEN ? AND ?", from, to)!.n),
      noFile: { count: noFile.length, tax: sumItems(noFile) }, margin: sumItems(f.items.get('margin') ?? []), untaxed: { count: plain.length, sum: m2(plain.reduce((s, x) => s.plus(x.kz.get('')!), dec(0))) }, recap: ['41', '42', '21'].some((k) => f.kz[k] !== undefined), mixed: f.kz['48'] !== undefined && f.kz['66'] !== undefined && !small,
      special: rule.extended && rule.period === 'month' && !cfg.special[y] && rangeOf(cfg.since).from <= `${y - 1}-01-01` ? specialFor(y, cfg, figures, sent) : null,
    },
  }
  return { setup, rule, periods: known, report, years }
}
/** Ein Elftel der Vorauszahlungen des Vorjahres ohne die abgezogene Sondervorauszahlung (§ 47 UStDV) */
function specialFor(y: number, cfg: Config, figures: (p: string) => { kz: Record<string, string>; result: string }, sent: Filed[]): string {
  const sum = periodsOf(y - 1, ruleOf(cfg, y - 1).period).reduce((s, p) => { const f = sent.filter((x) => x.period === p).at(-1), x = f ? (JSON.parse(f.data) as Snapshot) : figures(p); return s.plus(x.result).plus(x.kz['39'] ?? 0) }, dec(0))
  return m2(sum.lte(0) ? dec(0) : r2(sum.div(11)))
}
/** Belege, die nach dem Senden dazukamen, wegfielen oder sich geändert haben */
function changesOf(app: App, was: Snapshot, now: Sums & { kz: Record<string, string> }): VatChange[] {
  if (same(was.kz, now.kz)) return []
  const a = new Map(was.items.map(([k, r, v]) => [`${k}|${r}`, v])), b = new Map(now.refs.map(([k, r, v]) => [`${k}|${r}`, v])), out: VatChange[] = []
  for (const key of new Set([...a.keys(), ...b.keys()])) {
    const x = a.get(key), y = b.get(key); if (x === y) continue
    const [kz, ref] = key.split('|'), id = Number(ref.slice(1)), d = ref[0] === 'd' ? app.db.get<{ p: string; n: string }>('SELECT partner p, number n FROM documents WHERE id = ?', id) : ref[0] === 'e' ? app.db.get<{ p: string; n: string }>('SELECT supplier p, number n FROM entries WHERE id = ?', id) : undefined
    if (vatField(kz)) out.push({ kz, party: d?.p ?? '', number: d?.n ?? '', was: x ?? null, now: y ?? null, ...(ref[0] === 'd' ? { docId: id } : ref[0] === 'e' ? { entryId: id } : {}) })
  }
  return out
}

// ---- Festlegen und merken ----
const putConfig = (app: App, c: Config, detail: unknown): void => { app.setSetting('vat', c); app.db.audit('update', 'vat', null, detail) }
const setConfig = (app: App, c: Config, detail: unknown): void => app.db.tx(() => putConfig(app, c, detail))
const need = (app: App): Config => { const c = config(app); if (!c) throw new AppError('vat_setup'); return c }
export function saveVatRule(app: App, x: { year: number; rule: VatRule; since?: string; land?: Land | null }): void {
  const r: VatRule = { period: x.rule.period === 'month' ? 'month' : 'quarter', basis: x.rule.basis === 'ist' ? 'ist' : 'soll', extended: !!x.rule.extended }, old = config(app)
  if (!Number.isInteger(x.year) || x.year < 2020 || x.year > 2099) throw new AppError('required', 'date')
  // Beim ersten Mal gilt die Regel für alles, was schon da ist.
  const years = old ? { ...old.years, [x.year]: r } : { [x.year]: r }, day = isPeriod(x.since) ? rangeOf(x.since).from : old ? rangeOf(old.since).from : rangeOf(firstPeriod(r, localToday())).from
  const c: Config = { special: {}, own: [], ...old, years, since: periodOf(day, ruleOf({ years }, Number(day.slice(0, 4))).period), land: isLand(x.land) ? x.land : x.land === null ? undefined : old?.land }
  setConfig(app, c, { year: x.year, ...r, since: c.since, land: c.land })
}
/** Gehört in die Transaktion des Aufrufers. */
export function putVatSpecial(app: App, year: number, amount: string): void { const c = need(app), a = dec(amount); const special = { ...c.special }; if (a.gt(0)) special[year] = m2(a); else delete special[year]; putConfig(app, { ...c, special }, { special: { [year]: special[year] ?? null } }) }
export const saveVatSpecial = (app: App, year: number, amount: string): void => app.db.tx(() => putVatSpecial(app, year, amount))
/** Eigener Betrag, den kein Beleg hergibt, etwa die private Nutzung des Firmenwagens. `stop` beendet eine Wiederholung nach diesem Zeitraum. */
export function saveVatOwn(app: App, x: Omit<VatOwn, 'id'>): void {
  const c = need(app), a = dec(x.amount).round(2, 1), note = x.note.trim().slice(0, 120)
  if (!vatField(x.kz)?.own || !isPeriod(x.from)) throw new AppError('required', 'kz')
  if (a.eq(0)) throw new AppError('amount_zero')
  if (!note) throw new AppError('required', 'note')
  const o: VatOwn = { id: c.own.reduce((m, y) => Math.max(m, y.id), 0) + 1, kz: x.kz, amount: m2(a), note, from: x.from, each: !!x.each }
  setConfig(app, { ...c, own: [...c.own, o] }, { own: o })
}
export function dropVatOwn(app: App, id: number, period: string): void {
  const c = need(app), o = c.own.find((x) => x.id === id); if (!o || !isPeriod(period)) throw new AppError('not_found')
  // Was schon in früheren Zeiträumen steht, bleibt dort stehen.
  const own = o.each && rangeOf(o.from).from < rangeOf(period).from ? c.own.map((x) => (x.id === id ? { ...x, to: prevPeriod(period) } : x)) : c.own.filter((x) => x.id !== id)
  setConfig(app, { ...c, own }, { own: { ...o, removed: period } })
}
/** Die Zahlen eines abgelaufenen Zeitraums, so wie sie jetzt gesendet würden. `same`: Genau das ist schon abgegeben. */
export function vatSnapshot(app: App, period: string): { snap: Snapshot; corrected: boolean; same: boolean } {
  if (!isPeriod(period)) throw new AppError('not_found')
  need(app)
  if (rangeOf(period).to >= localToday()) throw new AppError('vat_running')
  const { figures, sent } = reports(app), f = figures(period), last = sent.filter((x) => x.period === period).at(-1)
  return { snap: { kz: f.kz, result: f.result, items: f.refs }, corrected: !!last, same: !!last && same((JSON.parse(last.data) as Snapshot).kz, f.kz) }
}
/** Hält fest, was abgegeben wurde. Gehört in die Transaktion des Aufrufers. */
export function vatRecord(app: App, period: string, snap: Snapshot, corrected: boolean, at = new Date().toISOString()): number {
  const id = app.db.run('INSERT INTO vat_returns (period, at, corrected, data) VALUES (?,?,?,?)', period, at, corrected ? 1 : 0, JSON.stringify(snap)); app.db.audit('file', 'vat', id, { period, corrected, result: snap.result, kz: snap.kz }); return id
}
export function fileVat(app: App, period: string): void {
  const { snap, corrected } = vatSnapshot(app, period)
  // Ist noch offen, ob eine Sendung ankam, muss das zuerst geklärt sein. Sonst stünde der Zeitraum zweimal da.
  if (app.db.get("SELECT 1 FROM elster_ops WHERE kind = 'return' AND period = ? AND test = 0 AND state IN ('open','unknown')", period)) throw new AppError('elster_open')
  app.db.tx(() => vatRecord(app, period, snap, corrected))
}
/** Regel des Jahres und Sondervorauszahlung in vollen Euro: der eingetragene Betrag, sonst ein Elftel des Vorjahres. `null`: Das Vorjahr steht nicht ganz im Programm. */
export function vatSpecial(app: App, year: number): { rule: VatRule; amount: string | null; own: boolean; /** Das Jahr läuft von Januar an in diesem Programm */ whole: boolean } {
  const { cfg, figures, sent } = reports(app); if (!cfg) throw new AppError('vat_setup')
  const own = cfg.special[year], amount = own ?? (rangeOf(cfg.since).from <= `${year - 1}-01-01` && year <= Number(localToday().slice(0, 4)) ? specialFor(year, cfg, figures, sent) : null)
  return { rule: ruleOf(cfg, year), amount: amount === null ? null : whole(dec(amount)).toFixed(0), own: own !== undefined, whole: rangeOf(cfg.since).from <= `${year}-01-01` }
}
/** Steuernummer für ELSTER */
export function vatTaxNo(app: App): string { const c = app.company(), n = findTaxNo(c.taxNumber, c.zip, config(app)?.land)?.number; if (!n) throw new AppError('vat_taxno'); return n }
/** Nimmt den letzten Haken zurück, etwa nach einem versehentlichen Klick. */
export function unfileVat(app: App, id: number): void {
  if (!app.db.get('SELECT 1 FROM vat_returns r WHERE id = ? AND voided = 0 AND NOT EXISTS (SELECT 1 FROM vat_returns n WHERE n.period = r.period AND n.voided = 0 AND n.id > r.id)', id)) throw new AppError('not_found')
  if (app.db.get('SELECT 1 FROM elster_ops WHERE return_id = ?', id)) throw new AppError('elster_filed')
  app.db.tx(() => { app.db.run('UPDATE vat_returns SET voided = 1 WHERE id = ?', id); app.db.audit('unfile', 'vat', id) })
}
export async function vatExport(app: App, period: string, as: 'xml' | 'pdf' | 'csv'): Promise<{ name: string; bytes: Uint8Array }> {
  const p = vatPage(app, period), r = p.report, c = app.company(); if (!r || !p.setup.ready) throw new AppError('vat_setup')
  const name = safeName(`UStVA_${period}_${c.name}.${as}`), de = (s: string) => s.replace('.', ',')
  if (as === 'pdf') return { name, bytes: await vatPdf(r, p.rule, c, app.opt.fontsDir) }
  if (as === 'csv') return { name, bytes: new TextEncoder().encode(csv([['Kennzahl', 'Bezeichnung', 'Datum', 'Partner', 'Belegnummer', 'Betrag'], ...r.lines.flatMap((l) => l.items.map((x) => [l.kz, l.label.de, x.date, x.party, x.number, de(x.amount)]))])) }
  if (!r.xml) throw new AppError('vat_year')
  if (!r.taxNo) throw new AppError('vat_taxno')
  return { name, bytes: vatXml({ period, taxNo: r.taxNo, name: c.name, made: localToday(), kz: r.kz, corrected: r.filed.length > 0 }) }
}
