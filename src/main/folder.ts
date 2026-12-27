/**
 * Wo die Daten liegen. Das eingerichtete Programm nutzt %APPDATA%\Neu-Rechnung. Ein Programm aus dem Microsoft Store kann dort nichts dauerhaft ablegen:
 * Windows leitet seine Dateien um und löscht sie beim Deinstallieren. Die Store-Version nutzt deshalb einen Ordner im Benutzerordner und übernimmt beim ersten
 * Start die Daten der bisherigen Version. Von da an arbeiten beide mit diesem Ordner. So gibt es nie zwei Bestände mit denselben Rechnungsnummern.
 */
import { createHash } from 'node:crypto'
import { closeSync, cpSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const NAME = 'Neu-Rechnung', DATA = 'Daten', PROGRAM = 'Programm', DB = 'neu-rechnung.db', MARK = 'ordner.json'
/** Schlüssel für die gespeicherten Passwörter, Größe des Fensters, Schalter für Updates. Der Rest von Chromium entsteht neu. */
const KEEP = ['Local State', 'fenster.json', 'update.json']

/** Die bisherige Version läuft gerade. Ihre Daten ließen sich nur halb kopieren. */
export class InUse extends Error {}
export interface Place { /** Ordner für Chromium und Fenstergröße */ program: string; data: string; /** Mit der bisherigen Version wurde nach dem Umzug noch gearbeitet. Wird nur einmal gemeldet. */ late: boolean }

const parts = (dir: string): string[] => readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((x) => !x.endsWith('.db-shm') && statSync(join(dir, x)).isFile()).sort()
/** Letzte Änderung an einer der Datenbanken, oder null ohne Datenbank */
function changed(data: string): number | null {
  if (!existsSync(join(data, DB))) return null
  const firms = join(data, 'Firmen'), dirs = [data, ...(existsSync(firms) ? readdirSync(firms).map((x) => join(firms, x)) : [])]
  return Math.max(...dirs.flatMap((d) => [DB, `${DB}-wal`].map((f) => statSync(join(d, f), { throwIfNoEntry: false })?.mtimeMs ?? 0)))
}
/** Chromium hält diese Datei offen, solange das Programm läuft. */
function running(program: string): boolean {
  const f = join(program, 'lockfile')
  if (!existsSync(f)) return false
  try { closeSync(openSync(f, 'r+')); return false } catch { return true }
}
/** Der Eintrag nennt seinen eigenen Ordner. Eine von Hand angelegte Kopie gilt deshalb nicht als Datenordner. */
interface Mark { ordner: string; stand: number | null }
function mark(dir: string): Mark | undefined {
  try { const m = JSON.parse(readFileSync(join(dir, PROGRAM, MARK), 'utf8')) as Mark; return m.ordner.toLowerCase() === dir.toLowerCase() ? m : undefined } catch { return undefined }
}
const write = (at: string, m: Mark) => { mkdirSync(join(at, PROGRAM), { recursive: true }); mkdirSync(join(at, DATA), { recursive: true }); const f = join(at, PROGRAM, MARK); writeFileSync(`${f}.tmp`, JSON.stringify(m)); renameSync(`${f}.tmp`, f) }

/** Kopiert in einen Zwischenordner, vergleicht und benennt erst dann um. Die bisherigen Daten bleiben, wie sie sind. */
function move(old: string, dir: string, stand: number): void {
  if (running(old)) throw new InUse('in use')
  const tmp = `${dir}.neu`, from = join(old, DATA), to = join(tmp, DATA)
  rmSync(tmp, { recursive: true, force: true })
  try {
    cpSync(from, to, { recursive: true, preserveTimestamps: true, filter: (x) => !x.endsWith('.db-shm') })
    write(tmp, { ordner: dir, stand })
    for (const f of KEEP) if (existsSync(join(old, f))) cpSync(join(old, f), join(tmp, PROGRAM, f))
    const list = parts(from), sum = (f: string) => createHash('sha256').update(readFileSync(f)).digest('hex')
    const same = list.join('\n') === parts(to).join('\n') && list.every((f) => statSync(join(from, f)).size === statSync(join(to, f)).size && (!/\.db(-wal)?$/.test(f) || sum(join(from, f)) === sum(join(to, f))))
    if (!same || running(old) || changed(from) !== stand) throw new InUse('changed while copying')
    if (existsSync(dir)) rmdirSync(dir)
    renameSync(tmp, dir)
  } catch (e) { rmSync(tmp, { recursive: true, force: true }); throw e }
}

/** `old` ist der Ordner des eingerichteten Programms, `store` die Version aus dem Microsoft Store. */
export function place(o: { home: string; old: string; store: boolean }): Place {
  const dirs = ['', ' 2', ' 3', ' 4', ' 5'].map((x) => join(o.home, NAME + x)), at = (dir: string, late = false): Place => ({ program: join(dir, PROGRAM), data: join(dir, DATA), late })
  const used = dirs.find(mark), before = changed(join(o.old, DATA))
  if (used) {
    const m = mark(used)!, late = before !== null && before > (m.stand ?? 0)
    if (late) write(used, { ordner: used, stand: before })
    return at(used, late)
  }
  if (!o.store) return { program: o.old, data: join(o.old, DATA), late: false }
  // Ohne Eintrag, aber mit Daten: zum Beispiel nach einem Umzug auf einen neuen Rechner. Eine ältere Kopie zählt nicht.
  const own = dirs.find((d) => { const x = changed(join(d, DATA)); return x !== null && (before === null || x >= before) })
  if (own) { write(own, { ordner: own, stand: before }); return at(own) }
  const free = dirs.find((d) => !existsSync(d) || !readdirSync(d).length)
  if (!free) throw new Error(`${dirs[0]} ist belegt.`)
  if (before === null) write(free, { ordner: free, stand: null }); else move(o.old, free, before)
  return at(free)
}
