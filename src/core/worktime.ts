import type { DocLine, TaxCase } from './types.ts'
import { dec, plain } from './calc.ts'

/** Zeiterfassung: Eingaben verstehen, runden und zusammenfassen. Zeiten sind immer ganze Minuten. */
export interface TimeSpan { minutes: number; start?: string; end?: string; pause?: number }
export interface TimeEntry {
  id: number; contactId: number | null; customer: string; project: string; activity: string; productId: number | null; note: string; person: string
  date: string; start: string | null; end: string | null; pause: number; minutes: number; rate: string; taxCase: TaxCase; billable: boolean
}
export const TIME_GROUPS = ['activity', 'day', 'entry'] as const
export type TimeGroup = (typeof TIME_GROUPS)[number]
/** Angefangene Einheiten, auf die je Eintrag aufgerundet wird. 0 heißt minutengenau. */
export const TIME_STEPS = [0, 5, 6, 10, 15, 30, 60] as const
export const DAY = 1440

const two = (n: number) => String(n).padStart(2, '0')
/** Uhrzeit aus Minuten seit Mitternacht */
export const clock = (m: number): string => `${two(Math.floor(m / 60) % 24)}:${two(m % 60)}`
/** Dauer als Stunden:Minuten */
export const hm = (m: number): string => `${m < 0 ? '-' : ''}${Math.floor(Math.abs(m) / 60)}:${two(Math.abs(m) % 60)}`
/** Dezimalstunden mit zwei Stellen, wie sie in der Rechnung stehen */
export const hours = (m: number): string => plain(dec(m).div(60).round(2))
export const roundUp = (m: number, step: number): number => (step > 1 ? Math.ceil(m / step) * step : m)

/** Uhrzeit in vielen Schreibweisen: 8, 8:30, 8.30, 8h30, 0830 */
const at = (s: string): number | null => {
  const x = /^(\d{1,2})(?:[:.h]?(\d{2}))?h?$/.exec(s.trim()), h = Number(x?.[1]), m = Number(x?.[2] ?? 0)
  return !x || h > 24 || m > 59 || (h === 24 && m) ? null : h * 60 + m
}
const MIN = '(?:minuten|minutes|minute|dakika|min|mins|dk|m|\')', HOUR = '(?:stunden|stunde|hours|hour|saat|std|hrs|hr|sa|h)'
const ok = (t: TimeSpan): TimeSpan | null => (t.minutes > 0 && t.minutes <= DAY ? t : null)

/** Versteht Dauer ("2,5", "2:30", "2h30", "90 min") und Uhrzeiten ("8-12", "8:00-16:30 Pause 30", "8-12, 13-17"). Ganze Zahlen über 24 sind Minuten. */
export function parseTime(raw: string): TimeSpan | null {
  let s = raw.toLocaleLowerCase('de').replace(/[–—−]/g, '-').replace(/\s*(?:\bbis\b|\bto\b)\s*/g, '-').replace(/\buhr\b/g, '').replace(/(std|sa|min|dk)\./g, '$1').trim()
  if (!s) return null
  let cut = 0
  const p = new RegExp(`(?:[,;]?\\s*(?:pause|mola|break|/)\\s*(\\d+)\\s*${MIN}?|[,;]?\\s+(\\d+)\\s*${MIN}?\\s*(?:pause|mola|break))$`).exec(s)
  if (p) { cut = Number(p[1] ?? p[2]); s = s.slice(0, p.index).trim() }
  if (s.includes('-')) {
    let first = -1, last = -1, sum = 0
    for (const part of s.split(/\s*[,;+&]\s*|\s+(?:und|ve|and)\s+/)) {
      const x = part.split('-'), a = x.length === 2 ? at(x[0]) : null, b = x.length === 2 ? at(x[1]) : null
      if (a === null || b === null) return null
      let from = a, to = b
      if (from < last && last > 0) { from += DAY; to += DAY }
      if (from < last) return null
      if (to <= from) to += DAY
      if (first < 0) first = from
      last = to; sum += to - from
    }
    return last - first > DAY ? null : ok({ minutes: sum - cut, start: clock(first), end: clock(last), pause: last - first - sum + cut })
  }
  const num = (v: string) => Number(dec(v))
  const both = new RegExp(`^(\\d+)\\s*(?::|${HOUR})\\s*(\\d{1,2})\\s*${MIN}?$`).exec(s)
  if (both) return Number(both[2]) > 59 ? null : ok({ minutes: Number(both[1]) * 60 + Number(both[2]) - cut })
  const mins = new RegExp(`^(\\d+)\\s*${MIN}$`).exec(s)
  if (mins) return ok({ minutes: Number(mins[1]) - cut })
  const hrs = new RegExp(`^(\\d+(?:[.,]\\d+)?|[.,]\\d+)\\s*(${HOUR})?$`).exec(s)
  if (!hrs) return null
  const v = num(hrs[1])
  return ok({ minutes: (hrs[2] || v <= 24 ? Math.round(v * 60) : Math.round(v)) - cut })
}
/** Schreibt einen Eintrag so, wie er sich eintippen ließe */
export const timeText = (e: Pick<TimeEntry, 'start' | 'end' | 'pause' | 'minutes'>): string => (e.start && e.end ? `${e.start}-${e.end}${e.pause ? ` Pause ${e.pause}` : ''}` : hm(e.minutes))

export interface BilledLine { line: DocLine; items: { id: number; minutes: number }[] }
const uid = () => Math.random().toString(36).slice(2, 10)
const de = (iso: string) => iso.split('-').reverse().join('.')
/** Fasst Einträge zu Rechnungszeilen zusammen. Gerundet wird je Eintrag, die Summe erst danach in Dezimalstunden umgerechnet. */
export function billLines(list: TimeEntry[], group: TimeGroup, step: number, taxOf: (t: TaxCase) => TaxCase = (t) => t, describe: (e: TimeEntry) => string | undefined = () => undefined): BilledLine[] {
  const sorted = [...list].sort((a, b) => a.date.localeCompare(b.date) || (a.start ?? '99').localeCompare(b.start ?? '99') || a.id - b.id), many = new Set(sorted.map((e) => e.project)).size > 1
  const key = (e: TimeEntry) => [e.activity.trim(), plain(e.rate), taxOf(e.taxCase), many ? e.project : '', group === 'activity' ? '' : e.date, group === 'entry' ? e.id : ''].join('|')
  const groups = new Map<string, TimeEntry[]>()
  for (const e of sorted) { const k = key(e), l = groups.get(k); if (l) l.push(e); else groups.set(k, [e]) }
  return [...groups.values()].map((l) => {
    const a = l[0], z = l[l.length - 1], items = l.map((e) => ({ id: e.id, minutes: roundUp(e.minutes, step) }))
    const notes = group === 'activity' ? [] : [...new Set(l.map((e) => e.note.trim()).filter(Boolean))]
    const text = [many && a.project, describe(a), group === 'entry' && a.start && a.end && `${de(a.date)}, ${a.start} bis ${a.end} Uhr${a.pause ? `, Pause ${a.pause} Min.` : ''}`, ...notes].filter(Boolean).join('\n')
    return { items, line: { id: uid(), name: a.activity.trim() || 'Arbeitszeit', description: text || undefined, qty: hours(items.reduce((s, i) => s + i.minutes, 0)), unit: 'HUR', unitPrice: a.rate, taxCase: taxOf(a.taxCase), productId: a.productId ?? undefined, periodStart: a.date, periodEnd: z.date } }
  })
}
