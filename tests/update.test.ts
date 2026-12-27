import { EventEmitter } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, test } from 'vitest'
import { REPO } from '../src/core/about.ts'
import { Db, MIGRATIONS } from '../src/db/db.ts'
import { App, VERSION, type AppOptions } from '../src/service/app.ts'
import { cleanUp, Updates, type Engine, type UpdateOptions } from '../src/main/update.ts'

const dir = () => mkdtempSync(join(tmpdir(), 'nr-update-'))
class Fake extends EventEmitter implements Engine {
  autoDownload = true; autoInstallOnAppQuit = false; next: string | null = '0.3.0'; fail?: Error; hold?: Promise<void>; calls: string[] = []
  async checkForUpdates() { this.calls.push('check'); if (this.fail) { this.emit('error', this.fail); throw this.fail } return { isUpdateAvailable: !!this.next, updateInfo: { version: this.next ?? '0.2.0' } } }
  async downloadUpdate() { this.calls.push('load'); this.emit('download-progress', { percent: 41.7 }); await this.hold; if (this.fail) { this.emit('error', this.fail); throw this.fail } }
  install(silent: boolean, run: boolean) { this.calls.push(`install ${silent} ${run}`); return true }
}
const make = (o: Partial<UpdateOptions> = {}, fake = new Fake()) => { const logs: unknown[] = [], quits: number[] = [], u = new Updates({ mode: 'auto', restart: true, version: '0.2.0', file: join(dir(), 'update.json'), engine: async () => fake, quit: () => quits.push(1), log: (e) => logs.push(e), ...o }); return { u, fake, logs, quits } }

