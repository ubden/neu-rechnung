import type { Company, DocData, Party } from '../core/types.ts'
import { dec, plain } from '../core/calc.ts'
import { AppError } from '../core/errors.ts'
import { billQty, measure, type MeasureData } from '../core/measure.ts'
import { unitLabel } from '../core/units.ts'
import { fmtNum } from '../core/format.ts'
import { hours, type TimeEntry } from '../core/worktime.ts'
import { measurePdf, timeSheetPdf, type SheetHead } from '../pdf/worksheets.ts'
import type { App } from './app.ts'
import type { Contact } from './types.ts'

/** Verbindung zwischen Rechnungszeilen und ihren Nachweisen: Zeiteinträge und Aufmaße. */
export interface Work { doc_id: number; line_id: string; time_id: number | null; minutes: number | null; step: number | null; measure_id: number | null; pos_id: string | null }
/** Stornierte und durch eine Korrektur ersetzte Belege zählen nicht mehr. */
export const VALID = "NOT EXISTS (SELECT 1 FROM doc_links x WHERE x.ref_id = d.id AND x.kind IN ('cancellation','correction'))"
export const workOf = (app: App, docId: number): Work[] => app.db.all<Work>('SELECT * FROM doc_work WHERE doc_id = ? ORDER BY id', docId)
export const putWork = (app: App, w: Partial<Work> & { doc_id: number; line_id: string }): void => { app.db.run('INSERT INTO doc_work (doc_id, line_id, time_id, minutes, step, measure_id, pos_id) VALUES (?,?,?,?,?,?,?)', w.doc_id, w.line_id, w.time_id ?? null, w.minutes ?? null, w.step ?? null, w.measure_id ?? null, w.pos_id ?? null) }
/** Gelöschte Zeilen geben ihre Zeiten wieder frei. */
export const releaseLines = (app: App, docId: number, d: DocData): void => { app.db.run('DELETE FROM doc_work WHERE doc_id = ? AND line_id NOT IN (SELECT value FROM json_each(?))', docId, JSON.stringify(d.lines.map((l) => l.id))) }
/** Eine Rechnungskorrektur übernimmt die Nachweise der ersetzten Rechnung. Ihre Zeilen entsprechen sich der Reihe nach. */
export function copyWork(app: App, from: number, old: DocData, to: number, next: DocData): void {
  for (const w of workOf(app, from)) { const l = next.lines[old.lines.findIndex((x) => x.id === w.line_id)]; if (l) putWork(app, { ...w, doc_id: to, line_id: l.id }) }
}
export const contactOf = (app: App, id: number | null | undefined): Contact | undefined => { const r = id ? app.db.get<{ data: string }>('SELECT data FROM contacts WHERE id = ?', id) : undefined; return r && { ...(JSON.parse(r.data) as Contact), id: id! } }
/** Wer den Namen eines Kontakts ausschreibt, meint diesen Kontakt. Bei Namensgleichheit bleibt die Wahl offen. */
export function contactNamed(app: App, name: string | null | undefined): Contact | undefined { const n = name?.trim().toLocaleLowerCase('de'), l = n ? app.listContacts().filter((c) => c.name.trim().toLocaleLowerCase('de') === n) : []; return l.length === 1 ? l[0] : undefined }
/** Kundendaten für einen neuen Beleg */
export function partnerFields(app: App, contactId: number | null | undefined, name: string): Pick<DocData, 'partner' | 'contactId'> & { eformat?: DocData['eformat'] } {
  const c = contactOf(app, contactId) ?? contactNamed(app, name)
  if (!c) return { partner: { name, country: 'DE' }, contactId: undefined }
  const { id, eformat, note: _n, cc: _c, ...partner } = c
  return { partner, contactId: id, eformat: eformat ?? (c.leitwegId ? 'xrechnung-cii' : undefined) }
}
interface TimeDb { id: number; contact_id: number | null; customer: string; project: string; activity: string; product_id: number | null; note: string; person: string; date: string; start_at: string | null; end_at: string | null; pause: number; minutes: number; rate: string; tax_case: TimeEntry['taxCase']; billable: number }
export const toEntry = (r: TimeDb): TimeEntry => ({ id: r.id, contactId: r.contact_id, customer: r.customer, project: r.project, activity: r.activity, productId: r.product_id, note: r.note, person: r.person, date: r.date, start: r.start_at, end: r.end_at, pause: r.pause, minutes: r.minutes, rate: r.rate, taxCase: r.tax_case, billable: !!r.billable })
export const timeRows = (app: App, where = '1 = 1', ...p: unknown[]): TimeEntry[] => app.db.all<TimeDb>(`SELECT * FROM times WHERE ${where} ORDER BY date, start_at IS NULL, start_at, id`, ...p).map(toEntry)
export const measureData = (app: App, id: number): MeasureData => { const r = app.db.get<{ data: string }>('SELECT data FROM measures WHERE id = ?', id); if (!r) throw new AppError('not_found'); return JSON.parse(r.data) as MeasureData }

