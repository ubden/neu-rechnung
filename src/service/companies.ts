import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Company } from '../core/types.ts'
import { AppError } from '../core/errors.ts'
import { createApi, type Api, type Host } from './api.ts'
import { App, type AppOptions } from './app.ts'
import type { CompanyInfo } from './types.ts'

const MAIN = 'haupt', ID = /^[0-9a-f]{8}$/
interface Store { active: string; names: Record<string, string> }

/**
 * Mehrere Firmen in einem Programm. Jede hat ihren eigenen Ordner mit eigener Datenbank, eigenen Nummernkreisen und eigener Sicherung.
 * Die erste liegt direkt im Datenordner, damit bestehende Daten bleiben, wo sie sind.
 */
export class Companies {
  private open = new Map<string, { app: App; api: Api }>()
  private store: Store
  private opt: AppOptions
  private host: Host
  constructor(opt: AppOptions, host: Host) {
    this.opt = opt; this.host = host
    let s: Partial<Store> = {}
    try { s = JSON.parse(readFileSync(this.file, 'utf8')) as Partial<Store> } catch { /* erste Firma oder beschädigte Datei: Die Ordner selbst zählen. */ }
    this.store = { active: s.active && this.ids().includes(s.active) ? s.active : MAIN, names: s.names && typeof s.names === 'object' ? s.names : {} }
    this.load(this.store.active)
  }
  private get file(): string { return join(this.opt.dataDir, 'firmen.json') }
  private dir(id: string): string { return id === MAIN ? this.opt.dataDir : join(this.opt.dataDir, 'Firmen', id) }
  private ids(): string[] {
    const d = join(this.opt.dataDir, 'Firmen')
    return [MAIN, ...(existsSync(d) ? readdirSync(d).filter((x) => ID.test(x) && existsSync(join(d, x, 'neu-rechnung.db'))) : [])]
  }
  private save(): void { mkdirSync(this.opt.dataDir, { recursive: true }); const tmp = `${this.file}.tmp`; writeFileSync(tmp, JSON.stringify(this.store, null, 2)); renameSync(tmp, this.file) }
  private load(id: string): { app: App; api: Api } {
    let x = this.open.get(id)
    if (!x) { const app = new App({ ...this.opt, dataDir: this.dir(id), ...(id === MAIN ? {} : { tag: id }) }); x = { app, api: createApi(app, this.host, this) }; this.open.set(id, x) }
    return x
  }
  get app(): App { return this.load(this.store.active).app }
  get api(): Api { return this.load(this.store.active).api }
  /** Alle Firmen, auch die gerade nicht geöffneten, zum Beispiel für die tägliche Sicherung */
  all(): App[] { return this.ids().map((id) => this.load(id).app) }

  list(): CompanyInfo[] {
    let changed = false
    const out = this.ids().map((id) => {
      const o = this.open.get(id), name = (o ? o.app.setting<Company>('company')?.name : this.store.names[id]) ?? ''
      if (o && name && this.store.names[id] !== name) { this.store.names[id] = name; changed = true }
      return { id, name, active: id === this.store.active }
    })
    if (changed && out.length > 1) this.save()
    return out
  }
  /** Legt eine weitere Firma an und öffnet sie. Sprache und Aussehen übernimmt sie von der aktuellen. */
  add(): void {
    const { uiLanguage, theme } = this.app.prefs(), empty = this.ids().find((id) => id !== MAIN && !this.load(id).app.setting('company'))
    const id = empty ?? randomBytes(4).toString('hex')
    this.load(id).app.savePrefs({ uiLanguage, theme })
    this.store.active = id; this.save()
  }
  select(id: string): void { if (!this.ids().includes(id)) throw new AppError('not_found'); this.load(id); this.store.active = id; this.save() }
  /** Bricht die Einrichtung einer neuen Firma ab. Gelöscht wird nur, was noch gar keine Firmendaten hat. */
  discard(): void {
    const id = this.store.active, o = this.load(id)
    if (id === MAIN || o.app.setting('company')) throw new AppError('locked')
    o.app.close(); this.open.delete(id); rmSync(this.dir(id), { recursive: true, force: true }); delete this.store.names[id]
    this.store.active = MAIN; this.save()
  }
  close(): void { for (const { app } of this.open.values()) try { app.close() } catch { /* schon geschlossen */ } this.open.clear() }
}
