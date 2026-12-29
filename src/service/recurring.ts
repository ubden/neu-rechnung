import type { DocData } from '../core/types.ts'
import { addDays, localToday } from '../core/calc.ts'
import { AppError } from '../core/errors.ts'
import type { App } from './app.ts'
import type { Recurring } from './types.ts'

const STEP = { monthly: 1, quarterly: 3, halfyearly: 6, yearly: 12 } as const
const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember']

/** Nächster Termin. Der 31. bleibt als Wunschtag erhalten und wird nur in kurzen Monaten gekürzt. */
export function nextDate(date: string, interval: keyof typeof STEP, anchorDay: number): string {
  const y = Number(date.slice(0, 4)), m = Number(date.slice(5, 7)) - 1 + STEP[interval]
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate()
  return new Date(Date.UTC(y, m, Math.min(anchorDay, last))).toISOString().slice(0, 10)
}
const fill = (s: string | undefined, date: string) => s?.replaceAll('{MONAT}', MONTHS[Number(date.slice(5, 7)) - 1]).replaceAll('{JAHR}', date.slice(0, 4)).replaceAll('{QUARTAL}', `Q${Math.ceil(Number(date.slice(5, 7)) / 3)}`)

export const listRecurring = (app: App): Recurring[] => app.db.all<Omit<Recurring, 'data'> & { data: string }>('SELECT * FROM recurring ORDER BY active DESC, next_date').map((r) => ({ ...r, data: JSON.parse(r.data) as DocData }))
/** Für das Protokoll: Kunde, Termine und Preise. Name und freie Texte bleiben draußen, sonst überdauerten Angaben zu einem Kunden dessen Löschung. */
const plain = (r: Pick<Recurring, 'interval' | 'next_date' | 'end_date'> & { active: unknown; data: DocData }) => ({
  contactId: r.data.contactId ?? null, interval: r.interval, next_date: r.next_date, end_date: r.end_date || null, active: !!r.active,
  lines: r.data.lines.map((l) => ({ productId: l.productId, qty: l.qty, unit: l.unit, unitPrice: l.unitPrice, gross: l.gross, discountPct: l.discountPct, taxCase: l.taxCase })),
})
export function saveRecurring(app: App, r: Omit<Recurring, 'id' | 'anchor_day'> & { id?: number; anchor_day?: number }): number {
  if (!r.name?.trim()) throw new AppError('required', 'name')
  if (!(r.interval in STEP) || !/^\d{4}-\d{2}-\d{2}$/.test(r.next_date)) throw new AppError('required', 'next_date')
  const v = [r.name.trim(), r.interval, r.anchor_day ?? Number(r.next_date.slice(8, 10)), r.next_date, r.end_date || null, r.active ? 1 : 0, JSON.stringify(r.data)]
  return app.db.tx(() => {
  const old = r.id === undefined ? undefined : listRecurring(app).find((x) => x.id === r.id)
  if (r.id === undefined) { const id = app.db.run('INSERT INTO recurring (name, interval, anchor_day, next_date, end_date, active, data) VALUES (?,?,?,?,?,?,?)', ...v); app.db.audit('create', 'recurring', id); return id }
  app.db.run('UPDATE recurring SET name=?, interval=?, anchor_day=?, next_date=?, end_date=?, active=?, data=? WHERE id=?', ...v, r.id)
  if (old) {
    const a = plain(old), b = plain(r)
    if (JSON.stringify(a) !== JSON.stringify(b)) app.db.change('recurring', r.id, a, b)
    else if (old.name !== r.name.trim() || JSON.stringify(old.data) !== JSON.stringify(r.data)) app.db.audit('update', 'recurring', r.id, { fields: ['text'] })
  }
  return r.id
  })
}
export const deleteRecurring = (app: App, id: number): void => app.db.tx(() => { const old = listRecurring(app).find((x) => x.id === id); if (!old) return; app.db.run('DELETE FROM recurring WHERE id = ?', id); app.db.change('recurring', id, plain(old), null) })

/** Erstellt für jeden fälligen Termin einen Entwurf. Versendet oder festgeschrieben wird nichts von selbst. */
export function runRecurring(app: App, today = localToday()): number[] {
  const made: number[] = []
  for (const r of listRecurring(app)) {
    if (!r.active) continue
    app.db.tx(() => {
      let date = r.next_date
      for (let guard = 0; date <= today && guard < 60; guard++) {
        if (r.end_date && date > r.end_date) break
        const next = nextDate(date, r.interval, r.anchor_day), at = date
        const d: DocData = {
          ...r.data, sourceIds: undefined, refs: undefined, preceding: undefined, payment: r.data.payment === 'cash' ? 'transfer' : r.data.payment, paidOn: undefined, paidBy: undefined, card: undefined, till: undefined, sale: undefined, date: today, dueDate: addDays(today, app.prefs().paymentDays), serviceDate: undefined, periodStart: at, periodEnd: addDays(next, -1), intro: fill(r.data.intro, at), closing: fill(r.data.closing, at),
          lines: r.data.lines.map((l) => ({ ...l, trace: undefined, id: Math.random().toString(36).slice(2, 10), name: fill(l.name, at)!, description: fill(l.description, at) })),
        }
        made.push(app.saveDraft(d, undefined, r.id))
        date = next
      }
      app.db.run('UPDATE recurring SET next_date = ?, active = ? WHERE id = ?', date, r.end_date && date > r.end_date ? 0 : 1, r.id)
    })
  }
  return made
}