test('sucht, lädt und installiert erst nach dem Beenden', async () => {
  const { u, fake, quits } = make(); let go = () => {}; fake.hold = new Promise((r) => { go = r }); expect(u.state()).toMatchObject({ state: 'idle', mode: 'auto', auto: true, checked: null }); expect(() => u.install()).toThrow('update_failed')
  const run = u.check(); await new Promise((r) => setTimeout(r, 5)); expect(u.state()).toMatchObject({ state: 'loading', version: '0.3.0', percent: 41 }); void u.check(); go()
  expect(await run).toMatchObject({ state: 'ready', version: '0.3.0' }); expect(fake.calls).toEqual(['check', 'load']); expect(fake).toMatchObject({ autoDownload: false, autoInstallOnAppQuit: true })
  // Wer nur beendet, bekommt das Update ohne Neustart. Das übernimmt electron-updater.
  u.finish(); expect(fake.calls).toHaveLength(2); expect(quits).toEqual([])
  u.install(); expect(quits).toEqual([1]); expect(fake.calls).toHaveLength(2); u.finish(); u.finish(); expect(fake.calls.slice(2)).toEqual(['install true true'])
  await u.check(); expect(fake.calls.filter((x) => x === 'check')).toHaveLength(1)
})
test('mit eigenem Datenordner startet das Programm nicht von selbst neu', async () => { const { u, fake } = make({ restart: false }); await u.check(); expect(u.state().restart).toBe(false); u.install(); u.finish(); expect(fake.calls.at(-1)).toBe('install true false') })
test('neueste Version', async () => { const { u, fake } = make(); fake.next = null; expect(await u.check()).toMatchObject({ state: 'current' }); expect(u.state().checked).toMatch(/^\d{4}-/); expect(fake.calls).toEqual(['check']) })
test('ausgeschaltet: lädt nur auf Wunsch und merkt sich das', async () => {
  const file = join(dir(), 'update.json'), { u, fake } = make({ file }); u.setAuto(false); expect(await u.check()).toMatchObject({ state: 'available', version: '0.3.0', auto: false }); expect(fake).toMatchObject({ autoInstallOnAppQuit: false, calls: ['check'] })
  expect(await u.load()).toMatchObject({ state: 'ready' }); expect(make({ file }).u.state().auto).toBe(false); u.setAuto(true); expect(fake.autoInstallOnAppQuit).toBe(true)
})
test('ohne Einrichtung wird nur hingewiesen, nie geladen oder installiert', async () => {
  const { u, fake } = make({ mode: 'notify' }); expect(await u.check()).toMatchObject({ state: 'available', version: '0.3.0' }); await u.load(); expect(fake).toMatchObject({ calls: ['check'], autoInstallOnAppQuit: false }); expect(() => u.install()).toThrow('update_failed')
  const none = make({ mode: 'none' }); expect(await none.u.check()).toMatchObject({ state: 'idle' }); expect(none.fake.calls).toEqual([])
})
test('Fehler halten das Programm nicht auf', async () => {
  const at = async (message: string, code?: string) => { const x = make(); x.fake.fail = Object.assign(new Error(message), { code }); const s = await x.u.check(); return [s.state, s.error, x.logs.length] }
  expect(await at('net::ERR_INTERNET_DISCONNECTED')).toEqual(['error', 'update_offline', 0]); expect(await at('sha512 checksum mismatch', 'ERR_CHECKSUM_MISMATCH')).toEqual(['error', 'update_damaged', 1]); expect(await at('net::ERR_CERT_AUTHORITY_INVALID')).toEqual(['error', 'update_failed', 1])
  const { u, fake } = make(); fake.fail = new Error('net::ERR_NAME_NOT_RESOLVED'); await u.check(); fake.fail = undefined; expect(await u.check()).toMatchObject({ state: 'ready' })
})
test('meldet eine Aktualisierung genau einmal', () => {
  const file = join(dir(), 'update.json'); expect(make({ file }).u.state().updated).toBe(false); expect(make({ file }).u.state().updated).toBe(false)
  const { u } = make({ file, version: '0.3.0' }); expect(u.state().updated).toBe(true); expect(u.state().updated).toBe(false); expect(make({ file, version: '0.3.0' }).u.state().updated).toBe(false)
  writeFileSync(file, 'kaputt'); expect(make({ file }).u.state()).toMatchObject({ auto: true, updated: false })
})
test('räumt nur das Setup der laufenden Version weg', () => {
  const c = dir(), p = join(c, 'pending'); expect(cleanUp(c, '0.2.0')).toBe(false); mkdirSync(p); writeFileSync(join(p, 'update-info.json'), JSON.stringify({ fileName: 'Neu-Rechnung-Setup-0.3.0.exe' }))
  expect(cleanUp(c, '0.2.0')).toBe(false); expect(existsSync(p)).toBe(true); expect(cleanUp(c, '0.3.0')).toBe(true); expect(existsSync(p)).toBe(false)
})
test('Quelle der Updates ist das Projekt', () => { const [owner, repo] = REPO.split('/'); expect(readFileSync('electron-builder.yml', 'utf8')).toContain(`publish: { provider: github, owner: ${owner}, repo: ${repo} }`) })
test('vor jeder Umstellung der Datenbank bleibt der alte Stand 30 Tage liegen', () => {
  const d = dir(), file = join(d, 'neu-rechnung.db'), keep = join(d, 'Vor dem Update'), raw = new DatabaseSync(file), old = MIGRATIONS.length - 1, today = new Date().toISOString().slice(0, 10)
  for (const m of MIGRATIONS.slice(0, old)) raw.exec(m); raw.exec(`PRAGMA user_version = ${old}; INSERT INTO settings (key, value) VALUES ('x', '1')`); raw.close()
  new Db(file).raw.close(); expect(readdirSync(keep)).toEqual([`neu-rechnung-v${old}-${today}.db`]); const copy = new DatabaseSync(join(keep, readdirSync(keep)[0])); expect(copy.prepare('PRAGMA user_version').get()).toEqual({ user_version: old }); expect(copy.prepare("SELECT value FROM settings WHERE key = 'x'").get()).toEqual({ value: '1' }); copy.close()
  writeFileSync(join(keep, 'neu-rechnung-v3-2026-01-01.db'), ''); writeFileSync(join(keep, 'eigene.txt'), ''); new Db(file).raw.close(); expect(readdirSync(keep).sort()).toEqual(['eigene.txt', `neu-rechnung-v${old}-${today}.db`])
  const fresh = join(dir(), 'neu-rechnung.db'); new Db(fresh).raw.close(); expect(existsSync(join(fresh, '../Vor dem Update'))).toBe(false)
})
test('das Protokoll nennt jede eingesetzte Version einmal', () => {
  const d = dir(), log = (a: App) => a.db.all<{ detail: string }>("SELECT detail FROM audit WHERE action = 'version'").map((x) => JSON.parse(x.detail) as unknown)
  const open = () => new App({ dataDir: d } as AppOptions)
  let a = open(); expect(log(a)).toEqual([]); a.setSetting('company', { name: 'Probe' }); a.close(); a = open(); expect(log(a)).toEqual([{ from: null, to: VERSION }])
  a.setSetting('version', '0.1.9'); a.close(); a = open(); a.close(); a = open(); expect(log(a)).toEqual([{ from: null, to: VERSION }, { from: '0.1.9', to: VERSION }]); expect(a.db.verify().ok).toBe(true); a.close()
})
test('die Hinweise zur Version sind geschrieben', () => { expect(readFileSync('CHANGELOG.md', 'utf8')).toMatch(new RegExp(`^## ${VERSION.replaceAll('.', '\\.')} \\(\\d{4}-\\d\\d-\\d\\d\\)$`, 'm')) })
test('Die Version aus dem Microsoft Store sucht nicht bei GitHub', async () => { const { u, fake } = make({ mode: 'store' }); u.start(0); await new Promise((r) => setTimeout(r, 10)); expect(await u.check()).toMatchObject({ mode: 'store', state: 'idle', checked: null }); await u.load(); u.setAuto(true); expect(fake.calls).toEqual([]) })
