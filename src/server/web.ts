/** Webserver ohne Rahmenwerk: Oberfläche ausliefern, Aufrufe prüfen und weiterreichen, Dateien annehmen und ausgeben, Änderungen melden. */
import { createHash, randomBytes } from 'node:crypto'
import { createReadStream, readdirSync, readFileSync, statSync } from 'node:fs'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { basename, extname, join, relative } from 'node:path'
import { gzip, gzipSync } from 'node:zlib'
import { clean } from '../core/clean.ts'
import { AppError } from '../core/errors.ts'
import { toApiError, type Api, type ApiError } from '../service/api.ts'
import { midway, READ } from '../service/reads.ts'
import type { MailSettings, Prefs } from '../service/types.ts'
import type { Admin, Visit } from './admin.ts'
import type { Files } from './files.ts'
import { context, type Ctx, type Firms } from './firms.ts'
import { openHost } from './net.ts'
import { NEEDS } from '../service/rights.ts'
import { pick, prefsFor, splitPrefs, stateFor } from './scope.ts'
import type { Staff } from './staff.ts'

export interface WebOptions {
  staff: Staff; firms: Firms; files: Files; admin: Admin; uiDir: string
  /** Öffentliche Adresse, etwa https://rechnung.firma.de. Ohne sie antwortet der Server nur auf diesem Rechner. */ url?: string
  /** Ein vorgeschalteter Server nennt die Adresse des Besuchers */ proxy?: boolean
  log?(text: string, e?: unknown): void
}
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.wasm': 'application/wasm', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.mjs': 'text/javascript; charset=utf-8', '.ico': 'image/x-icon' }
const CSP = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; worker-src 'self' blob:; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
const MB = 1024 * 1024, LIMIT = { auth: 64 * 1024, api: 100 * MB, upload: 4096 * MB }
const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/

// Bytes reisen als Base64 durch JSON, genauso wie im Entwicklungsserver.
const out = (_k: string, v: unknown) => {
  if (v instanceof Uint8Array) return { $b64: Buffer.from(v.buffer, v.byteOffset, v.byteLength).toString('base64') }
  if (v && typeof v === 'object' && (v as { type?: string }).type === 'Buffer' && Array.isArray((v as { data?: unknown }).data)) return { $b64: Buffer.from((v as { data: number[] }).data).toString('base64') }
  return v
}
const into = (k: string, v: unknown) => {
  if (k === '__proto__') return undefined
  if (typeof v === 'string') return clean(v)
  return v && typeof v === 'object' && typeof (v as { $b64?: unknown }).$b64 === 'string' ? new Uint8Array(Buffer.from((v as { $b64: string }).$b64, 'base64')) : v
}
async function body(req: IncomingMessage, max: number): Promise<unknown[]> {
  if (Number(req.headers['content-length'] ?? 0) > max) throw new AppError('too_big')
  const parts: Buffer[] = []; let n = 0
  for await (const c of req) { n += (c as Buffer).length; if (n > max) throw new AppError('too_big'); parts.push(c as Buffer) }
  let a: unknown
  try { a = JSON.parse(Buffer.concat(parts).toString('utf8'), into) } catch { throw new AppError('bad_request') }
  if (!Array.isArray(a)) throw new AppError('bad_request')
  return a
}
/** Kurze Beschreibung des Geräts für die Liste der Anmeldungen */
export function agentName(ua: string): string {
  const b = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser'
  const o = /iPhone|iPad/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : ''
  return o ? `${b}, ${o}` : b
}

interface Asset { bytes: Buffer; gz: Buffer | null; type: string; tag: string; fixed: boolean }
function assets(dir: string): Map<string, Asset> {
  const all = new Map<string, Asset>()
  for (const f of readdirSync(dir, { recursive: true, encoding: 'utf8' })) {
    const p = join(dir, f); if (!statSync(p).isFile()) continue
    const name = `/${relative(dir, p).replaceAll('\\', '/')}`, ext = extname(p); let bytes = readFileSync(p)
    // Hier gilt die Inhaltsrichtlinie aus dem Kopf der Antwort. Das Zeichen sagt der Oberfläche, dass sie sich anmelden muss.
    if (ext === '.html') bytes = Buffer.from(bytes.toString('utf8').replace(/\s*<meta http-equiv="Content-Security-Policy"[^>]*>/, '\n    <meta name="nr-server" content="1" />\n    <meta name="theme-color" content="#0b6e4f" />\n    <link rel="manifest" href="/manifest.webmanifest" />\n    <link rel="apple-touch-icon" href="/icon-180.png" />'))
    const small = ['.png', '.woff2', '.ico'].includes(ext)
    all.set(name, { bytes, gz: small ? null : gzipSync(bytes), type: TYPES[ext] ?? 'application/octet-stream', tag: `"${createHash('sha256').update(bytes).digest('base64url').slice(0, 22)}"`, fixed: name.startsWith('/assets/') })
  }
  return all
}

