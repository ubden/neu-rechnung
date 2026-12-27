import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, test } from 'vitest'
import { InUse, place } from '../src/main/folder.ts'

/** Ein Rechner mit dem eingerichteten Programm: eine Firma, eine zweite Firma und eine Sicherung */
function pc(data = true) {
  const root = mkdtempSync(join(tmpdir(), 'nr-ordner-')), home = join(root, 'home'), old = join(root, 'AppData', 'Neu-Rechnung')
  mkdirSync(home); mkdirSync(old, { recursive: true }); writeFileSync(join(old, 'Local State'), '{"os_crypt":1}'); mkdirSync(join(old, 'Cache')); writeFileSync(join(old, 'Cache', 'x'), 'x')
  if (data) { db(join(old, 'Daten'), 'eins'); db(join(old, 'Daten', 'Firmen', '0a1b2c3d'), 'zwei'); mkdirSync(join(old, 'Daten', 'backups')); writeFileSync(join(old, 'Daten', 'backups', 'a.nrbackup'), 'sicher') }
  return { home, old, main: join(home, 'Neu-Rechnung'), store: () => place({ home, old, store: true }), setup: () => place({ home, old, store: false }) }
}
function db(dir: string, name: string) { mkdirSync(dir, { recursive: true }); const d = new DatabaseSync(join(dir, 'neu-rechnung.db')); d.exec(`PRAGMA journal_mode = WAL; CREATE TABLE t (x); INSERT INTO t VALUES ('${name}')`); d.close() }
const read = (dir: string) => { const d = new DatabaseSync(join(dir, 'neu-rechnung.db'), { readOnly: true }); try { return d.prepare('SELECT x FROM t').all().map((r) => r.x) } finally { d.close() } }
const later = (dir: string, by = 60_000) => { const f = join(dir, 'neu-rechnung.db'), t = new Date(statSync(f).mtimeMs + by); utimesSync(f, t, t) }
const all = (dir: string) => (readdirSync(dir, { recursive: true, encoding: 'utf8' })).sort().map((x) => { const s = statSync(join(dir, x)); return `${x} ${s.isFile() ? `${s.size} ${s.mtimeMs}` : ''}` })

test('Das eingerichtete Programm bleibt in seinem Ordner', () => {
  const p = pc(); expect(p.setup()).toEqual({ program: p.old, data: join(p.old, 'Daten'), late: false }); expect(readdirSync(p.home)).toEqual([])
})
test('Die Store-Version beginnt ohne Vorgänger mit einem leeren Ordner', () => {
  const p = pc(false), x = p.store(); expect(x).toEqual({ program: join(p.main, 'Programm'), data: join(p.main, 'Daten'), late: false }); expect(readdirSync(x.data)).toEqual([]); expect(p.store()).toEqual(x)
  // Wird später das eingerichtete Programm installiert, arbeitet es mit denselben Daten.
  expect(p.setup()).toEqual(x)
})
test('Die Store-Version übernimmt alle Firmen, Sicherungen und den Schlüssel, die alten Daten bleiben unberührt', () => {
  const p = pc(), before = all(p.old), x = p.store()
  expect(read(x.data)).toEqual(['eins']); expect(read(join(x.data, 'Firmen', '0a1b2c3d'))).toEqual(['zwei']); expect(readFileSync(join(x.data, 'backups', 'a.nrbackup'), 'utf8')).toBe('sicher')
  expect(readFileSync(join(x.program, 'Local State'), 'utf8')).toContain('os_crypt'); expect(existsSync(join(x.program, 'Cache'))).toBe(false)
  expect(all(p.old)).toEqual(before); expect(readdirSync(p.home)).toEqual(['Neu-Rechnung'])
  // Beide Versionen arbeiten ab jetzt mit demselben Bestand.
  expect(p.setup()).toEqual(x); expect(p.store()).toEqual(x)
})
test('Noch nicht übertragene Änderungen aus dem Schreibprotokoll gehen mit', () => {
  const p = pc(), d = new DatabaseSync(join(p.old, 'Daten', 'neu-rechnung.db')); d.exec("PRAGMA wal_autocheckpoint = 0; INSERT INTO t VALUES ('neu')")
  // So sieht der Ordner nach einem Absturz aus: Die Änderung steht nur im Protokoll.
  const crashed = pc(false); cpSync(join(p.old, 'Daten'), join(crashed.old, 'Daten'), { recursive: true, filter: (x) => !x.endsWith('-shm') }); d.close()
  expect(statSync(join(crashed.old, 'Daten', 'neu-rechnung.db-wal')).size).toBeGreaterThan(0); expect(read(crashed.store().data)).toEqual(['eins', 'neu'])
})
test('Läuft die bisherige Version noch, wird nichts kopiert', () => {
  const p = pc(); const lock = join(p.old, 'lockfile'); writeFileSync(lock, ''); chmodSync(lock, 0o444); expect(() => p.store()).toThrow(InUse); expect(readdirSync(p.home)).toEqual([])
  chmodSync(lock, 0o666); rmSync(lock); expect(read(p.store().data)).toEqual(['eins'])
})
test('Eine abgebrochene Übernahme beginnt von vorn', () => {
  const p = pc(); mkdirSync(join(p.home, 'Neu-Rechnung.neu', 'Daten'), { recursive: true }); writeFileSync(join(p.home, 'Neu-Rechnung.neu', 'Daten', 'halb'), 'x')
  const x = p.store(); expect(read(x.data)).toEqual(['eins']); expect(existsSync(join(x.data, 'halb'))).toBe(false); expect(readdirSync(p.home)).toEqual(['Neu-Rechnung'])
})
test('Wurde danach noch mit der bisherigen Version gearbeitet, kommt genau ein Hinweis', () => {
  const p = pc(); expect(p.store().late).toBe(false); later(join(p.old, 'Daten')); expect(p.store().late).toBe(true); expect(p.store().late).toBe(false)
  later(join(p.old, 'Daten', 'Firmen', '0a1b2c3d'), 120_000); expect(p.store().late).toBe(true)
})
test('Eine von Hand angelegte Kopie wird nicht zum Datenordner', () => {
  const p = pc(); cpSync(p.old, p.main, { recursive: true, preserveTimestamps: true }); later(join(p.old, 'Daten')); expect(p.setup().program).toBe(p.old)
  const copy = all(p.main), x = p.store(); expect(x.data).toBe(join(p.home, 'Neu-Rechnung 2', 'Daten')); expect(all(p.main)).toEqual(copy); expect(p.setup()).toEqual(x)
  // Auch die Kopie eines echten Datenordners zählt nicht, weil der Eintrag darin einen anderen Ordner nennt.
  const q = pc(false); cpSync(join(p.home, 'Neu-Rechnung 2'), q.main, { recursive: true }); expect(q.setup().program).toBe(q.old)
})
test('Nach einem Umzug auf einen neuen Rechner findet die Store-Version die mitgenommenen Daten', () => {
  const p = pc(), q = pc(false); cpSync(join(p.store().data, '..'), q.main, { recursive: true, preserveTimestamps: true }); const x = q.store(); expect(x.data).toBe(join(q.main, 'Daten')); expect(read(x.data)).toEqual(['eins']); expect(q.setup()).toEqual(x)
})
test('Ein fremder Ordner mit demselben Namen bleibt, wie er ist', () => {
  const p = pc(); mkdirSync(p.main); writeFileSync(join(p.main, 'Brief.docx'), 'x'); expect(p.store().data).toBe(join(p.home, 'Neu-Rechnung 2', 'Daten')); expect(readdirSync(p.main)).toEqual(['Brief.docx'])
})
