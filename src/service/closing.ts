import { localToday } from '../core/calc.ts'
import { category } from '../core/categories.ts'
import { AppError } from '../core/errors.ts'
import type { App } from './app.ts'
import { bankOpen } from './bank.ts'
import { listEntries } from './entries.ts'
import { vatOpen } from './vat.ts'
import { keepStand } from './watch.ts'
import type { ClosingInfo } from './types.ts'

/**
 * Monatsabschluss. Danach ändert sich in diesem und allen früheren Monaten nichts mehr: Korrekturen laufen als Gegenbuchung, Nachgereichtes ist als nacherfasst gekennzeichnet.
 * Den Schutz selbst übernimmt die Datenbank (Trigger mit closed im Namen), die Dienste wählen vorher den passenden Weg.
 */
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/
const nextMonth = (m: string): string => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5)), 1)).toISOString().slice(0, 7)
const endOf = (m: string): string => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5)), 0)).toISOString().slice(0, 10)

/** Letzter abgeschlossener Monat */
export const closedUntil = (app: App): string | null => app.db.get<{ m: string | null }>('SELECT max(month) m FROM closings')!.m
export const isClosed = (app: App, date: string): boolean => { const m = closedUntil(app); return m !== null && date.slice(0, 7) <= m }
/** Sagt, ob etwas erst nach dem Abschluss seines Monats erfasst wurde. */
export function lateness(app: App): (date: string, createdAt: string) => boolean {
  const list = app.db.all<{ month: string; at: string }>('SELECT month, at FROM closings ORDER BY month')
  return (date, createdAt) => { const c = list.find((x) => date.slice(0, 7) <= x.month); return !!c && createdAt > c.at }
}

const USED = `SELECT date FROM documents WHERE status = 'final' UNION ALL SELECT date FROM live_entries UNION ALL SELECT date FROM live_payments UNION ALL SELECT date FROM bank_tx UNION ALL SELECT date FROM cash_book`
/** Vergangene Monate mit Buchungen, die noch offen sind */
export function openMonths(app: App): string[] {
  const now = localToday().slice(0, 7)
  return app.db.all<{ m: string }>(`SELECT DISTINCT substr(date, 1, 7) m FROM (${USED}) u WHERE substr(date, 1, 7) > ? AND substr(date, 1, 7) < ? ORDER BY m`, closedUntil(app) ?? '', now).map((r) => r.m)
}
/** Was vor dem Abschluss noch fehlt. Nichts davon hält ihn auf. */
export function closingInfo(app: App, month: string): ClosingInfo {
  if (!MONTH.test(month)) throw new AppError('not_found')
  const last = closedUntil(app), from = last ? `${nextMonth(last)}-01` : '', to = endOf(month), n = (sql: string) => Number(app.db.get<{ n: number }>(sql, from, to)!.n), mods = app.prefs().modules
  return {
    month,
    drafts: n("SELECT count(*) n FROM documents WHERE status = 'draft' AND kind NOT IN ('quote','order','delivery','proforma') AND date BETWEEN ? AND ?"),
    bankOpen: mods.includes('bank') ? bankOpen(app, undefined, { from, to }) : 0,
    noFile: mods.includes('expenses') ? listEntries(app).filter((e) => !e.hasFile && !category(e.category).free && e.date >= from && e.date <= to).length : 0,
    vat: vatOpen(app, to),
  }
}
/** Wartet auf die nächste Millisekunde. So steht fest, was vor und was nach dem Abschluss erfasst wurde. */
const tick = (): string => { const t = Date.now(); while (Date.now() === t); return new Date().toISOString() }
export function closeMonth(app: App, month: string): void {
  if (!MONTH.test(month) || month >= localToday().slice(0, 7)) throw new AppError('month_running')
  const last = closedUntil(app); if (last !== null && month <= last) throw new AppError('month_done')
  app.db.tx(() => {
    const from = last ? `${nextMonth(last)}-01` : '', to = endOf(month), n = (sql: string) => Number(app.db.get<{ n: number }>(sql, from, to)!.n)
    const data = { from: last ? nextMonth(last) : null, documents: n("SELECT count(*) n FROM documents WHERE status = 'final' AND date BETWEEN ? AND ?"), entries: n('SELECT count(*) n FROM live_entries WHERE date BETWEEN ? AND ?'), payments: n('SELECT count(*) n FROM live_payments WHERE date BETWEEN ? AND ?'), bank: n('SELECT count(*) n FROM bank_tx WHERE date BETWEEN ? AND ?'), cash: n('SELECT count(*) n FROM cash_book WHERE date BETWEEN ? AND ?') }
    app.db.run('INSERT INTO closings (month, at, data) VALUES (?,?,?)', month, tick(), JSON.stringify(data))
    app.db.audit('close', 'month', month, { ...data, hash: app.db.closingHash(month) })
  })
  tick(); keepStand(app)
}
