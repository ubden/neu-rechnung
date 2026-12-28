import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import type { Bridge } from '../src/db/pg.ts'
import { createServer, type ServerOptions } from '../src/server/start.ts'
import type { MemberInput } from '../src/server/admin.ts'
import { company, newValidator } from './helpers.ts'
import { newBridge } from './pg-real.ts'
import { onPg, tempDir } from './service-helpers.ts'

const v = newValidator()
export const PASSWORD = 'lange-genug-fuer-alle-7'
interface Reply { ok: boolean; value?: unknown; error?: { code: string; detail?: unknown }; files?: { url: string; name: string; print: boolean }[]; status: number }
const unpack = (_k: string, x: unknown) => (x && typeof x === 'object' && '$b64' in x ? new Uint8Array(Buffer.from((x as { $b64: string }).$b64, 'base64')) : x)

/** Ein Browser mit eigenem Cookie */
export class Client {
  cookie = ''; base: string; origin: string
  constructor(base: string) { this.base = base; this.origin = base }
  async post(path: string, args: unknown[], headers: Record<string, string> = {}): Promise<Reply> {
    const r = await fetch(this.base + path, { method: 'POST', headers: { 'content-type': 'application/json', origin: this.origin, cookie: this.cookie, ...headers }, body: JSON.stringify(args, (_k, x: unknown) => (x instanceof Uint8Array ? { $b64: Buffer.from(x).toString('base64') } : x)) })
    const set = r.headers.get('set-cookie'); if (set) this.cookie = set.split(';')[0]
    const t = await r.text(); try { return { ...(JSON.parse(t, unpack) as Reply), status: r.status } } catch { return { ok: false, error: { code: `http ${r.status}` }, status: r.status } }
  }
  /** Ergebnis oder die Kennung des Fehlers */
  private async open<T>(p: Promise<Reply>): Promise<T> { const r = await p; if (!r.ok) throw Object.assign(new Error(r.error!.code), { code: r.error!.code, detail: r.error!.detail }); return r.value as T }
  auth<T = unknown>(name: string, ...a: unknown[]): Promise<T> { return this.open(this.post(`/auth/${name}`, a)) }
  api<T = unknown>(name: string, ...a: unknown[]): Promise<T> { return this.open(this.post(`/api/${name}`, a)) }
  get(path: string): Promise<Response> { return fetch(this.base + path, { headers: { cookie: this.cookie } }) }
  async upload(name: string, bytes: Uint8Array): Promise<string> { const r = await fetch(`${this.base}/hochladen`, { method: 'POST', headers: { origin: this.origin, cookie: this.cookie, 'x-name': encodeURIComponent(name) }, body: bytes as never }); return ((await r.json()) as { value: string }).value }
}

export async function serve(o: Partial<ServerOptions> = {}) {
  const dataDir = o.dataDir ?? tempDir(), uiDir = join(tempDir(), 'ui'); mkdirSync(join(uiDir, 'assets'), { recursive: true })
  writeFileSync(join(uiDir, 'index.html'), '<!doctype html><html><head>\n    <meta http-equiv="Content-Security-Policy" content="default-src \'none\'" />\n</head><body></body></html>'); writeFileSync(join(uiDir, 'assets/a-1.js'), 'console.log(1)')
  const logs: string[] = [], bridge = o.database as Bridge | undefined ?? (onPg ? newBridge() : undefined)
  const server = createServer({ dataDir, uiDir, fontsDir: 'resources/fonts', validate: (b, n) => v.validate(b, n), fetch: () => Promise.reject(new Error('Kein Netz im Test')), log: (t, e) => { logs.push(`${t} ${e instanceof Error ? e.stack : String(e ?? '')}`) }, ...o, database: bridge })
  const port = await server.web.listenOn(0, '127.0.0.1'), base = `http://127.0.0.1:${port}`
  return { ...server, base, port, dataDir, logs, bridge, client: () => new Client(base), stop: async () => { await server.close(); if (bridge && !o.database) await bridge.stop() } }
}
export type Served = Awaited<ReturnType<typeof serve>>

/** Server mit eingerichteter Firma und angemeldetem Inhaber */
export async function ready(o: Partial<ServerOptions> = {}) {
  const s = await serve(o), owner = s.client()
  await owner.auth('setup', { code: s.staff.setupCode, name: 'Ina Haber', login: 'ina', password: PASSWORD })
  await owner.api('companySave', company)
  /** Lädt jemanden ein und meldet ihn an */
  const join1 = async (name: string, x: MemberInput, login = `${name.split(' ')[0].toLowerCase()}-${randomBytes(2).toString('hex')}`) => {
    const { id, link } = await owner.auth<{ id: string; link: string }>('memberAdd', { ...x, name, login }), c = s.client()
    await c.auth('linkUse', link.split('/').at(-1), PASSWORD); return Object.assign(c, { id, login })
  }
  return { ...s, owner, join: join1 }
}
