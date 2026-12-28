import type { DocData, DocLine, TaxCase } from '../core/types.ts'
import { addDays, dec, localToday, m2, plain, r2 } from '../core/calc.ts'
import { DOC_TYPES } from '../core/doctypes.ts'
import { AppError } from '../core/errors.ts'
import { grossOf } from '../core/goods.ts'
import { billLines, clock, DAY, hm, hours, roundUp, type TimeEntry, type TimeGroup } from '../core/worktime.ts'
import { timeSheetPdf } from '../pdf/worksheets.ts'
import type { App } from './app.ts'
import { csv } from './exports.ts'
import type { TimeCustomer, TimeInput, Timer, TimeRow, TimesState } from './types.ts'
import { contactNamed, contactOf, partnerFields, putWork, timeRows, VALID, workOf } from './work.ts'

/** Schlüssel eines Kunden, auch ohne angelegten Kontakt */
export const customerKey = (e: { contactId?: number | null; customer: string }): string => (e.contactId ? String(e.contactId) : `~${e.customer.trim().toLocaleLowerCase('de')}`)
/** In welchem Beleg ein Eintrag gerade steht. Eine gültige Rechnung geht vor. */
function usage(app: App): Map<number, { doc: number; number: string | null; status: string }> {
  return new Map(app.db.all<{ t: number; doc: number; number: string | null; status: string }>(`SELECT w.time_id t, d.id doc, d.number, d.status FROM doc_work w JOIN documents d ON d.id = w.doc_id WHERE w.time_id IS NOT NULL AND ${VALID} ORDER BY d.status = 'final'`).map((r) => [r.t, r]))
}
/** Betrag, wie ihn die Rechnung mit den zuletzt gewählten Einstellungen nennen würde */
const worth = (app: App, l: TimeEntry[]) => sum(linesOf(app, l, app.prefs().work))
const sum = (l: ReturnType<typeof billLines>) => m2(l.reduce((s, b) => s.plus(r2(dec(b.line.qty).times(dec(b.line.unitPrice)))), dec(0)))
const total = (l: { minutes: number }[]) => l.reduce((s, e) => s + e.minutes, 0)

