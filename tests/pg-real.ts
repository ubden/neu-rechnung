/** Nennt NR_PG einen echten PostgreSQL-Server, bekommt darauf jede Testdatei und jeder Testserver eine eigene Datenbank. Sonst springt PGlite ein. */
import { randomBytes } from 'node:crypto'
import { Bridge } from '../src/db/pg.ts'
import { wireServer } from './pg-wire.ts'

export const realUrl = process.env.NR_PG
let admin: Bridge | undefined
const tell = (sql: string) => { (admin ??= new Bridge(realUrl)).call({ sql, schema: 'public', owner: true }) }
/** Legt eine leere Datenbank an und nennt ihre Adresse. */
export function freshUrl(): string { const name = `nr_t${process.pid}_${randomBytes(4).toString('hex')}`, u = new URL(realUrl!); tell(`CREATE DATABASE ${name}`); u.pathname = `/${name}`; return u.href }
export const newBridge = (o: { lock?: boolean } = {}): Bridge => new Bridge(realUrl && freshUrl(), o)

/** Ein Server mit Netzanschluss, dessen Verbindungen sich trennen lassen: der echte oder der kleine aus pg-wire.ts */
export async function place(): Promise<{ url: string; cut(): void; down(): void; up(): void; stop(): Promise<unknown> }> {
  if (!realUrl) { const w = await wireServer(); return { ...w, url: w.url() } }
  const url = freshUrl(), name = new URL(url).pathname.slice(1), cut = () => { tell(`SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${name}'`) }
  return { url, cut, down: () => { tell(`ALTER DATABASE ${name} ALLOW_CONNECTIONS false`); cut() }, up: () => { tell(`ALTER DATABASE ${name} ALLOW_CONNECTIONS true`) }, stop: async () => undefined }
}
