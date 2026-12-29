/**
 * Kasse früherer Versionen (bis 0.8). Neue Vorgänge gibt es nicht mehr: Das Programm nimmt kein Bargeld am Tresen an und spricht mit keiner TSE.
 * Kassenbelege und Tagesabschlüsse von damals bleiben unverändert gespeichert, lesbar und auswertbar, solange die Aufbewahrungsfrist läuft.
 */
import type { Company } from '../core/types.ts'
import { dec, m2 } from '../core/calc.ts'
import { AppError } from '../core/errors.ts'
import { closingSums, localIso, type Bon, type BonTse, type TillSums, type TseInfo } from '../core/till.ts'
import type { App } from './app.ts'
import { moved } from './move.ts'
import type { TillClosing } from './types.ts'

interface TseRow { id: number; register: string; info: TseInfo; since: string; retired: string | null }
interface Raw { id: number; doc_id: number | null; entry_id: number | null; ref_id: number | null; data: string; tse: string }
export interface Receipt { nr: number; docId: number | null; entryId: number | null; ref: number | null; bon: Bon; tse: BonTse }

const read = (r: Raw): Receipt => ({ nr: r.id, docId: r.doc_id, entryId: r.entry_id, ref: r.ref_id, bon: JSON.parse(r.data) as Bon, tse: JSON.parse(r.tse) as BonTse })
/** Belege von `first` bis `last`. Eine später eingetroffene Signatur ersetzt den Vermerk über den Ausfall nicht, sie kommt dazu. */
export function receipts(app: App, first: number, last = Number.MAX_SAFE_INTEGER): Receipt[] {
  const late = new Map(app.db.all<{ receipt_id: number; tse: string }>('SELECT receipt_id, tse FROM till_late WHERE receipt_id BETWEEN ? AND ?', first, last).map((l) => [l.receipt_id, JSON.parse(l.tse) as BonTse]))
  return app.db.all<Raw>('SELECT * FROM till_receipts WHERE id BETWEEN ? AND ? ORDER BY id', first, last).map((r) => { const x = read(r), l = late.get(x.nr); return l ? { ...x, tse: { ...l, error: x.tse.error } } : x })
}
const localDay = (iso: string): string => localIso(new Date(iso)).slice(0, 10)
/** Tag des letzten Kassenbelegs */
export const tillEnd = (app: App): string | null => { const r = app.db.get<{ at: string }>('SELECT ended_at at FROM till_receipts ORDER BY id DESC LIMIT 1'); return r ? localDay(r.at) : null }
export const tseRows = (app: App): TseRow[] => app.db.all<{ id: number; register: string; info: string; created_at: string; retired_at: string | null }>('SELECT * FROM till_tse ORDER BY id').map((r) => ({ id: r.id, register: r.register, info: JSON.parse(r.info) as TseInfo, since: r.created_at, retired: r.retired_at }))
export const outages = (app: App, from: string, to: string): { from: string; to: string | null; reason: string }[] => app.db.all<{ from_at: string; to_at: string | null; reason: string }>('SELECT from_at, to_at, reason FROM till_outages ORDER BY id').filter((o) => localDay(o.from_at) <= to && (!o.to_at || localDay(o.to_at) >= from)).map((o) => ({ from: o.from_at, to: o.to_at, reason: o.reason }))

// ---- Tagesabschluss ----
/** Stammdaten, die zum Abschluss gehören. Sie wurden mit ihm gespeichert, spätere Änderungen wirken nicht zurück. */
export interface ClosingData { register: string; sw: string; company: Pick<Company, 'name' | 'street' | 'zip' | 'city' | 'country' | 'taxNumber' | 'vatId'>; tses: { id: number; info: TseInfo }[]; sums: TillSums; difference: string; counted: string | null }
export interface Closing extends TillClosing { created: string; data: ClosingData }
/**
 * Schließt Belege ab, die beim Umstieg auf diese Version noch ohne Tagesabschluss waren. Ohne ihn fehlten sie in jeder Ausgabe.
 * Läuft beim Öffnen der Daten. Ein beschädigter Altbestand darf den Start nicht verhindern, ihn meldet die Prüfung des Protokolls.
 */
export function tillFinish(app: App): void {
  try {
    if (moved(app)) return
    const c = app.setting<Company>('company'), before = app.db.get<{ id: number; last_id: number }>('SELECT id, last_id FROM till_closings ORDER BY id DESC LIMIT 1')
    const list = c ? receipts(app, (before?.last_id ?? 0) + 1) : []
    if (!c || !list.length) return
    const rows = tseRows(app), used = new Set(list.map((r) => r.tse.tseId)), nr = (before?.id ?? 0) + 1, last = list.at(-1)!, sums = closingSums(list.map((r) => ({ bon: r.bon, signed: !r.tse.error })))
    const data: ClosingData = {
      register: rows.find((t) => t.id === list[0].tse.tseId)!.register, sw: last.bon.sw, company: { name: c.name, street: c.street, zip: c.zip, city: c.city, country: c.country, taxNumber: c.taxNumber, vatId: c.vatId },
      tses: rows.filter((t) => used.has(t.id)).map((t) => ({ id: t.id, info: t.info })), sums, difference: m2(sums.cases.filter((x) => x.gv === 'DifferenzSollIst').reduce((s, x) => s.plus(x.gross), dec(0))), counted: null,
    }
    app.db.tx(() => {
      app.db.run('INSERT INTO till_closings (id, first_id, last_id, created_at, day, cash, auto, data) VALUES (?,?,?,?,?,?,1,?)', nr, list[0].nr, last.nr, localIso(new Date()), localDay(list[0].bon.end), sums.cash, JSON.stringify(data))
      app.db.audit('till_close', 'till_closing', nr, { first: list[0].nr, last: last.nr, hash: app.db.tillHash('closing', nr) })
    })
  } catch { /* siehe oben */ }
}
export function closing(app: App, nr: number): Closing {
  const r = app.db.get<{ id: number; first_id: number; last_id: number; created_at: string; day: string; cash: string; auto: number; data: string }>('SELECT * FROM till_closings WHERE id = ?', nr)
  if (!r) throw new AppError('not_found')
  const data = JSON.parse(r.data) as ClosingData
  return { nr: r.id, day: r.day, at: r.created_at, created: r.created_at, first: r.first_id, last: r.last_id, cash: r.cash, turnover: data.sums.turnover, auto: !!r.auto, difference: data.difference, data }
}
/** Neueste zuerst */
export const closings = (app: App, from = '0000', to = '9999'): Closing[] => app.db.all<{ id: number }>('SELECT id FROM till_closings WHERE day BETWEEN ? AND ? ORDER BY id DESC', from, to).map((r) => closing(app, r.id))