export function timesState(app: App, f: { /** Nur die Einträge dieser Person */ owner?: string; show?: 'open' | 'billed' | 'all'; q?: string; key?: string | null; from?: string | null; to?: string | null; limit?: number } = {}): TimesState {
  const used = usage(app), today = localToday(), day = (new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7, monday = addDays(today, -day), q = f.q?.trim().toLocaleLowerCase('de'), limit = f.limit ?? 200
  const all: TimeRow[] = (f.owner === undefined ? timeRows(app) : timeRows(app, 'owner = ?', f.owner)).reverse().map((e) => { const u = used.get(e.id); return { ...e, state: !u ? 'open' : u.status === 'final' ? 'billed' : 'draft', docId: u?.doc ?? null, number: u?.number ?? null } })
  const hit = all.filter((e) => (f.show === 'billed' ? e.state === 'billed' : f.show === 'open' ? e.state !== 'billed' : true) && (!f.key || customerKey(e) === f.key) && (!f.from || e.date >= f.from) && (!f.to || e.date <= f.to) && (!q || `${e.customer} ${e.project} ${e.activity} ${e.note} ${e.person} ${e.number ?? ''}`.toLocaleLowerCase('de').includes(q)))
  const open = all.filter((e) => e.state === 'open' && e.billable), customers = new Map<string, TimeRow[]>(), acts = new Map<string, TimesState['activities'][number]>(), projects = new Map<string, TimesState['projects'][number]>()
  for (const e of all) {
    const key = customerKey(e)
    if (e.state === 'open' && e.billable) { const l = customers.get(key); if (l) l.push(e); else customers.set(key, [e]) }
    if (e.activity && !acts.has(`${key}|${e.activity}`)) acts.set(`${key}|${e.activity}`, { key, activity: e.activity, productId: e.productId, rate: e.rate })
    if (e.project && !projects.has(`${key}|${e.project}`)) projects.set(`${key}|${e.project}`, { key, project: e.project })
  }
  const list: TimeCustomer[] = [...customers].map(([key, l]) => ({ key, contactId: l[0].contactId, customer: l[0].customer, minutes: total(l), net: worth(app, l), count: l.length }))
  return {
    rows: hit.slice(0, limit), more: hit.length > limit, today: total(all.filter((e) => e.date === today)), week: total(all.filter((e) => e.date >= monday && e.date <= addDays(monday, 6))), openMinutes: total(open), openNet: m2(list.reduce((s, c) => s.plus(dec(c.net)), dec(0))),
    customers: list.sort((a, b) => b.minutes - a.minutes), activities: [...acts.values()].slice(0, 400), projects: [...projects.values()].slice(0, 400), persons: [...new Set(all.map((e) => e.person).filter(Boolean))], last: (f.owner === undefined ? timeRows(app, 'id = (SELECT id FROM times ORDER BY billable DESC, id DESC LIMIT 1)') : timeRows(app, 'id = (SELECT id FROM times WHERE owner = ? ORDER BY billable DESC, id DESC LIMIT 1)', f.owner))[0] ?? null, empty: !all.length,
  }
}
/** Der übliche Satz: von der Leistung oder vom letzten Eintrag für denselben Kunden */
export function usualRate(app: App, x: { contactId?: number | null; customer?: string; activity?: string; productId?: number | null }): string {
  const p = x.productId ? app.product(x.productId) : undefined; if (p) return p.price
  const last = (where: string, ...v: unknown[]) => app.db.get<{ rate: string }>(`SELECT rate FROM times WHERE rate <> '0' AND rate <> '' AND ${where} ORDER BY id DESC LIMIT 1`, ...v)?.rate, who = x.contactId ? 'contact_id = ?' : 'customer = ?', key = x.contactId ?? x.customer ?? ''
  return last(`${who} AND activity = ?`, key, x.activity ?? '') ?? last(who, key) ?? ''
}
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/
/** Nur in einer Transaktion aufrufen. */
function write(app: App, x: TimeInput): number {
  const old = x.id ? timeRows(app, 'id = ?', x.id)[0] : undefined, me = app.opt.user?.() ?? null
  if (x.id && !old) throw new AppError('not_found')
  const mark = !x.id && typeof x.once === 'string' && /^[\w-]{20,60}$/.test(x.once) ? x.once : null
  if (mark) { const r = app.db.get<{ id: number; owner: string | null }>('SELECT id, owner FROM times WHERE once = ?', mark); if (r && r.owner === (me?.id ?? null)) return r.id }
  const e = { contactId: null, customer: '', project: '', activity: '', productId: null, note: '', person: '', date: localToday(), start: null, end: null, pause: 0, rate: '', billable: true, ...(mark && x.rate === undefined ? { rate: usualRate(app, x as { customer?: string }) } : {}), ...old, ...Object.fromEntries(Object.entries(x).filter(([, v]) => v !== undefined)) } as TimeEntry
  const contact = contactOf(app, e.contactId) ?? contactNamed(app, e.customer), name = (contact?.name ?? e.customer).trim(), product = e.productId ? app.product(e.productId) : undefined
  if (!name && e.billable) throw new AppError('time_customer')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e.date)) throw new AppError('required', 'date')
  if (!Number.isInteger(e.minutes) || e.minutes < 1 || e.minutes > DAY) throw new AppError('time_minutes')
  if ((e.start === null) !== (e.end === null) || (e.start && (!HHMM.test(e.start) || !HHMM.test(e.end!)))) throw new AppError('time_minutes')
  const taxCase: TaxCase = app.company().smallBusiness ? 'KU' : product?.taxCase ?? (old && old.taxCase !== 'KU' ? old.taxCase : 'S19'), now = new Date().toISOString()
  const v = [contact?.id ?? null, name, e.project.trim(), e.activity.trim(), product && product.name === e.activity.trim() ? product.id : null, e.note.trim(), e.person.trim() || (!old && me?.name) || '', e.date, e.start, e.end, e.start ? e.pause : 0, e.minutes, plain(dec(e.rate)), taxCase, e.billable ? 1 : 0, now]
  if (!old) return app.db.run('INSERT INTO times (contact_id, customer, project, activity, product_id, note, person, date, start_at, end_at, pause, minutes, rate, tax_case, billable, updated_at, created_at, owner, once) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)', ...v, now, me?.id ?? null, mark)
  const u = usage(app).get(old.id)
  if (u?.status === 'final') throw new AppError('time_billed', u.number)
  app.db.run('UPDATE times SET contact_id=?, customer=?, project=?, activity=?, product_id=?, note=?, person=?, date=?, start_at=?, end_at=?, pause=?, minutes=?, rate=?, tax_case=?, billable=?, updated_at=? WHERE id=?', ...v, old.id)
  // Das Protokoll hält fest, was sich geändert hat.
  const next = timeRows(app, 'id = ?', old.id)[0], diff = (Object.keys(old) as (keyof TimeEntry)[]).filter((k) => old[k] !== next[k])
  if (diff.length) app.db.audit('time_edit', 'times', old.id, Object.fromEntries(diff.map((k) => [k, [old[k], next[k]]])))
  // Steht der Eintrag schon in einem Entwurf, zieht dessen Menge mit.
  if (u) for (const w of workOf(app, u.doc).filter((w) => w.time_id === old.id)) { app.db.run('UPDATE doc_work SET minutes = ? WHERE doc_id = ? AND time_id = ?', roundUp(e.minutes, w.step ?? 0), u.doc, old.id); recount(app, u.doc, [w.line_id]) }
  return old.id
}
/** Rechnet die Mengen verknüpfter Zeilen eines Entwurfs neu. Zeilen ohne Zeiten fallen weg. */
function recount(app: App, docId: number, lineIds: string[]): void {
  const d = JSON.parse(app.db.get<{ data: string }>('SELECT data FROM documents WHERE id = ?', docId)!.data) as DocData, work = workOf(app, docId)
  const lines = d.lines.flatMap((l) => { if (!lineIds.includes(l.id)) return [l]; const mine = work.filter((w) => w.line_id === l.id && w.time_id !== null); return mine.length ? [{ ...l, qty: hours(mine.reduce((s, w) => s + w.minutes!, 0)) }] : [] })
  app.saveDraft({ ...d, lines }, docId)
}
export const saveTime = (app: App, x: TimeInput): number => app.db.tx(() => write(app, x))
export function deleteTime(app: App, id: number): void {
  const u = usage(app).get(id), before = app.db.get<{ number: string }>("SELECT d.number FROM doc_work w JOIN documents d ON d.id = w.doc_id WHERE w.time_id = ? AND d.status = 'final' ORDER BY d.id DESC", id)
  if (u?.status === 'final') throw new AppError('time_billed', u.number)
  // Der Stundennachweis einer stornierten Rechnung verweist noch auf den Eintrag.
  if (before) throw new AppError('time_kept', before.number)
  app.db.tx(() => {
    const at = app.db.all<{ doc_id: number; line_id: string }>('SELECT doc_id, line_id FROM doc_work WHERE time_id = ?', id)
    app.db.audit('time_delete', 'times', id, timeRows(app, 'id = ?', id)[0] ?? {}); app.db.run('DELETE FROM doc_work WHERE time_id = ?', id); app.db.run('DELETE FROM times WHERE id = ?', id)
    for (const w of at) recount(app, w.doc_id, [w.line_id])
  })
}