export class Web {
  readonly server: Server
  private o: WebOptions; private ui: Map<string, Asset>; private secure: boolean; private host?: string
  private streams = new Set<{ res: ServerResponse; token: string; tab: string; firm: string }>(); private due = new Map<string, { timer: NodeJS.Timeout; from: string }>(); private beat: NodeJS.Timeout
  constructor(o: WebOptions) {
    this.o = o; this.ui = assets(o.uiDir); this.secure = !!o.url?.startsWith('https://'); this.host = o.url ? new URL(o.url).host : undefined
    this.server = createServer((req, res) => { this.handle(req, res).catch((e: unknown) => { this.fail(res, e) }) })
    // Eine große Sicherung über eine langsame Leitung darf dauern.
    this.server.requestTimeout = 30 * 60_000; this.server.headersTimeout = 30_000; this.server.maxHeadersCount = 60
    this.beat = setInterval(() => { this.pulse() }, 25_000); this.beat.unref()
  }
  private log(text: string, e?: unknown): void { this.o.log?.(text, e) }

  // ---- Antworten ----
  private head(res: ServerResponse): void {
    const h: Record<string, string> = { 'content-security-policy': CSP, 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer', 'cross-origin-opener-policy': 'same-origin', 'cross-origin-resource-policy': 'same-origin', 'permissions-policy': 'camera=(self), geolocation=(), microphone=(), payment=(), usb=()' }
    if (this.secure) h['strict-transport-security'] = 'max-age=31536000'
    for (const [k, v] of Object.entries(h)) res.setHeader(k, v)
  }
  private text(res: ServerResponse, status: number, s: string): void { res.statusCode = status; res.setHeader('content-type', 'text/plain; charset=utf-8'); res.setHeader('cache-control', 'no-store'); res.end(s) }
  private async json(req: IncomingMessage, res: ServerResponse, x: unknown): Promise<void> {
    const b = Buffer.from(JSON.stringify(x, out)); res.setHeader('content-type', 'application/json'); res.setHeader('cache-control', 'no-store')
    if (b.length > 4096 && /\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''))) { const z = await new Promise<Buffer>((ok, no) => { gzip(b, (e, r) => { if (e) no(e); else ok(r) }) }); res.setHeader('content-encoding', 'gzip'); res.end(z) } else res.end(b)
  }
  /** Unerwartete Fehler können Pfade oder Abfragen nennen. Die Person bekommt nur eine Nummer, der Rest steht im Protokoll des Servers. */
  private error(e: unknown): ApiError { const x = toApiError(e); if (x.code !== 'unexpected') return x; const id = randomBytes(3).toString('hex'); this.log(`Fehler ${id}`, e); return { code: 'unexpected', detail: id } }
  private fail(res: ServerResponse, e: unknown): void {
    if (res.headersSent || res.destroyed) { res.destroy(); return }
    const x = this.error(e); res.statusCode = x.code === 'too_big' ? 413 : x.code === 'bad_request' ? 400 : 500
    // Den Rest einer zu großen Anfrage liest niemand mehr.
    res.setHeader('connection', 'close'); res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ ok: false, error: x }))
  }

  // ---- Wer fragt? ----
  private get cookie(): string { return this.secure ? '__Host-nr' : 'nr' }
  private token(req: IncomingMessage): string { for (const c of String(req.headers.cookie ?? '').split(';')) { const i = c.indexOf('='); if (c.slice(0, i).trim() === this.cookie) return c.slice(i + 1).trim() } return '' }
  /**
   * Wer fragt, und in welcher Firma? Jedes Fenster nennt die Firma, die es gerade zeigt. Wechselt jemand sie in einem zweiten Fenster,
   * landet im ersten trotzdem nichts bei der falschen. Ob die Person dort hineindarf, prüft `ctx`.
   * Ebenso nennt es die Person. Hat sich auf dem Gerät inzwischen jemand anderes angemeldet, gilt das Fenster als abgemeldet.
   */
  private who(req: IncomingMessage) { const w = this.o.staff.find(this.token(req)), firm = String(req.headers['x-firma'] ?? ''), person = String(req.headers['x-person'] ?? ''); if (w && person && person !== w.user.id) return undefined; return w && firm ? { ...w, session: { ...w.session, firm } } : w }
  private setCookie(res: ServerResponse, token: string | null, keep: boolean): void { res.setHeader('set-cookie', `${this.cookie}=${token ?? ''}; Path=/; HttpOnly; SameSite=Strict${this.secure ? '; Secure' : ''}${token === null ? '; Max-Age=0' : keep ? '; Max-Age=2592000' : ''}`) }
  private ip(req: IncomingMessage): string { const f = this.o.proxy ? String(req.headers['x-forwarded-for'] ?? '').split(',').at(-1)?.trim() : ''; return f || (req.socket.remoteAddress ?? '') }
  /** Fremde Seiten dürfen den Server nicht unter einem eigenen Namen ansprechen. */
  private known(req: IncomingMessage): boolean { const h = String(req.headers.host ?? ''); return this.host ? h === this.host : LOCAL.test(h) }
  private own(req: IncomingMessage): boolean { return req.headers.origin === (this.o.url ? new URL(this.o.url).origin : `http://${req.headers.host}`) }

  private async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const path = (req.url ?? '/').split('?')[0]
    if (path === '/gesund' && req.method === 'GET') { this.o.staff.firms(); this.text(res, 200, 'ok'); return }
    this.head(res)
    if (!this.known(req)) { this.text(res, 421, `Neu-Rechnung antwortet nur unter ${this.host ?? 'localhost'}. Eine andere Adresse legt NR_URL fest.`); return }
    if (req.method === 'POST') {
      if (!this.own(req)) { this.text(res, 403, 'Diese Anfrage kommt von einer fremden Seite.'); return }
      const [, area, name, more] = path.split('/')
      if (more === undefined && area === 'auth' && name) return this.auth(req, res, name)
      if (more === undefined && area === 'api' && name) return this.api(req, res, name)
      if (path === '/hochladen') return this.upload(req, res)
    } else if (req.method === 'GET' || req.method === 'HEAD') {
      if (path === '/ereignisse') { this.listen(req, res); return }
      if (path.startsWith('/datei/')) { this.download(req, res, path.slice(7)); return }
      const a = this.ui.get(path === '/' ? '/index.html' : path)
      if (a) { this.asset(req, res, a); return }
    }
    this.text(res, 404, 'Nicht gefunden')
  }
  private asset(req: IncomingMessage, res: ServerResponse, a: Asset): void {
    res.setHeader('etag', a.tag); res.setHeader('cache-control', a.fixed ? 'public, max-age=31536000, immutable' : 'no-cache'); res.setHeader('vary', 'accept-encoding')
    if (req.headers['if-none-match'] === a.tag) { res.statusCode = 304; res.end(); return }
    res.setHeader('content-type', a.type); const z = a.gz && /\bgzip\b/.test(String(req.headers['accept-encoding'] ?? '')) ? a.gz : null
    if (z) res.setHeader('content-encoding', 'gzip')
    res.setHeader('content-length', (z ?? a.bytes).length); res.end(req.method === 'HEAD' ? undefined : z ?? a.bytes)
  }

  // ---- Anmeldung und Benutzer ----
  private async auth(req: IncomingMessage, res: ServerResponse, name: string): Promise<void> {
    if (req.headers['content-type'] !== 'application/json' || !Object.hasOwn(this.o.admin, name)) { this.text(res, 404, 'Nicht gefunden'); return }
    const token = this.token(req), who = this.who(req), args = await body(req, LIMIT.auth)
    const v: Visit = { ip: this.ip(req), agent: agentName(String(req.headers['user-agent'] ?? '')), base: this.o.url?.replace(/\/+$/, '') ?? `http://${req.headers.host}`, ...(who ? { who: { ...who, token } } : {}), cookie: (t, keep) => { this.setCookie(res, t, keep) } }
    const run = () => (this.o.admin[name as keyof Admin] as (v: Visit, ...a: unknown[]) => Promise<unknown>)(v, ...args)
    try {
      const value = who ? await context.run(this.ctx(who), run) : await run()
      if (/^(member|role)/.test(name) && who?.session.firm) this.changed(who.session.firm, String(req.headers['x-tab'] ?? ''))
      await this.json(req, res, { ok: true, value })
    } catch (e) { await this.json(req, res, { ok: false, error: this.error(e) }) }
  }
  private ctx(who: NonNullable<ReturnType<Staff['find']>>, picked: string[] = []): Ctx {
    const { user, session } = who, m = session.firm ? this.o.staff.access(user.id, session.firm) : undefined
    return { user, session: m ? session : { ...session, firm: null }, me: this.o.staff.me(user, m), picked, out: [] }
  }

  // ---- Aufrufe des Programms ----
  private async api(req: IncomingMessage, res: ServerResponse, name: string): Promise<void> {
    if (req.headers['content-type'] !== 'application/json' || !Object.hasOwn(NEEDS, name)) { this.text(res, 404, 'Nicht gefunden'); return }
    const no = (code: string) => this.json(req, res, { ok: false, error: { code } })
    // Erst anmelden, dann lesen: Fremde sollen hier keine großen Mengen abladen.
    const who = this.who(req); if (!who) { req.resume(); return no('signed_out') }
    const args = await body(req, LIMIT.api), files = String(req.headers['x-dateien'] ?? '').split(',').filter(Boolean).map((t) => this.o.files.find(who.session.hash, t)?.path).filter((p) => p !== undefined)
    let c = this.ctx(who, files)
    // Schreiben darf ein Aufruf nur in der Firma, für die er gedacht war.
    if (!c.session.firm && (req.headers['x-firma'] || !READ.test(name))) return no('no_firm')
    if (!c.session.firm) {
      // Die letzte Firma ist weg oder abgelaufen: mit einer anderen weitermachen, sonst gibt es nichts zu zeigen.
      const next = this.o.staff.members(c.user.id).find((m) => this.o.staff.access(c.user.id, m.firm)); if (!next) return no('no_firm')
      this.o.staff.setFirm(c.session.hash, next.firm); c = this.ctx({ user: c.user, session: { ...c.session, firm: next.firm } }, files)
    }
    try {
      const value = await context.run(c, () => this.call(name as keyof Api, args, c)), firm = c.session.firm!
      if (!READ.test(name) && !midway(value)) this.changed(firm, String(req.headers['x-tab'] ?? ''))
      await this.json(req, res, { ok: true, value, ...(c.out.length ? { files: c.out.map((f) => ({ url: `/datei/${f.file.token}`, name: f.file.name, print: f.print })) } : {}) })
    } catch (e) { for (const f of c.out) this.o.files.drop(f.file.token); await this.json(req, res, { ok: false, error: this.error(e) }) }
  }
  private async call(name: keyof Api, args: unknown[], c: Ctx): Promise<unknown> {
    const { me } = c, firm = c.session.firm!, { app, api } = this.o.firms.load(firm), has = new Set(me.rights)
    // Sprache und Aussehen gehören jeder Person selbst.
    if (name === 'prefsSave') {
      const { mine, firm: rest } = splitPrefs((args[0] ?? {}) as Partial<Prefs>, has)
      if (Object.keys(mine).length) this.o.staff.prefs(me.id, mine)
      if (me.years && Object.keys(rest).length) throw new AppError('no_right')
      const now = app.prefs() as unknown as Record<string, unknown>
      // Falsche Typen stünden sonst für alle in den Einstellungen. Das Papier ist mal ein Name, mal eine Breite.
      for (const [k, v] of Object.entries(rest)) if (k !== 'receiptPaper' && now[k] !== undefined && now[k] !== null && (v === null || typeof v !== typeof now[k] || Array.isArray(v) !== Array.isArray(now[k]))) throw new AppError('bad_request')
      return prefsFor(Object.keys(rest).length ? app.savePrefs(rest) : app.prefs(), me, this.o.staff.user(me.id).prefs)
    }
    const f = pick(name, me); if (!f) throw new AppError(NEEDS[name] === 'desktop' ? 'desktop_only' : 'no_right')
    if (name === 'mailSave' || name === 'mailTestSmtp' || name === 'mailTestImap') { const s = args[0] as MailSettings; for (const h of [s.smtp?.host, s.imap?.enabled || name === 'mailTestImap' ? s.imap?.host : '']) if (h) await openHost(h).catch((e: unknown) => { if (e instanceof AppError) throw e /* ein Tippfehler im Namen fällt beim Verbinden auf */ }) }
    if (name === 'state') return stateFor((await f({ app, api, me })) as ReturnType<Api['state']>, me, this.o.staff.user(me.id).prefs)
    const value = await f({ app, api, me }, ...(args as never[]))
    if (name === 'companySave') this.o.firms.keepName(firm)
    if (name === 'companySelect' || name === 'companyAdd' || name === 'companyDiscard') return undefined
    // Wo etwas auf dem Server liegt, hilft im Browser niemandem.
    return typeof value === 'string' && ['backup', 'restore', 'cloudRestore'].includes(name) ? basename(value) : value
  }

  // ---- Dateien ----
  private async upload(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const who = this.who(req); if (!who) { req.resume(); await this.json(req, res, { ok: false, error: { code: 'signed_out' } }); return }
    let name = 'Datei'; try { name = decodeURIComponent(String(req.headers['x-name'] ?? 'Datei')) } catch { /* unlesbarer Name */ }
    // Nur wer Sicherungen einspielen darf, lädt mehr als ein paar Rechnungen hoch.
    const big = this.ctx(who).me.rights.includes('backup'), f = await this.o.files.receive(who.session.hash, name, req, big ? LIMIT.upload : LIMIT.api)
    await this.json(req, res, { ok: true, value: f.token })
  }
  private download(req: IncomingMessage, res: ServerResponse, token: string): void {
    const who = this.o.staff.find(this.token(req)), f = who && this.o.files.find(who.session.hash, token); if (!f) { this.text(res, 404, 'Diese Datei gibt es nicht mehr.'); return }
    const pdf = f.name.toLowerCase().endsWith('.pdf'), show = pdf && (req.url ?? '').endsWith('?ansicht')
    // Der PDF-Betrachter des Browsers braucht die strenge Richtlinie nicht und verträgt sie auch nicht.
    res.removeHeader('content-security-policy'); if (!show) res.setHeader('content-security-policy', "default-src 'none'; sandbox")
    res.setHeader('content-type', pdf ? 'application/pdf' : 'application/octet-stream'); res.setHeader('content-length', statSync(f.path).size); res.setHeader('cache-control', 'no-store')
    res.setHeader('content-disposition', `${show ? 'inline' : 'attachment'}; filename="${f.name.replace(/[^\x20-\x7e]|["\\%]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(f.name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}`)
    if (req.method === 'HEAD') { res.end(); return }
    createReadStream(f.path).on('error', () => res.destroy()).pipe(res)
  }

  // ---- Änderungen melden ----
  private listen(req: IncomingMessage, res: ServerResponse): void {
    const token = this.token(req); if (!this.o.staff.find(token)) { this.text(res, 401, ''); return }
    const same = [...this.streams].filter((s) => s.token === token); if (same.length >= 12) same[0].res.end()
    const q = new URLSearchParams((req.url ?? '').split('?')[1] ?? ''), s = { res, token, tab: q.get('tab') ?? '', firm: q.get('firma') ?? '' }
    res.setHeader('content-type', 'text/event-stream'); res.setHeader('cache-control', 'no-store'); res.setHeader('x-accel-buffering', 'no'); res.write('retry: 4000\n\n')
    this.streams.add(s); res.on('close', () => { this.streams.delete(s) })
  }
  /** Sagt den anderen offenen Fenstern dieser Firma, dass sich etwas geändert hat, höchstens alle anderthalb Sekunden. */
  changed(firm: string, from = ''): void {
    const now = this.due.get(firm); if (now) { if (now.from !== from) now.from = ''; return }
    const x = { from, timer: setTimeout(() => {
      this.due.delete(firm)
      for (const s of this.streams) { const w = this.o.staff.find(s.token, false); if ((!x.from || s.tab !== x.from) && w && (s.firm || w.session.firm) === firm && this.o.staff.access(w.user.id, firm)) s.res.write('event: neu\ndata: 1\n\n') }
    }, 1500) }
    x.timer.unref(); this.due.set(firm, x)
  }
  /** Hält die Leitungen offen und beendet die von abgemeldeten Personen. */
  private pulse(): void { for (const s of this.streams) if (this.o.staff.find(s.token, false)) s.res.write(': da\n\n'); else { s.res.write('event: ende\ndata: 1\n\n'); s.res.end() } }

  listenOn(port: number, host: string): Promise<number> { return new Promise((ok, no) => { this.server.once('error', no); this.server.listen(port, host, () => { const a = this.server.address(); ok(typeof a === 'object' && a ? a.port : port) }) }) }
  async close(): Promise<void> {
    clearInterval(this.beat); for (const x of this.due.values()) clearTimeout(x.timer)
    for (const s of this.streams) s.res.end()
    await new Promise<void>((ok) => { this.server.close(() => { ok() }); this.server.closeIdleConnections(); setTimeout(() => { this.server.closeAllConnections() }, 8000).unref() })
  }
}
