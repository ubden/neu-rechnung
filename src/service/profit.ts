import type Big from 'big.js'
import type { DocData, DocKind, Lang3, TaxCase } from '../core/types.ts'
import { computeTotals, dec, localToday, m2, r2 } from '../core/calc.ts'
import { CATEGORIES, category, effectiveYear, entryTitle, formYear, rowIn, type CategoryId } from '../core/categories.ts'
import { DOC_TYPES } from '../core/doctypes.ts'
import { ossOf } from '../core/tax.ts'
import { corporate } from '../core/legal-rules.ts'
import { profitPdf } from '../pdf/profit.ts'
import type { App } from './app.ts'
import { bankOpen } from './bank.ts'
import { livePays, waiting, type Pay } from './entries.ts'
import { csv } from './exports.ts'
import type { EntryTax, Profit, ProfitItem, ProfitRow } from './types.ts'
import { safeName } from './zip.ts'

const l = (de: string, tr: string, en: string): Lang3 => ({ de, tr, en })
/** Einnahmezeilen und Steuerzeilen der Anlage EÜR, Zählung 2025 */
const ROWS: Record<number, Lang3> = {
  12: l('Einnahmen als Kleinunternehmer', 'Küçük işletme (§ 19) gelirleri', 'Income as a small business (§ 19)'),
  15: l('Umsatzsteuerpflichtige Einnahmen (netto)', 'KDV’li gelirler (net)', 'Income subject to VAT (net)'),
  16: l('Steuerfreie Einnahmen, 0 %, § 13b, Ausland', 'KDV’siz gelirler, %0, § 13b, yurt dışı', 'Exempt income, 0 %, § 13b, abroad'),
  17: l('Vereinnahmte Umsatzsteuer', 'Tahsil edilen KDV', 'VAT collected'),
  57: l('Gezahlte Vorsteuer', 'Ödenen indirilebilir KDV', 'Input VAT paid'),
}
interface Doc { id: number; kind: DocKind; number: string; date: string; partner: string; data: DocData }
interface Part { row: number; gross: Big; tax: Big; margin: boolean }
/** Fernverkäufe (OSS) sind im Bestimmungsland steuerbar und nicht hier, ihre Steuer ist trotzdem vereinnahmt. */
const rowOf = (t: TaxCase, rate: string): number => (t === 'KU' ? 12 : ossOf(t) ? 16 : rate !== '0' || t.startsWith('MARGIN') || t === 'TRAVEL' ? 15 : 16)
function partsOf(d: Doc, sign: 1 | -1 = 1): Map<string, Part> {
  const out = new Map<string, Part>()
  for (const g of computeTotals(d.data).groups) { const row = d.kind === 'self_billing' ? 29 : rowOf(g.taxCase, g.rate); out.set(`${row}|${g.rate}`, { row, gross: dec(g.basis).plus(g.tax).times(sign), tax: dec(g.tax).times(sign), margin: g.taxCase.startsWith('MARGIN') || g.taxCase === 'TRAVEL' }) }
  return out
}
/** Verteilt die aufgelaufene Zahlung auf Steuersätze. Ist alles bezahlt, stimmt jeder Anteil auf den Cent. */
function split(parts: Part[], paid: Big): { row: number; net: Big; tax: Big; margin: boolean }[] {
  const total = parts.reduce((s, p) => s.plus(p.gross), dec(0))
  let left = paid
  return parts.map((p, i) => {
    const gross = i === parts.length - 1 ? left : total.eq(0) ? dec(0) : r2(paid.times(p.gross).div(total)); left = left.minus(gross)
    const tax = p.gross.eq(0) ? dec(0) : r2(gross.times(p.tax).div(p.gross))
    return { row: p.row, net: gross.minus(tax), tax, margin: p.margin }
  })
}