// ---- Laufende Zeitmessung ----
/** Auf dem Server misst jede Person ihre eigene Zeit. */
const timerKey = (app: App): string => { const u = app.opt.user?.(); return u ? `timer:${u.id}` : 'timer' }
export const timer = (app: App): Timer | null => app.setting<Timer | null>(timerKey(app)) ?? null
export const allTimers = (app: App): Timer[] => app.db.all<{ value: string }>("SELECT value FROM settings WHERE key = 'timer' OR key LIKE 'timer:%'").map((r) => JSON.parse(r.value) as Timer | null).filter((t) => t !== null)
const floor = (d: Date) => { const x = new Date(d); x.setSeconds(0, 0); return x }
/** Hält an und trägt die Zeit ein. `long` meldet eine wohl vergessene Messung. Weniger als eine halbe Minute zählt nicht. */
export function stopTimer(app: App, now = new Date()): { id: number; minutes: number; long: boolean } | null {
  const t = timer(app)
  if (!t) return null
  return app.db.tx(() => {
    app.setSetting(timerKey(app), null)
    const from = new Date(t.at), { at: _at, ...rest } = t
    if (now.getTime() - from.getTime() < 30_000) return null
    const minutes = Math.min(DAY, Math.max(1, Math.round((floor(now).getTime() - floor(from).getTime()) / 60_000))), whole = minutes < DAY, start = from.getHours() * 60 + from.getMinutes()
    return { id: write(app, { ...rest, id: undefined, date: localToday(from), minutes, start: whole ? clock(start) : null, end: whole ? clock(start + minutes) : null, pause: 0 }), minutes, long: minutes > 600 }
  })
}
export function startTimer(app: App, x: Partial<Timer>, now = new Date()): { stopped: ReturnType<typeof stopTimer> } {
  const contact = contactOf(app, x.contactId) ?? contactNamed(app, x.customer), customer = (contact?.name ?? x.customer ?? '').trim()
  if (!customer && x.billable !== false) throw new AppError('time_customer')
  const stopped = stopTimer(app, now)
  app.setSetting(timerKey(app), { contactId: contact?.id ?? null, customer, project: x.project ?? '', activity: x.activity ?? '', productId: x.productId ?? null, note: x.note ?? '', person: x.person ?? '', rate: x.rate ?? '', billable: x.billable !== false, at: now.toISOString() } satisfies Timer)
  return { stopped }
}
/** Ändert eine laufende Messung, etwa die Notiz, ohne sie anzuhalten */
export function editTimer(app: App, x: Partial<Timer>): void {
  const t = timer(app); if (!t) return
  if (x.at !== undefined && Number.isNaN(Date.parse(x.at))) throw new AppError('time_minutes')
  const next = Object.fromEntries((Object.keys({ contactId: 0, customer: 0, project: 0, activity: 0, productId: 0, note: 0, person: 0, rate: 0, billable: 0, at: 0 } satisfies Record<keyof Timer, 0>) as (keyof Timer)[]).map((k) => [k, x[k] === undefined ? t[k] : x[k]]))
  app.setSetting(timerKey(app), next)
}

