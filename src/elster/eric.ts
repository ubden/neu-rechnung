/** Findet und prüft den ERiC-Ordner und startet für jeden Auftrag einen eigenen Prozess mit eigenem, danach gelöschtem Arbeitsordner. */
import { execFile, fork } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { EricAnswer } from '../core/elster.ts'
import { AppError } from '../core/errors.ts'
import { CERT, PDF, type EricJob } from './job.ts'

/** Laufender Prozess. Electron und Node starten ihn verschieden. */
export interface Proc { send(m: unknown): void; hear(fn: (m: unknown) => void): void; gone(fn: () => void): void; kill(): void }
export type StartProc = (work: string) => Proc
export interface EricFound { /** Pfad der Bibliothek */ lib: string; /** Prüfsumme. Ändert sich die Datei, prüft das Programm neu. */ sha: string; /** Jahre, für die der Ordner Voranmeldungen kennt */ years: number[]; /** Wer die Bibliothek signiert hat, soweit das Betriebssystem das prüfen kann */ signer: string | null }
export interface EricDone { answer: EricAnswer; pdf?: Uint8Array }
export interface EricHost {
  /** Vom Betreiber des Servers vorgegebener Ordner. Über das Netz wählt ihn niemand. */
  folder?: string
  /** ERiC gibt es für diesen Rechner */
  can: boolean
  look(dir: string): Promise<EricFound>
  /** `sending` läuft, bevor etwas hinausgeht. Danach gilt ein Abbruch als ungeklärt (`eric_lost`), vorher als nicht gesendet (`elster_crash`). */
  run(found: Pick<EricFound, 'lib' | 'sha'>, job: EricJob, o?: { cert?: Uint8Array; sending?: () => void }): Promise<EricDone>
}

const NAME = process.platform === 'win32' ? /^ericapi\.dll$/i : process.platform === 'darwin' ? /^libericapi\.dylib$/ : /^libericapi\.so$/
/** Für Linux auf ARM-Prozessoren und Windows auf ARM gibt es ERiC nicht. */
export const ericHere = (): boolean => `${process.platform}-${process.arch}` === 'darwin-arm64' || (['win32', 'darwin', 'linux'].includes(process.platform) && process.arch === 'x64')
const LIMIT = { probe: 180_000, check: 180_000, send: 300_000 }, PREFIX = 'neu-rechnung-eric-'

/** Ordner und Dateien bis zu einer Tiefe, ohne in riesigen Ordnern hängen zu bleiben */
function* walk(dir: string, depth: number, left = { n: 20_000 }): Generator<{ dir: string; name: string }> {
  let list; try { list = readdirSync(dir, { withFileTypes: true }) } catch { return }
  for (const f of list) if (f.isFile()) { if (left.n-- <= 0) return; yield { dir, name: f.name } }
  if (depth > 0) for (const f of list) if (f.isDirectory() && !f.name.startsWith('.') && f.name !== 'node_modules') yield* walk(join(dir, f.name), depth - 1, left)
}
const hash = (file: string): Promise<string> => new Promise((ok, bad) => { const h = createHash('sha256'), s = createReadStream(file); s.on('data', (d) => h.update(d)); s.once('error', bad); s.once('end', () => ok(h.digest('hex'))) })
/** Aus PowerShell 7 heraus gestartet erbt das Programm dessen Modulpfad. Windows PowerShell scheitert daran und prüfte dann gar nichts. */
const plainEnv = (): NodeJS.ProcessEnv => Object.fromEntries(Object.entries(process.env).filter(([k]) => k.toLowerCase() !== 'psmodulepath'))
/** Windows prüft die Signatur selbst. Eine veränderte Datei fällt so auf, eine unsignierte sagt nichts aus. */
const signer = (file: string): Promise<string | null> => (process.platform !== 'win32' ? Promise.resolve(null) : new Promise((ok, bad) => {
  const script = '[Console]::OutputEncoding = [Text.Encoding]::UTF8; $s = Get-AuthenticodeSignature -LiteralPath $env:NR_FILE; "$($s.Status)|$($s.SignerCertificate.Subject)"'
  execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { env: { ...plainEnv(), NR_FILE: file }, windowsHide: true, timeout: 30_000 }, (e, out) => {
    const [status, subject = ''] = String(out ?? '').trim().split('|')
    if (status === 'HashMismatch') bad(new AppError('eric_sign'))
    else ok(!e && status === 'Valid' ? (/CN="?([^",]+)/.exec(subject)?.[1] ?? subject).trim() || null : null)
  })
}))
async function look(dir: string, who: (file: string) => Promise<string | null>): Promise<EricFound> {
  const hits: string[] = []; let packed = false
  for (const f of walk(dir, 5)) { if (NAME.test(f.name)) hits.push(join(f.dir, f.name)); else if (/^ERiC-.*\.(jar|zip)$/i.test(f.name)) packed = true }
  if (!hits.length) throw new AppError(packed ? 'eric_packed' : 'eric_none')
  // Liegen mehrere Versionen nebeneinander, gilt die neueste. Die Nummer steht im Pfad.
  const order = (p: string) => (/ERiC-(\d+(?:\.\d+)*)/i.exec(p)?.[1] ?? '0').split('.').map((n) => n.padStart(6, '0')).join('.'), lib = hits.sort((a, b) => order(b).localeCompare(order(a)))[0]
  const years = new Set<number>(); for (const f of walk(join(lib, '..'), 3)) { const y = /^(?:lib)?checkUStVA_(\d{4})\.(?:dll|so|dylib)$/i.exec(f.name)?.[1]; if (y) years.add(Number(y)) }
  if (!years.size) throw new AppError('eric_ustva')
  return { lib, sha: await hash(lib), years: [...years].sort((a, b) => a - b), signer: await who(lib) }
}
/** Was ein Absturz liegen ließ */
function sweep(): void { try { for (const n of readdirSync(tmpdir())) if (n.startsWith(PREFIX)) { const p = join(tmpdir(), n); if (Date.now() - statSync(p).mtimeMs > 3600_000) rmSync(p, { recursive: true, force: true }) } } catch { /* beim nächsten Mal */ } }

