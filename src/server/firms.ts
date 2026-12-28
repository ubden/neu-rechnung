/** Alle Firmen einer Installation. Welche davon gerade gemeint ist, hängt an der Anfrage und nicht wie am Rechner am Programm. */
import { AsyncLocalStorage } from 'node:async_hooks'
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import type { Company } from '../core/types.ts'
import { AppError } from '../core/errors.ts'
import type { Raw } from '../db/db.ts'
import { createApi, type Api, type Host, type Hub } from '../service/api.ts'
import { App, type AppOptions, type Heavy } from '../service/app.ts'
import type { Me } from '../service/rights.ts'
import type { Person } from '../service/types.ts'
import type { Kept, Files } from './files.ts'
import type { Session, Staff, User } from './staff.ts'

/** Alles, was zu einer Anfrage gehört. Hintergrundarbeiten haben keine Person. */
export interface Ctx { user: User; session: Session; me: Me; /** Hochgeladene Dateien dieser Anfrage */ picked: string[]; /** Dateien, die der Browser danach abholt */ out: { file: Kept; print: boolean }[] }
export const context = new AsyncLocalStorage<Ctx>()
const cur = (): Ctx => { const c = context.getStore(); if (!c) throw new Error('no request'); return c }

/** Was am Rechner Dateidialoge, Drucker und Ordner sind, erledigt hier der Browser. */
export const webHost = (files: Files): Host => ({
  saveFile: async (name, bytes) => { cur().out.push({ file: files.put(cur().session.hash, name, bytes), print: false }); return name },
  pickSave: async (name) => { const f = files.reserve(cur().session.hash, name); cur().out.push({ file: f, print: false }); return f.path },
  giveFile: (name, path) => { cur().out.push({ file: files.adopt(cur().session.hash, name, path), print: false }); return name },
  pickOpen: async () => cur().picked,
  pickDir: async () => null,
  openExternal: async () => undefined, showFolder: async () => undefined, printers: async () => [], raw: async () => undefined,
  print: async (bytes) => { cur().out.push({ file: files.put(cur().session.hash, 'Neu-Rechnung.pdf', bytes), print: true }); return true },
})

export type FirmOptions = Omit<AppOptions, 'dataDir' | 'tag' | 'actor' | 'user' | 'database' | 'backupDir' | 'without' | 'syncFolders' | 'heavy'>
/** Wo die Daten einer Firma liegen und wer lange Arbeiten daran erledigt */
export interface FirmPlace { server?: AppOptions['server']; raw?(firm: string): Raw & { drop?(): void }; heavy?(firm: string, dataDir: string): Heavy | undefined }
export class Firms {
  private open = new Map<string, { app: App; api: Api }>()
  private dataDir: string; private opt: FirmOptions; private staff: Staff; private host: Host; private at: FirmPlace
  constructor(dataDir: string, opt: FirmOptions, staff: Staff, host: Host, at: FirmPlace = {}) { this.dataDir = dataDir; this.opt = opt; this.staff = staff; this.host = host; this.at = at }
  dir(id: string): string { return join(this.dataDir, 'firmen', id) }
  backups(id: string): string { return join(this.dataDir, 'sicherungen', id) }