// ---- Abrechnen ----
export interface TimeBill { ids: number[]; group: TimeGroup; step: number; sheet: boolean; /** Vorhandener Entwurf, sonst entsteht eine neue Rechnung */ docId?: number | null }
function pick(app: App, ids: number[]): TimeEntry[] {
  const list = timeRows(app, 'id IN (SELECT CAST(value AS INTEGER) FROM json_each(?))', JSON.stringify(ids)), used = usage(app), taken = list.find((e) => used.has(e.id))
  if (!list.length) throw new AppError('time_none')
  if (taken) throw new AppError('time_taken', used.get(taken.id)!.number ?? '')
  if (new Set(list.map(customerKey)).size > 1) throw new AppError('time_mixed')
  return list
}
const linesOf = (app: App, list: TimeEntry[], x: Pick<TimeBill, 'group' | 'step'>) => {
  const small = app.company().smallBusiness
  return billLines(list, x.group, x.step, (t) => (small ? 'KU' : t === 'KU' ? 'S19' : t), (e) => (e.productId ? app.product(e.productId)?.description : undefined))
}
/** Vorschau der Rechnungszeilen, bevor etwas entsteht */
export function previewTimes(app: App, x: TimeBill): { lines: DocLine[]; net: string; minutes: number } {
  const r = linesOf(app, pick(app, x.ids), x)
  return { lines: r.map((b) => b.line), net: sum(r), minutes: r.reduce((s, b) => s + total(b.items), 0) }
}
export function billTimes(app: App, x: TimeBill): number {
  const list = pick(app, x.ids), e = list[0], rows = linesOf(app, list, x)
  let d: DocData
  if (x.docId) {
    const doc = app.getDoc(x.docId)
    if (doc.status !== 'draft') throw new AppError('locked')
    if (!DOC_TYPES[doc.kind].isInvoice) throw new AppError('time_invoice')
    if (customerKey({ contactId: doc.data.contactId ?? contactNamed(app, doc.data.partner.name)?.id, customer: doc.data.partner.name }) !== customerKey(e)) throw new AppError('time_mixed')
    d = doc.data
  } else { const base = app.newDraft('invoice'), p = partnerFields(app, e.contactId, e.customer); d = { ...base, ...p, eformat: p.eformat ?? base.eformat, lines: [] } }
  // Das Leistungsdatum eines leeren Entwurfs ist nur vorbelegt, das eines gefüllten zählt mit.
  const real = d.lines.filter((l) => l.name.trim() || dec(l.unitPrice).gt(0))
  const days = [...list.map((t) => t.date), ...(d.serviceDate && real.length ? [d.serviceDate] : []), ...(d.periodStart ? [d.periodStart] : []), ...(d.periodEnd ? [d.periodEnd] : [])].sort(), projects = [...new Set(list.map((t) => t.project).filter(Boolean))]
  const lines = rows.map((b) => (d.prices === 'gross' ? { ...b.line, gross: grossOf(b.line.unitPrice, b.line.taxCase) } : b.line))
  const from = days[0], to = days[days.length - 1]
  d = { ...d, ...(from === to ? { serviceDate: from, periodStart: undefined, periodEnd: undefined } : { serviceDate: undefined, periodStart: from, periodEnd: to }), projectRef: d.projectRef ?? (projects.length === 1 ? projects[0] : undefined), sheet: x.sheet ? undefined : false, lines: [...real, ...lines] }
  const id = app.db.tx(() => {
    const id = app.saveDraft(d, x.docId ?? undefined)
    for (const b of rows) for (const i of b.items) putWork(app, { doc_id: id, line_id: b.line.id, time_id: i.id, minutes: i.minutes, step: x.step })
    return id
  })
  app.savePrefs({ work: { ...app.prefs().work, group: x.group, step: x.step, sheet: x.sheet } })
  return id
}
/** Offene Zeiten des Kunden, dem ein Entwurf gehört */
export function openTimesFor(app: App, contactId: number | null | undefined, name: string): { key: string; minutes: number } | null {
  const key = customerKey({ contactId: contactId ?? contactNamed(app, name)?.id, customer: name }), used = usage(app), minutes = name.trim() ? total(timeRows(app, 'billable = 1').filter((e) => customerKey(e) === key && !used.has(e.id))) : 0
  return minutes ? { key, minutes } : null
}