/** Einnahmen und Ausgaben eines Jahres nach Zu- und Abfluss (§ 11 EStG), geordnet wie die Anlage EÜR. */
export function profit(app: App, year: number): Profit {
  const rows = new Map<number, ProfitItem[]>(), off = new Map<string, ProfitItem[]>(), months = Array.from({ length: 12 }, () => ({ in: dec(0), out: dec(0) }))
  // Der Monatsverlauf zeigt Zahlungen. Abschreibungen sind keine und bleiben dort draußen.
  const add = (row: number, x: ProfitItem, amount: Big, flow = true) => { if (amount.eq(0)) return; const it = { ...x, amount: m2(amount) }, list = rows.get(row); if (list) list.push(it); else rows.set(row, [it]); if (!flow) return; const m = x.date.startsWith(String(year)) ? Number(x.date.slice(5, 7)) - 1 : x.date < `${year}` ? 0 : 11; if (row < 27) months[m].in = months[m].in.plus(amount); else months[m].out = months[m].out.plus(amount) }
  const aside = (key: string, x: ProfitItem, amount: Big) => { if (amount.eq(0)) return; const it = { ...x, amount: m2(amount) }, list = off.get(key); if (list) list.push(it); else off.set(key, [it]) }
  let margin = false

  // ---- Eigene Rechnungen und Gutschriften ----
  const docs = new Map(app.db.all<Omit<Doc, 'data'> & { data: string }>("SELECT id, kind, number, date, partner, data FROM documents WHERE status = 'final'").filter((d) => DOC_TYPES[d.kind].isInvoice).map((d) => [d.id, { ...d, data: JSON.parse(d.data) as DocData }]))
  const links = app.db.all<{ doc_id: number; ref_id: number; kind: DocKind }>("SELECT doc_id, ref_id, kind FROM doc_links WHERE kind IN ('correction','credit_note')"), origin = new Map(links.filter((x) => x.kind === 'correction').map((x) => [x.doc_id, x.ref_id]))
  const root = (id: number): number => { let r = id; for (let n = 0; n < 100 && origin.has(r); n++) r = origin.get(r)!; return r }
  // Zahlungen einer Rechnung und ihrer Korrekturen gehören zusammen.
  const groups = new Map<number, Pay[]>(), family = new Map<number, Doc[]>()
  for (const d of docs.values()) { const k = root(d.id), l = family.get(k); if (l) l.push(d); else family.set(k, [d]) }
  const refunds = new Map<number, number[]>(); links.forEach((x, i) => { if (x.kind === 'credit_note') { const l = refunds.get(x.ref_id); if (l) l.push(i); else refunds.set(x.ref_id, [i]) } })
  for (const p of livePays(app, "doc_id IS NOT NULL AND type = 'payment'")) { const k = root(p.doc_id!), g = groups.get(k); if (g) g.push(p); else groups.set(k, [p]) }
  for (const [k, pays] of groups) {
    const chain = (family.get(k) ?? []).sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id), credits = chain.flatMap((c) => refunds.get(c.id) ?? []).sort((a, b) => a - b).flatMap((i) => docs.get(links[i].doc_id) ?? [])
    if (!chain.length) continue
    // Es gilt der Stand am Tag der Zahlung. So ändert eine spätere Korrektur kein abgeschlossenes Jahr.
    const structure = (day: string): Part[] => {
      const base = partsOf(chain.filter((d) => d.date <= day).at(-1) ?? chain[0]), all = new Map(base)
      for (const c of credits.filter((x) => x.date <= day)) for (const [key, p] of partsOf(c, -1)) { const old = all.get(key); all.set(key, old ? { ...old, gross: old.gross.plus(p.gross), tax: old.tax.plus(p.tax) } : p) }
      const list = [...all.values()]
      return list.reduce((s, p) => s.plus(p.gross), dec(0)).eq(0) ? [...base.values()] : list
    }
    let sum = dec(0), before = new Map<number, { net: Big; tax: Big }>()
    for (const p of pays) {
      sum = sum.plus(p.amount)
      const now = new Map<number, { net: Big; tax: Big }>(), d = docs.get(p.doc_id!)!, buy = d.kind === 'self_billing', x: ProfitItem = { date: p.date, party: d.partner, number: d.number, amount: '', docId: d.id }
      for (const s of split(structure(p.date), sum)) { const o = now.get(s.row); now.set(s.row, { net: (o?.net ?? dec(0)).plus(s.net), tax: (o?.tax ?? dec(0)).plus(s.tax) }); if (s.margin && effectiveYear(p.date, null) === year) margin = true }
      for (const row of new Set([...now.keys(), ...before.keys()])) if (effectiveYear(p.date, null) === year) { const a = now.get(row), b = before.get(row); add(row, x, (a?.net ?? dec(0)).minus(b?.net ?? 0)); add(buy ? 57 : 17, x, (a?.tax ?? dec(0)).minus(b?.tax ?? 0)) }
      before = now
    }
  }

  // ---- Ausgaben und andere Einnahmen ----
  const small = !!app.setting<{ smallBusiness?: boolean }>('company')?.smallBusiness, files = new Set(app.db.all<{ entry_id: number }>('SELECT DISTINCT entry_id FROM entry_files WHERE voided = 0').map((r) => r.entry_id)), noFile: ProfitItem[] = []
  const entryPays = new Map<number, Pay[]>()
  for (const p of livePays(app, "entry_id IS NOT NULL AND type = 'payment'")) { const g = entryPays.get(p.entry_id!); if (g) g.push(p); else entryPays.set(p.entry_id!, [p]) }
  let unpaid = 0, home = dec(0)
  for (const e of app.db.all<{ id: number; incoming_id: number | null; supplier: string; number: string; date: string; category: CategoryId; gross: string; taxes: string; years: number | null; tax_year: number | null; note: string }>('SELECT id, incoming_id, supplier, number, date, category, gross, taxes, years, tax_year, note FROM live_entries')) {
    const c = category(e.category), gross = dec(e.gross), tax = (JSON.parse(e.taxes) as EntryTax[]).reduce((s, t) => s.plus(t.tax), dec(0)), pays = entryPays.get(e.id) ?? [], base: ProfitItem = { date: e.date, party: entryTitle(e), number: e.number, amount: '', entryId: e.id }
    if (!pays.length && e.date.startsWith(String(year)) && c.group !== 'neutral') unpaid++
    if (c.group === 'neutral') continue
    let sum = dec(0), was = { net: dec(0), tax: dec(0) }, counted = false
    for (const p of pays) {
      sum = sum.plus(p.amount)
      const t = r2(sum.times(tax).div(gross)), now = { net: sum.minus(t), tax: t }, net = now.net.minus(was.net), vat = now.tax.minus(was.tax)
      was = now
      if (effectiveYear(p.date, e.tax_year) !== year) continue
      counted = true
      const x = { ...base, date: p.date }
      if (c.dir === 'in') { add(e.category === 'income' ? (small ? 12 : tax.eq(0) ? 16 : 15) : c.row!, x, net); add(17, x, vat); continue }
      add(57, x, vat)
      if (e.category === 'asset') continue
      if (c.share === undefined) { add(c.row!, x, net); if (e.category === 'homeoffice') home = home.plus(net); continue }
      const part = r2(net.times(c.share).div(100))
      if (c.row) add(c.row, x, part)
      aside(e.category, x, net.minus(part))
    }
    if (e.category === 'asset') {
      // Lineare Abschreibung ab dem Monat der Anschaffung, unabhängig von der Bezahlung.
      // Bei einem Jahr Nutzungsdauer (Computer, Software) zählt alles im Jahr der Anschaffung (BMF-Schreiben vom 22.02.2022).
      const net = gross.minus(tax), n = (e.years ?? 1) * 12, from = Number(e.date.slice(0, 4)) * 12 + Number(e.date.slice(5, 7)) - 1, at = (end: number) => (e.years === 1 ? (end > from ? net : dec(0)) : r2(net.times(Math.max(0, Math.min(n, end - from))).div(n))), a = at((year + 1) * 12).minus(at(year * 12))
      if (!a.eq(0)) { add(33, { ...base, date: e.date.startsWith(String(year)) ? e.date : `${year}-01-01` }, a, false); counted ||= e.date.startsWith(String(year)) }
    }
    if (counted && !c.free && e.incoming_id === null && !files.has(e.id)) noFile.push({ ...base, amount: e.gross })
  }

  const list = (from: number, to: number): ProfitRow[] => [...rows].filter(([r]) => r >= from && r <= to).sort(([a], [b]) => a - b).map(([r, items]) => ({ row: rowIn(year, r), label: ROWS[r] ?? Object.values(CATEGORIES).find((c) => 'row' in c && c.row === r)!.label, amount: m2(items.reduce((s, x) => s.plus(x.amount), dec(0))), items: items.sort((a, b) => a.date.localeCompare(b.date)) }))
  const income = list(0, 26), expense = list(27, 99), total = (x: ProfitRow[]) => x.reduce((s, r) => s.plus(r.amount), dec(0)), first = app.db.get<{ y: string | null }>('SELECT min(substr(date, 1, 4)) y FROM live_payments')?.y, now = Number(localToday().slice(0, 4)), co = app.setting<{ name: string; legalForm?: string }>('company')
  const aways = [...off].map(([k, items]) => ({ row: null, label: category(k as CategoryId).label, amount: m2(items.reduce((s, x) => s.plus(x.amount), dec(0))), items }))
  return {
    year, form: formYear(year), exactForm: formYear(year) === year, income, expense, incomeTotal: m2(total(income)), expenseTotal: m2(total(expense)), profit: m2(total(income).minus(total(expense))), notDeductible: aways,
    months: months.map((m) => ({ in: m2(m.in), out: m2(m.out) })), years: Array.from({ length: now - Math.min(Number(first ?? now), now) + 1 }, (_, i) => now - i),
    hints: { noFile, unpaid, margin, waiting: waiting(app).length, bankOpen: bankOpen(app, year), corporate: corporate(co), homeoffice: home.gt(1260) },
  }
}

/** Übergabe an die Steuerberatung: Übersicht als PDF und jede einzelne Zahlung als Tabelle. */
export async function profitExport(app: App, year: number, as: 'pdf' | 'csv'): Promise<{ name: string; bytes: Uint8Array }> {
  const p = profit(app, year), c = app.company(), name = safeName(`EÜR_${year}_${c.name}.${as}`)
  if (as === 'pdf') return { name, bytes: await profitPdf(p, c, app.opt.fontsDir) }
  const lines = [...p.income, ...p.expense, ...p.notDeductible].flatMap((r) => r.items.map((x) => [r.row, r.row === null ? `Nicht abziehbar: ${r.label.de}` : r.label.de, x.date, x.party, x.number, x.amount.replace('.', ',')]))
  return { name, bytes: new TextEncoder().encode(csv([[`Zeile Anlage EÜR ${p.form}`, 'Bezeichnung', 'Datum', 'Partner', 'Belegnummer', 'Betrag'], ...lines])) }
}