  load(id: string): { app: App; api: Api } {
    let x = this.open.get(id); if (x) return x
    if (!this.staff.firms().some((f) => f.id === id)) throw new AppError('not_found')
    for (const d of [this.dir(id), this.backups(id)]) mkdirSync(d, { recursive: true })
    // Was ein Absturz halb fertig liegen ließ, braucht niemand mehr.
    for (const d of [this.backups(id), join(this.dir(id), 'backups')]) if (existsSync(d)) for (const f of readdirSync(d)) if (f.endsWith('.tmp')) rmSync(join(d, f), { force: true })
    const { raw, heavy, server } = this.at, app = new App({
      ...this.opt, dataDir: this.dir(id), tag: id, backupDir: this.backups(id), without: ['till'], syncFolders: () => [], heavy: heavy?.(id, this.dir(id)),
      actor: () => { const u = context.getStore()?.user; return u ? `${u.name} (${u.login})` : 'Automatik' },
      user: () => { const u = context.getStore()?.user; return u ? { id: u.id, name: u.name } : null },
      server: server ?? { database: 'SQLite', split: false }, people: () => this.people(id),
      ...(raw ? { database: () => raw(id) } : {}),
    })
    x = { app, api: createApi(app, this.host, this.hub) }; this.open.set(id, x); return x
  }
  /** Wer mit der Firma arbeitet. Eine Prüfung ist nur zu Gast und zählt nicht dazu. */
  private people(id: string): Person[] {
    const own = this.staff.roles()
    return this.staff.inFirm(id).filter((m) => m.role !== 'auditor' && this.staff.access(m.userId, id)).map((m) => ({ m, u: this.staff.user(m.userId) })).filter(({ u }) => !u.off)
      .map(({ m, u }) => { const r = own.find((x) => x.id === m.role); return { name: `${u.name} (${u.login})`, role: r?.name ?? m.role, ...(r ? { rights: r.rights } : {}) } }).sort((a, b) => a.name.localeCompare(b.name, 'de'))
  }
  /** Firmenwechsel der angemeldeten Person */
  private hub: Hub = {
    list: () => { const { user, session } = cur(), mine = new Set(this.staff.members(user.id).filter((m) => this.staff.access(user.id, m.firm)).map((m) => m.firm)); return this.staff.firms().filter((f) => mine.has(f.id)).map((f) => ({ ...f, active: f.id === session.firm })) },
    add: () => {
      const { user, session } = cur(); if (!user.admin) throw new AppError('no_right')
      // Eine angefangene Firma ohne Angaben wird weiterverwendet.
      const empty = this.hub.list().find((f) => !this.load(f.id).app.setting('company'))
      this.staff.setFirm(session.hash, empty?.id ?? this.create(user))
    },
    select: (id) => { const { user, session } = cur(); if (!this.staff.access(user.id, id)) throw new AppError('not_found'); this.staff.setFirm(session.hash, id) },
    discard: () => {
      const { user, session } = cur(), id = session.firm; if (!user.admin || !id) throw new AppError('no_right')
      const o = this.load(id); if (o.app.setting('company') || this.hub.list().length < 2) throw new AppError('locked')
      this.remove(id); this.staff.setFirm(session.hash, this.hub.list().find((f) => f.id !== id)?.id ?? null)
    },
  }
  /** Neue Firma mit der Sprache und dem Aussehen, das die Person gerade nutzt */
  create(user: User): string { const id = this.staff.firmAdd(user.id), { uiLanguage, theme } = user.prefs; this.load(id).app.savePrefs({ ...(uiLanguage ? { uiLanguage } : {}), ...(theme ? { theme } : {}) }); return id }
  /** Nur für Firmen, in denen noch gar nichts steht */
  private remove(id: string): void {
    const { app } = this.load(id), raw = app.db.raw as Raw & { drop?(): void }
    if (raw.drop) raw.drop(); else app.close()
    this.open.delete(id); this.staff.firmDrop(id); rmSync(this.dir(id), { recursive: true, force: true }); rmSync(this.backups(id), { recursive: true, force: true })
  }
  /** Der Name steht auch in der Verwaltung, damit die Auswahl nicht jede Firma öffnen muss. */
  keepName(id: string): void { const n = this.load(id).app.setting<Company>('company')?.name; if (n) this.staff.firmName(id, n) }
  all(): { id: string; app: App }[] { return this.staff.firms().map(({ id }) => ({ id, app: this.load(id).app })) }
  close(): void { for (const { app } of this.open.values()) try { app.close() } catch { /* schon geschlossen */ } this.open.clear() }
}