/** Stundenzettel zum Unterschreiben für einen Kunden und Zeitraum */
export async function timeSheet(app: App, f: { key: string; from?: string | null; to?: string | null; ids?: number[] | null }): Promise<{ name: string; bytes: Uint8Array }> {
  const rows = timeRows(app).filter((e) => (f.ids ? f.ids.includes(e.id) : customerKey(e) === f.key && e.billable && (!f.from || e.date >= f.from) && (!f.to || e.date <= f.to)))
  if (!rows.length) throw new AppError('time_none')
  const names = [...new Set(rows.map((r) => r.activity || 'Arbeitszeit'))], c = contactOf(app, rows[0].contactId)
  const bytes = await timeSheetPdf({ company: app.company(), partner: c ?? { name: rows[0].customer }, fontsDir: app.opt.fontsDir, sign: true, rows: rows.map((r) => ({ ...r, billed: r.minutes })), sums: names.map((name) => { const m = total(rows.filter((r) => (r.activity || 'Arbeitszeit') === name)); return { name, minutes: m, qty: hours(m) } }) })
  return { name: `Stundenzettel_${rows[0].customer}_${rows[rows.length - 1].date}.pdf`, bytes }
}
/** Alle Zeiten eines Zeitraums als Zeilen einer Tabelle */
export function timesRows(app: App, from: string, to: string): (string | number | null)[][] {
  const used = usage(app)
  return timeRows(app, 'date BETWEEN ? AND ?', from, to).map((e) => [e.id, e.date, e.start, e.end, e.pause, hm(e.minutes), hours(e.minutes), e.customer, e.project, e.activity, e.note, e.person, e.rate, e.billable ? 'ja' : 'nein', used.get(e.id)?.number ?? null])
}
export function timesCsv(app: App, from: string, to: string): string | null {
  const rows = timesRows(app, from, to)
  return rows.length ? csv([['ID', 'Datum', 'Beginn', 'Ende', 'Pause (Min.)', 'Dauer (Std:Min)', 'Dauer (Std.)', 'Kunde', 'Projekt', 'Taetigkeit', 'Notiz', 'Wer', 'Stundensatz netto', 'Berechnen', 'Rechnung'], ...rows]) : null
}
