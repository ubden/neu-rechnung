/** Erledigt eine lange Arbeit in einem eigenen Faden mit eigener Verbindung. Sie liest nur, und zwar durchgehend denselben Stand. */
import { closeSync, openSync, writeSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { parentPort, workerData } from 'node:worker_threads'
import { AppError } from '../core/errors.ts'
import type { Raw } from '../db/db.ts'
import { Bridge, PgRaw } from '../db/pg.ts'
import { App } from '../service/app.ts'
import { archivePack, datevPack } from '../service/exports.ts'
import { writeZip, type Entry } from '../service/zip.ts'
import type { HeavyJob } from './heavy.ts'

const { dataDir, fontsDir, url, schema, target, job } = workerData as HeavyJob
const bridge = url ? new Bridge(url, { readOnly: true }) : undefined
const none = () => Promise.reject(new Error('read only'))
const app = new App({ readOnly: true, dataDir, fontsDir, secrets: { encrypt: none, decrypt: none }, validate: none, without: ['till'], database: (path) => (bridge ? new PgRaw(bridge, schema!, true) : new DatabaseSync(path, { readOnly: true }) as Raw) })
/** Schreibt gleich in die Datei. So bleibt der Speicher klein, egal wie viele Belege es sind. */
function pack(files: Entry[]): void { const f = openSync(target, 'w', 0o600); try { writeZip(files, (b) => { for (let at = 0; at < b.length;) at += writeSync(f, b, at) }) } finally { closeSync(f) } }
function still<T>(run: () => T): T { app.db.raw.exec('BEGIN'); try { return run() } finally { app.db.raw.exec('ROLLBACK') } }
try {
  let value: unknown
  // SQLite kopiert seine Datei selbst und will dabei keinen offenen Vorgang.
  if (job.what === 'copy') { if (bridge) still(() => { app.snapshot(target) }); else app.snapshot(target) }
  else value = still(() => { const { files, ...rest } = job.what === 'archive' ? archivePack(app, job.from, job.to) : datevPack(app, job.from, job.to, job.docs); if (files.length) pack(files); return { ...rest, files: files.length } })
  parentPort!.postMessage({ value })
} catch (e) { const x = e as Error; parentPort!.postMessage({ error: { message: x.message, stack: x.stack, ...(e instanceof AppError ? { code: e.code, detail: e.detail } : {}) } }) }
app.db.raw.close(); await bridge?.stop()
