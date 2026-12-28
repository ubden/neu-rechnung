/** Setzt den Server aus seinen Teilen zusammen. Die Tests nutzen dieselbe Stelle wie das fertige Programm. */
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { Raw } from '../db/db.ts'
import { Bridge, PgRaw } from '../db/pg.ts'
import type { AppOptions } from '../service/app.ts'
import { createAdmin } from './admin.ts'
import { Files } from './files.ts'
import { Firms, webHost } from './firms.ts'
import { HeavyWork } from './heavy.ts'
import { Jobs } from './jobs.ts'
import { guarded } from './net.ts'
import { Staff } from './staff.ts'
import { keyFile, vault } from './vault.ts'
import { Web } from './web.ts'

export interface ServerOptions {
  dataDir: string; uiDir: string; fontsDir: string; validate: AppOptions['validate']
  /** Verbindung zu PostgreSQL. Ohne sie liegen die Daten als Dateien im Datenordner. */ database?: string | Bridge
  url?: string; proxy?: boolean; now?: () => number; fetch?: typeof fetch; /** ERiC aus dem Ordner, den der Betreiber vorgibt */ elster?: AppOptions['elster']; log?(text: string, e?: unknown): void
}
/** Verwaltung in einer eigenen Datei. Ein zweites Programm mit demselben Ordner kommt nicht hinein. */
function adminFile(path: string): Raw {
  const db = new DatabaseSync(path); db.exec('PRAGMA busy_timeout = 1000; PRAGMA locking_mode = EXCLUSIVE; PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON; PRAGMA secure_delete = ON; BEGIN IMMEDIATE; COMMIT')
  return db as Raw
}
export function openStaff(o: Pick<ServerOptions, 'dataDir' | 'now'>, bridge?: Bridge): Staff {
  mkdirSync(o.dataDir, { recursive: true })
  return new Staff(bridge ? new PgRaw(bridge, 'verwaltung') : adminFile(join(o.dataDir, 'verwaltung.db')), vault(keyFile(join(o.dataDir, 'schluessel.txt'))), o.now)
}
export function createServer(o: ServerOptions) {
  const log = o.log ?? ((text, e) => { console.error(new Date().toISOString(), text, e ?? '') })
  const bridge = typeof o.database === 'string' ? new Bridge(o.database, { lock: true }) : o.database, staff = openStaff(o, bridge)
  // Ohne eigenes Recht auf das Schema mit den Hilfsfunktionen ist es der eingeschränkte Benutzer.
  const split = !!bridge && !bridge.call({ sql: "SELECT CASE WHEN has_schema_privilege('nr', 'CREATE') THEN 1 ELSE 0 END", params: [], schema: 'public' }).rows?.[0]?.[0]
  const heavy = new HeavyWork(), schema = (id: string) => `firma_${id}`
  const files = new Files(join(o.dataDir, 'tmp')), firms = new Firms(o.dataDir, { fontsDir: o.fontsDir, validate: o.validate, secrets: vault(keyFile(join(o.dataDir, 'schluessel.txt'))), fetch: guarded(o.fetch) as AppOptions['fetch'], ...(o.elster ? { elster: o.elster } : {}) }, staff, webHost(files), {
    server: { database: bridge ? 'PostgreSQL' : 'SQLite', split },
    ...(bridge ? { raw: (id: string) => new PgRaw(bridge, schema(id)) } : {}),
    // Die eingebaute Testdatenbank lässt keine zweite Verbindung zu.
    heavy: (id, dataDir) => (bridge && !bridge.url ? undefined : heavy.of({ dataDir: resolve(dataDir), fontsDir: o.fontsDir, ...(bridge ? { url: bridge.url, schema: schema(id) } : {}) })),
  })
  const web = new Web({ staff, firms, files, admin: createAdmin(staff, firms), uiDir: o.uiDir, url: o.url, proxy: o.proxy, log }), jobs = new Jobs({ firms, files, changed: (id) => { web.changed(id) }, log, now: o.now })
  // Gleich beim Start öffnen: Eine Umstellung der Datenbank oder ein Schaden soll nicht erst beim ersten Klick auffallen.
  firms.all()
  return { staff, firms, files, web, jobs, bridge, close: async () => { await jobs.stop(); await web.close(); await heavy.close(); firms.close(); staff.close(); if (typeof o.database === 'string') await bridge?.stop() } }
}
export type RunningServer = ReturnType<typeof createServer>
