/** Neue Versionen von GitHub: suchen, im Hintergrund laden, beim Beenden installieren. Kennt Electron nicht, damit sich alles testen lässt. */
import type { EventEmitter } from 'node:events'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { AppError } from '../core/errors.ts'
import type { UpdateState } from '../service/types.ts'

/** Der Teil von electron-updater, den wir brauchen */
export interface Engine extends EventEmitter {
  autoDownload: boolean
  autoInstallOnAppQuit: boolean
  checkForUpdates(): Promise<{ isUpdateAvailable: boolean; updateInfo: { version: string } } | null>
  downloadUpdate(): Promise<unknown>
  install?(silent: boolean, runAfter: boolean): boolean
}
export interface UpdateOptions {
  /** `auto` lädt und installiert, `notify` weist nur auf die neue Version hin, `store` und `none` suchen nicht */
  mode: UpdateState['mode']
  /** Darf das Programm nach der Installation von selbst wieder starten? */
  restart: boolean
  version: string
  /** Merkt sich den Schalter und die zuletzt gestartete Version */
  file: string
  engine: () => Promise<Engine>
  quit: () => void
  log: (e: unknown) => void
}
interface Saved { auto?: boolean; last?: string; checked?: string }
const OFFLINE = /ERR_(INTERNET_DISCONNECTED|NAME_NOT_RESOLVED|NETWORK_CHANGED|CONNECTION_\w+|ADDRESS_UNREACHABLE|TIMED_OUT|PROXY_CONNECTION_FAILED)|ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN/
const HOURS = 12

export class Updates {
  private o: UpdateOptions
  private saved: Saved = {}
  private engine?: Engine
  private running?: Promise<UpdateState>
  private now: Pick<UpdateState, 'state' | 'version' | 'percent' | 'error'> = { state: 'idle' }
  private from?: string
  private again = false
  constructor(o: UpdateOptions) {
    this.o = o
    try { const x: unknown = JSON.parse(readFileSync(o.file, 'utf8')); if (x && typeof x === 'object') this.saved = x as Saved } catch { /* erster Start */ }
    if (this.saved.last !== o.version) { this.from = this.saved.last; this.save({ last: o.version }) }
  }
  private save(x: Saved): void { this.saved = { ...this.saved, ...x }; try { writeFileSync(this.o.file, JSON.stringify(this.saved)) } catch (e) { this.o.log(e) } }
  private get auto(): boolean { return this.saved.auto !== false }
  private get searches(): boolean { return this.o.mode === 'auto' || this.o.mode === 'notify' }

  /** `updated` steht nur in der ersten Antwort nach einer Aktualisierung. */
  state(): UpdateState {
    const updated = !!this.from; this.from = undefined
    return { mode: this.o.mode, auto: this.auto, restart: this.o.restart, checked: this.saved.checked ?? null, updated, ...this.now }
  }
  /** Sieht kurz nach dem Start nach und danach zweimal am Tag. */
  start(delay = 20_000): void {
    if (!this.searches) return
    const tick = () => { if (this.auto) void this.check() }
    setTimeout(tick, delay).unref(); setInterval(tick, HOURS * 3_600_000).unref()
  }
  setAuto(on: boolean): UpdateState { this.save({ auto: on }); if (this.engine) this.engine.autoInstallOnAppQuit = this.installs; if (on) void this.check(); return this.state() }
  private get installs(): boolean { return this.o.mode === 'auto' && this.auto }

  private async get(): Promise<Engine> {
    if (!this.engine) {
      const e = await this.o.engine(); e.autoDownload = false; e.autoInstallOnAppQuit = this.installs
      e.on('download-progress', (p: { percent: number }) => { if (this.now.state === 'loading') this.now = { ...this.now, percent: Math.floor(p.percent) } })
      // Jeder Fehler kommt auch als abgelehnter Aufruf an. Ohne Empfänger würde das Ereignis das Programm beenden.
      e.on('error', () => undefined)
      this.engine = e
    }
    return this.engine
  }
  private once(f: () => Promise<void>): Promise<UpdateState> {
    this.running ??= f().catch((e: Error & { code?: string }) => {
      const text = `${e.code ?? ''} ${e.message}`, error = OFFLINE.test(text) ? 'update_offline' : /CHECKSUM|sha512/i.test(text) ? 'update_damaged' : 'update_failed'
      if (error !== 'update_offline') this.o.log(e)
      this.now = { state: 'error', error, version: this.now.version }
    }).then(() => { this.running = undefined; return this.state() })
    return this.running
  }
  /** Fertig geladen heißt fertig: Dann wird nicht noch einmal gesucht. */
  check(): Promise<UpdateState> {
    if (!this.searches || this.now.state === 'ready') return Promise.resolve(this.state())
    return this.once(async () => {
      this.now = { state: 'checking' }
      const e = await this.get(), r = await e.checkForUpdates()
      this.save({ checked: new Date().toISOString() })
      if (!r?.isUpdateAvailable) { this.now = { state: 'current' }; return }
      this.now = { state: 'available', version: r.updateInfo.version }
      if (this.installs) await this.fetch(e)
    })
  }
  private async fetch(e: Engine): Promise<void> { const { version } = this.now; this.now = { state: 'loading', version, percent: 0 }; await e.downloadUpdate(); this.now = { state: 'ready', version } }
  /** Lädt eine gefundene Version, wenn das nicht von selbst geschieht. */
  load(): Promise<UpdateState> {
    if (this.o.mode !== 'auto' || this.now.state !== 'available') return Promise.resolve(this.state())
    return this.once(async () => this.fetch(await this.get()))
  }
  /** Beendet das Programm auf dem üblichen Weg, damit offene Eingaben gesichert werden. Installiert wird erst danach. */
  install(): void {
    if (this.now.state !== 'ready') throw new AppError('update_failed')
    this.again = true; this.o.quit()
  }
  /** Beim Beenden aufrufen, wenn die Datenbank geschlossen ist. Ohne Wunsch nach Neustart installiert electron-updater selbst. */
  finish(): void { if (this.again) { this.again = false; this.engine?.install?.(true, this.o.restart) } }
}

/** Entfernt das Setup der Version, die schon läuft. Es bliebe sonst liegen und belegt über 100 MB. */
export function cleanUp(cache: string, version: string): boolean {
  const dir = join(cache, 'pending')
  try {
    const { fileName } = JSON.parse(readFileSync(join(dir, 'update-info.json'), 'utf8')) as { fileName?: string }
    if (!fileName?.includes(`-${version}`)) return false
    rmSync(dir, { recursive: true, force: true }); return true
  } catch { return false }
}