/** Was die verknüpften Zeilen eines Entwurfs nach ihren Nachweisen enthalten müssten */
export function workState(app: App, d: DocData): { sheets: ('time' | 'measure')[]; differs: { line: number; qty: string }[] } {
  const rows = app.db.all<Work>("SELECT w.* FROM doc_work w JOIN documents d ON d.id = w.doc_id WHERE d.status = 'draft' AND w.line_id IN (SELECT value FROM json_each(?))", JSON.stringify(d.lines.map((l) => l.id)))
  if (!rows.length) return { sheets: [], differs: [] }
  const data = new Map<number, MeasureData>(), differs: { line: number; qty: string }[] = []
  d.lines.forEach((l, line) => {
    const mine = rows.filter((w) => w.line_id === l.id)
    if (!mine.length) return
    let want: string
    if (mine[0].measure_id === null) want = hours(mine.reduce((s, w) => s + w.minutes!, 0))
    else {
      const id = mine[0].measure_id, m = data.get(id) ?? measureData(app, id), p = m.positions.find((x) => x.id === mine[0].pos_id)
      data.set(id, m); want = p ? billQty(p, measure(p, m.rooms)).qty : '0'
    }
    if (!dec(want).eq(dec(l.qty))) differs.push({ line, qty: `${fmtNum(plain(want), 0, 4)} ${unitLabel(l.unit)}` })
  })
  return { sheets: [...new Set(rows.map((w) => (w.time_id === null ? 'measure' as const : 'time' as const)))], differs }
}
const SKIP = new Set(['cancellation', 'credit_note', 'quote', 'order', 'delivery', 'proforma'])
/** Nachweise zu einer Rechnung als fertige Blätter. `number` fehlt in der Vorschau. */
export async function worksheets(app: App, id: number, d: DocData, c: Company, number?: string): Promise<{ title: string; bytes: Uint8Array }[]> {
  const work = d.sheet === false || SKIP.has(d.kind) ? [] : workOf(app, id).filter((w) => d.lines.some((l) => l.id === w.line_id))
  if (!work.length) return []
  const head: SheetHead = { company: c, partner: d.partner as Party, number: number ?? 'ENTWURF', numberDate: d.date, fontsDir: app.opt.fontsDir }, out: { title: string; bytes: Uint8Array }[] = []
  const times = work.filter((w) => w.time_id !== null)
  if (times.length) {
    const by = new Map(times.map((w) => [w.time_id!, w])), rows = timeRows(app, 'id IN (SELECT CAST(value AS INTEGER) FROM json_each(?))', JSON.stringify([...by.keys()])).map((e) => ({ ...e, billed: by.get(e.id)!.minutes! }))
    const sums = new Map<string, { name: string; minutes: number; qty: string }>()
    for (const l of d.lines) { const m = times.filter((w) => w.line_id === l.id).reduce((s, w) => s + w.minutes!, 0); if (m) { const x = sums.get(l.name) ?? { name: l.name, minutes: 0, qty: '0' }; sums.set(l.name, { ...x, minutes: x.minutes + m, qty: plain(dec(x.qty).plus(dec(l.qty))) }) } }
    out.push({ title: 'Stundennachweis', bytes: await timeSheetPdf({ ...head, rows, sums: [...sums.values()] }) })
  }
  for (const mid of new Set(work.flatMap((w) => (w.measure_id === null ? [] : [w.measure_id])))) out.push({ title: 'Aufmaß', bytes: await measurePdf({ ...head, data: measureData(app, mid), only: new Set(work.filter((w) => w.measure_id === mid).map((w) => w.pos_id!)) }) })
  return out
}