export function ericHost(start: StartProc, o: { folder?: string; /** Nur für Tests */ can?: boolean; signer?: typeof signer; limit?: Partial<typeof LIMIT> } = {}): EricHost {
  const limit = { ...LIMIT, ...o.limit }
  return {
    ...(o.folder ? { folder: o.folder } : {}), can: o.can ?? ericHere(), look: (dir) => look(dir, o.signer ?? signer),
    async run(found, job, x = {}) {
      if (!existsSync(found.lib)) throw new AppError('eric_none')
      if (await hash(found.lib) !== found.sha) throw new AppError('eric_changed')
      sweep()
      const work = mkdtempSync(join(tmpdir(), PREFIX)); let p: Proc | undefined, sent = false, finished = false, away = Promise.resolve()
      try {
        if (x.cert) writeFileSync(join(work, CERT), x.cert, { mode: 0o600 })
        const answer = await new Promise<EricAnswer>((ok, bad) => {
          const lost = (detail?: string) => bad(new AppError(sent ? 'eric_lost' : 'elster_crash', detail)), timer = setTimeout(() => lost('Zeitüberschreitung'), limit[job.do])
          const end = (fn: () => void) => { clearTimeout(timer); fn() }
          try { p = start(work) } catch (e) { end(() => bad(new AppError('elster_crash', (e as Error).message))); return }
          const q = p; away = new Promise((done) => { q.gone(() => { done(); end(lost) }) })
          q.hear((m) => {
            if (m === 'ready') q.send({ lib: found.lib, job })
            else if (m === 'sending') {
              // Erst wenn feststeht, dass gesendet wird, darf ERiC die Verbindung aufbauen.
              try { x.sending?.() } catch (e) { end(() => bad(e as Error)); return }
              sent = true; q.send('go')
            } else if (m && typeof m === 'object' && 'answer' in m) { finished = true; end(() => ok((m as { answer: EricAnswer }).answer)); q.send('end') }
            else if (m && typeof m === 'object' && 'broken' in m) end(() => { const b = m as { broken: string; late?: boolean }; if (b.late) lost(b.broken); else bad(new AppError('eric_load', b.broken)) })
          })
        })
        const file = join(work, PDF), pdf = job.do !== 'probe' && existsSync(file) ? new Uint8Array(readFileSync(file)) : undefined
        return { answer, ...(pdf && pdf.length > 4 && pdf[0] === 0x25 && pdf[1] === 0x50 ? { pdf } : {}) }
      } finally {
        const wait = (ms: number) => Promise.race([away, new Promise<void>((done) => { setTimeout(done, ms) })])
        // Erst darf ERiC selbst aufräumen.
        if (finished) await wait(3000)
        p?.kill(); await wait(5000)
        // Windows gibt Dateien manchmal erst kurz nach dem Ende frei.
        try { rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }) } catch { /* der nächste Lauf räumt auf */ }
      }
    },
  }
}
/** Umgebung des Prozesses: eigener Temp-Ordner, sonst nichts Persönliches */
export function ericEnv(work: string): Record<string, string> {
  const keep = ['PATH', 'Path', 'SystemRoot', 'SYSTEMROOT', 'windir', 'SystemDrive', 'LANG', 'LC_ALL', 'HOME', 'USERPROFILE', 'LD_LIBRARY_PATH', 'TZ']
  return { ...Object.fromEntries(keep.flatMap((k) => (process.env[k] === undefined ? [] : [[k, process.env[k]!]]))), TMP: work, TEMP: work, TMPDIR: work }
}
/** Startet den Prozess mit Node, etwa auf dem Server */
export const nodeProc = (file: string): StartProc => (work) => {
  const c = fork(file, [], { cwd: work, env: ericEnv(work), execArgv: ['--disable-warning=ExperimentalWarning'], stdio: ['ignore', 'ignore', 'ignore', 'ipc'], windowsHide: true })
  c.on('error', () => undefined)
  return { send: (m) => { if (c.connected) c.send(m as object, () => undefined) }, hear: (fn) => { c.on('message', fn) }, gone: (fn) => { let done = false; const f = () => { if (!done) { done = true; fn() } }; c.once('exit', f); c.once('error', f) }, kill: () => { c.kill('SIGKILL') } }
}
