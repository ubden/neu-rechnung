/**
 * Wacht darüber, dass die Aufzeichnungen heil sind (GoBD Rz. 100 und 103 bis 112): wöchentliche Prüfung, Vergleich mit dem letzten bekannten Stand und ein Blick auf die Uhr.
 * Der Stand liegt außerhalb der Datenbank. Setzt jemand eine ältere Datei ein, fehlt ihr die Protokollzeile, die er nennt.
 */
import { existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Db, type Head } from '../db/db.ts'
import type { App } from './app.ts'
import { closedUntil, openMonths } from './closing.ts'
import { procedureState } from './procedure.ts'
import type { CheckState, GuardNotice, RecordsState } from './types.ts'

interface Guard { /** Stand, der in der Datenbank fehlt */ older?: { at: string; hash: string }; /** Bereits gemeldete Stände, damit dieselbe Sicherung nicht zweimal auffällt */ seen?: string[]; /** Letzter Zeitpunkt im Protokoll, bevor die Uhr zurückgestellt wurde */ clock?: string }
const WEEK = 7 * 86_400_000, SLACK = 10 * 60_000
const guard = (app: App): Guard => app.setting<Guard>('guard') ?? {}
const later = (at: string): boolean => Date.parse(at) > Date.now() + SLACK
const file = (app: App) => join(app.opt.dataDir, 'stand.json')
/** Ein Stand, der in dieser Datenbank fehlt und noch nicht gemeldet ist */
const missing = (app: App, h: Head): boolean => !guard(app).seen?.includes(h.hash) && !app.db.get('SELECT 1 FROM audit WHERE id = ? AND hash = ?', h.id, h.hash)

/**
 * Merkt sich neben der Datenbank, wie weit das Protokoll reicht. Klappt das nicht, geht die Arbeit trotzdem weiter.
 * Einen fehlenden Stand überschreibt nur `watch`, nachdem er gemeldet ist, oder eine Wiederherstellung (`restored`). Sonst bliebe eine ausgetauschte Datenbank unbemerkt, wenn das Programm gleich wieder schließt.
 */
export function keepStand(app: App, restored = false): void {
  try { const h = app.db.head(), old = stand(app); if (!h || (old && !restored && missing(app, old))) return; writeFileSync(`${file(app)}.tmp`, JSON.stringify(h)); renameSync(`${file(app)}.tmp`, file(app)) } catch { /* schreibgeschützt oder voll */ }
}
function stand(app: App): Head | undefined {
  try { const h = JSON.parse(readFileSync(file(app), 'utf8')) as Head; return Number.isInteger(h.id) && typeof h.hash === 'string' && !Number.isNaN(Date.parse(h.at)) ? h : undefined } catch { return undefined }
}
/** Neueste automatische Sicherung, sofern sie zu diesem Bestand gehört und die letzte Wiederherstellung schon kennt */
function copy(app: App): Head | undefined {
  try {
    const dir = app.autoDir(), own = app.autoName()
    if (!dir || !existsSync(dir)) return undefined
    const last = readdirSync(dir).filter((f) => f.startsWith(own) && /^\d{4}-\d\d-\d\d\.nrbackup$/.test(f.slice(own.length))).sort().at(-1)
    return last ? Db.headOf(join(dir, last), app.db.all("SELECT id, hash FROM audit WHERE id = (SELECT min(id) FROM audit) OR id = (SELECT max(id) FROM audit WHERE action = 'restore' AND entity = 'database')")) : undefined
  } catch { return undefined }
}
/** Läuft beim Start und danach alle paar Stunden, vor der täglichen Sicherung. */
export function watch(app: App): void {
  const head = app.db.head()
  if (!head || !app.setting('company')) return
  const g = guard(app), next: Guard = { ...g }
  const lost = [stand(app), copy(app)].filter((h): h is Head => !!h && missing(app, h)).sort((a, b) => a.at.localeCompare(b.at))
  if (g.clock && !later(g.clock)) delete next.clock
  if (!g.clock && later(head.at)) next.clock = head.at
  if (lost.length) { next.older = { at: lost.at(-1)!.at, hash: lost.at(-1)!.hash }; next.seen = [...(g.seen ?? []), ...lost.map((h) => h.hash)].slice(-20) }
  if (JSON.stringify(next) !== JSON.stringify(g)) app.db.tx(() => {
    app.setSetting('guard', next)
    if (next.clock && next.clock !== g.clock) app.db.audit('clock_back', 'system', null, { last: next.clock })
    if (lost.length) app.db.audit('older_data', 'database', null, { known: lost, found: head })
  })
  keepStand(app)
}
/** Der Nutzer kennt den Grund. Das Protokoll behält beides. */
export function guardOk(app: App, kind: 'older' | 'clock'): void {
  const { [kind]: old, ...rest } = guard(app)
  if (old) app.db.tx(() => { app.setSetting('guard', rest); app.db.audit('confirm', 'notice', kind) })
}
export function guardNotice(app: App): GuardNotice {
  const c = app.setting<CheckState>('check'), g = guard(app)
  return c && !c.ok ? { kind: 'broken', at: c.at } : g.older ? { kind: 'older', at: g.older.at } : g.clock && later(g.clock) ? { kind: 'clock', at: g.clock } : null
}

const running = new WeakMap<App, Promise<CheckState>>(), pause = (ms: number) => () => new Promise<void>((ok) => { setTimeout(ok, ms) })
/** Rechnet Kette und Prüfsummen nach und hält das Ergebnis fest. */
export function checkNow(app: App, ms = 0): Promise<CheckState> {
  const now = running.get(app); if (now) return now
  const run = (async () => {
    const db = app.db, r = await db.verifySoon(pause(ms)), c: CheckState = { at: new Date().toISOString(), ok: r.ok, entries: r.entries, documents: r.documents, problems: r.problems.slice(0, 50) }
    // Inzwischen kann eine Sicherung eingespielt worden sein. Dann gilt das Ergebnis nicht mehr.
    if (app.db === db) db.tx(() => { app.setSetting('check', c); db.audit('verify', 'database', null, { ok: r.ok, entries: r.entries, documents: r.documents, ...(r.ok ? {} : { problems: c.problems }) }) })
    return c
  })().finally(() => running.delete(app))
  running.set(app, run); return run
}
/** Einmal in der Woche, nebenbei. Gibt zurück, ob geprüft wurde. */
export async function checkAuto(app: App, ms = 20): Promise<boolean> {
  const c = app.setting<CheckState>('check'), age = c ? Date.now() - Date.parse(c.at) : Infinity
  if (!app.setting('company') || (age >= 0 && age < WEEK)) return false
  const db = app.db
  try { await checkNow(app, ms); return true } catch (e) { /* Geschlossen oder ausgetauscht, beim nächsten Mal wieder */ if (app.db !== db || !db.raw.isOpen) return false; throw e }
}

/** Alles für den Abschnitt „Ordnung und Nachweise“ */
export function recordsState(app: App): RecordsState {
  const p = app.prefs(), cloud = app.setting<{ lastOk?: string }>('cloud')
  return { guard: guardNotice(app), check: app.setting<CheckState>('check') ?? null, backup: { last: p.lastBackup ?? null, dir: (app.opt.server ? 'sicherungen' : app.autoDir()) ?? null, cloud: cloud ? { last: cloud.lastOk ?? null } : null }, procedure: procedureState(app), open: openMonths(app), closed: closedUntil(app) }
}
