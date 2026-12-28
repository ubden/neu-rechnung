import { copyFileSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { App } from '../src/service/app.ts'
import { closeMonth } from '../src/service/closing.ts'
import { checkAuto, checkNow, guardNotice, guardOk, recordsState, watch } from '../src/service/watch.ts'
import { company, partner } from './helpers.ts'
import { newApp, tempDir, onPg, tamper } from './service-helpers.ts'

const log = (app: App, action: string) => app.db.all<{ detail: string }>('SELECT detail FROM audit WHERE action = ? ORDER BY id', action).map((r) => JSON.parse(r.detail) as Record<string, unknown>)
const DAY = 86_400_000
afterEach(() => { vi.useRealTimers() })

describe('Stand neben der Datenbank', () => {
  it('bemerkt eine eingesetzte ältere Datei und meldet sie einmal', () => {
    const dir = tempDir(), old = join(tempDir(), 'alt.db'), a = newApp({ dataDir: dir }); a.snapshot(old); a.saveContact({ ...partner }); a.close()
    expect(JSON.parse(readFileSync(join(dir, 'stand.json'), 'utf8'))).toMatchObject({ id: expect.any(Number), hash: expect.stringMatching(/^[0-9a-f]{64}$/) })
    const same = newApp({ dataDir: dir, setup: false }); watch(same); expect(guardNotice(same)).toBeNull(); expect(same.state().guard).toBeNull(); same.close()
    copyFileSync(old, join(dir, 'neu-rechnung.db'))
    const b = newApp({ dataDir: dir, setup: false }); watch(b); watch(b); expect(guardNotice(b)).toMatchObject({ kind: 'older' }); expect(b.state().guard).toMatchObject({ kind: 'older' }); expect(log(b, 'older_data')).toHaveLength(1)
    guardOk(b, 'older'); watch(b); expect(guardNotice(b)).toBeNull(); expect(log(b, 'confirm')).toHaveLength(1); guardOk(b, 'older'); expect(log(b, 'confirm')).toHaveLength(1); expect(b.db.verify().ok).toBe(true)
  })
  it('bemerkt es auch, wenn der ganze Ordner ausgetauscht wurde, über die letzte Sicherung', () => {
    const dir = tempDir(), copies = tempDir(), old = join(tempDir(), 'alt.db'), a = newApp({ dataDir: dir }); a.savePrefs({ backupDir: copies }); a.snapshot(old); a.saveContact({ ...partner }); expect(a.autoBackup()).toMatch(/^neu-rechnung-auto-/); expect(log(a, 'backup')).toMatchObject([{ auto: true }]); a.close()
    const other = tempDir(); copyFileSync(old, join(other, 'neu-rechnung.db')); const b = newApp({ dataDir: other, setup: false }); watch(b); expect(guardNotice(b)).toMatchObject({ kind: 'older' })
  })
  it('hält eine Wiederherstellung über das Programm für in Ordnung', () => {
    const dir = tempDir(), copies = tempDir(), app = newApp({ dataDir: dir }), first = join(copies, 'erste.nrbackup'); app.savePrefs({ backupDir: copies }); app.backup(first); app.saveContact({ ...partner }); app.autoBackup(); const was = app.db.head()!
    app.restore(first); watch(app); expect(guardNotice(app)).toBeNull(); expect(log(app, 'restore')).toMatchObject([{ source: 'erste.nrbackup', was: { id: was.id, hash: was.hash }, now: { hash: expect.any(String) } }])
    app.close(); const b = newApp({ dataDir: dir, setup: false }); watch(b); expect(guardNotice(b)).toBeNull()
  })
  it('vergisst nichts, wenn das Programm vor dem ersten Blick wieder schließt', () => {
    const dir = tempDir(), old = join(tempDir(), 'alt.db'), db = join(dir, 'neu-rechnung.db'), open = () => newApp({ dataDir: dir, setup: false }), a = newApp({ dataDir: dir }); a.snapshot(old); a.saveContact({ ...partner }); a.close()
    copyFileSync(old, db); const b = open(); b.backup(join(tempDir(), 'x.nrbackup')); closeMonth(b, '2026-01'); b.close(); const c = open(); watch(c); expect(guardNotice(c)).toMatchObject({ kind: 'older' }); guardOk(c, 'older'); c.close()
    if (onPg) return
    // Datenbank gelöscht und neu eingerichtet
    rmSync(db); const d = open(); watch(d); expect(guardNotice(d)).toBeNull(); d.saveCompany(company); d.close(); const e = open(); watch(e); expect(guardNotice(e)).toMatchObject({ kind: 'older' }); guardOk(e, 'older'); e.close(); const f = open(); watch(f); expect(guardNotice(f)).toBeNull(); expect(log(f, 'older_data')).toHaveLength(1)
  })
  it('verwechselt keine zwei Datenordner, die denselben Sicherungsordner nutzen', () => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(Date.UTC(2026, 9, 10, 12)); const copies = tempDir(), a = newApp(); vi.setSystemTime(Date.UTC(2026, 9, 10, 13)); const b = newApp(); a.savePrefs({ backupDir: copies }); b.savePrefs({ backupDir: copies }); watch(a); a.autoBackup(); watch(b); expect(guardNotice(b)).toBeNull()
    vi.setSystemTime(Date.UTC(2026, 9, 11, 12)); watch(b); expect(b.autoBackup()).toBeTruthy(); watch(a); expect(guardNotice(a)).toBeNull()
  })
  it('kommt nach einer Wiederherstellung auch mit einer Uhr zurecht, die vorging', () => {
    vi.useFakeTimers({ toFake: ['Date'] }); const day = (d: number) => vi.setSystemTime(Date.UTC(2026, 9, d, 12)); day(1); const copies = tempDir(), dir = tempDir(), late = join(tempDir(), 'spaeter.db'), app = newApp({ dataDir: dir }); app.savePrefs({ backupDir: copies }); watch(app); const first = join(copies, app.autoBackup()!)
    day(20); app.saveContact({ ...partner }); app.autoBackup(); day(3); watch(app); guardOk(app, 'clock'); app.restore(first); watch(app); expect(guardNotice(app)).toBeNull()
    // Eine Sicherung nach der Wiederherstellung deckt ein später eingesetztes altes Exemplar trotzdem auf.
    day(21); app.snapshot(late); app.saveContact({ ...partner }); app.autoBackup(); app.close(); const other = tempDir(); copyFileSync(late, join(other, 'neu-rechnung.db')); const b = newApp({ dataDir: other, setup: false }); watch(b); expect(guardNotice(b)).toMatchObject({ kind: 'older' })
  })
  it('kommt mit kaputten und fehlenden Dateien zurecht', () => {
    const dir = tempDir(), app = newApp({ dataDir: dir }); app.savePrefs({ backupDir: join(dir, 'gibt-es-nicht') }); watch(app)
    for (const s of ['', '{', 'null', '{"id":"x"}', '{"id":1,"hash":"a","at":"nie"}']) { writeFileSync(join(dir, 'stand.json'), s); watch(app); expect(guardNotice(app), s).toBeNull() }
    const copies = tempDir(); app.savePrefs({ backupDir: copies }); writeFileSync(join(copies, 'neu-rechnung-auto-2026-01-01.nrbackup'), 'kein SQLite'); watch(app); expect(guardNotice(app)).toBeNull(); expect(existsSync(join(dir, 'stand.json'))).toBe(true); expect(readdirSync(dir).filter((f) => f.endsWith('.tmp'))).toEqual([])
    const empty = newApp({ setup: false }); watch(empty); expect(empty.db.head()).toBeUndefined()
  })
})
describe('Uhr des Rechners', () => {
  it('meldet, wenn sie zurückgestellt wurde, bis sie wieder stimmt', () => {
    vi.useFakeTimers({ toFake: ['Date'] }); const t = Date.UTC(2026, 9, 10, 12); vi.setSystemTime(t); const app = newApp(); watch(app); expect(guardNotice(app)).toBeNull()
    vi.setSystemTime(t - 5 * 60_000); watch(app); expect(guardNotice(app)).toBeNull()
    vi.setSystemTime(t - 3 * DAY); watch(app); watch(app); expect(guardNotice(app)).toEqual({ kind: 'clock', at: new Date(t).toISOString() }); expect(log(app, 'clock_back')).toHaveLength(1)
    vi.setSystemTime(t + 60_000); expect(guardNotice(app)).toBeNull(); watch(app); expect(app.setting('guard')).toEqual({}); expect(app.db.verify().ok).toBe(true)
    // Ging die Uhr vorher falsch, bestätigt man das einmal.
    vi.setSystemTime(t + 900 * DAY); app.saveContact({ ...partner }); vi.setSystemTime(t + DAY); watch(app); expect(guardNotice(app)).toMatchObject({ kind: 'clock' }); guardOk(app, 'clock'); watch(app); expect(guardNotice(app)).toBeNull()
  })
})
describe('Regelmäßige Prüfung', () => {
  it('läuft einmal in der Woche und hält das Ergebnis fest', async () => {
    vi.useFakeTimers({ toFake: ['Date'] }); const t = Date.UTC(2026, 9, 10, 12); vi.setSystemTime(t); const app = newApp(); expect(recordsState(app).check).toBeNull()
    expect(await checkAuto(app, 0)).toBe(true); expect(await checkAuto(app, 0)).toBe(false); expect(recordsState(app).check).toMatchObject({ ok: true, problems: [], at: new Date(t).toISOString() }); expect(log(app, 'verify')).toMatchObject([{ ok: true }])
    vi.setSystemTime(t + 6 * DAY); expect(await checkAuto(app, 0)).toBe(false); vi.setSystemTime(t + 7 * DAY); expect(await checkAuto(app, 0)).toBe(true)
    // Steht die letzte Prüfung in der Zukunft, stimmte die Uhr nicht.
    vi.setSystemTime(t); expect(await checkAuto(app, 0)).toBe(true); expect(await checkAuto(newApp({ setup: false }), 0)).toBe(false)
  })
  it('meldet einen Schaden, bis er behoben ist', async () => {
    const app = newApp(); tamper(app, 'DROP TRIGGER audit_locked_u; UPDATE audit SET detail = \'{"x":1}\' WHERE id = 1'); const [a, b] = await Promise.all([checkNow(app), checkNow(app)]); expect(a).toBe(b); expect(a).toMatchObject({ ok: false, problems: ['audit:1'] })
    expect(app.state().guard).toEqual({ kind: 'broken', at: a.at }); expect(log(app, 'verify')).toMatchObject([{ ok: false, problems: ['audit:1'] }])
  })
  it('verwirft das Ergebnis, wenn währenddessen eine Sicherung eingespielt wurde', async () => {
    const app = newApp(), f = join(tempDir(), 'a.nrbackup'); for (let i = 0; i < 600; i++) app.db.audit('test', 'x', i); app.backup(f); const run = checkAuto(app, 5); app.restore(f); expect(await run).toBe(false); expect(recordsState(app).check).toBeNull()
  })
})
describe('Übersicht', () => {
  it('nennt Sicherung, offene Monate und Fassung', async () => {
    const app = newApp(); expect(recordsState(app)).toMatchObject({ guard: null, check: null, backup: { last: null, dir: null, cloud: null }, open: [], closed: null, procedure: { versions: [] } })
    app.setSetting('cloud', { provider: 'x', lastOk: '2026-10-01T00:00:00Z' }); app.savePrefs({ backupDir: 'D:\\S' }); closeMonth(app, '2026-01'); expect(recordsState(app)).toMatchObject({ backup: { dir: 'D:\\S', cloud: { last: '2026-10-01T00:00:00Z' } }, closed: '2026-01' }); expect(company.name).toBeTruthy()
  })
})
