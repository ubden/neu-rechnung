/** Ablageorte für Sicherungen: S3-Speicher und der Ordner eines Abgleichprogramms (OneDrive, Dropbox …). */
import { createHash, createHmac } from 'node:crypto'
import { copyFileSync, createWriteStream, existsSync, mkdirSync, openAsBlob, readdirSync, readFileSync, renameSync, rmSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { AppError } from '../core/errors.ts'

export interface Stored { key: string; size: number }
export interface Upload { file: string; size: number; sha256: string }
export interface Store {
  list(prefix: string): Promise<Stored[]>
  put(key: string, u: Upload): Promise<void>
  get(key: string, file: string): Promise<void>
  del(key: string): Promise<void>
}
export type Fetch = (url: string, init: RequestInit) => Promise<Response>
export interface S3Config { endpoint: string; region: string; accessKey: string; secret: string; constraint?: boolean }

// ---- S3 ----
const hex = (d: string | Uint8Array) => createHash('sha256').update(d).digest('hex'), mac = (k: string | Uint8Array, d: string) => createHmac('sha256', k).update(d).digest()
const enc = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
const EMPTY = hex('')

/** Unterschrift nach AWS Signature Version 4. Das Geheimnis selbst verlässt den Rechner nie. */
export function sign(c: S3Config, method: string, url: URL, headers: Record<string, string>, payload: string, now: Date): Record<string, string> {
  const time = now.toISOString().replace(/[-:]|\.\d{3}/g, ''), day = time.slice(0, 8), scope = `${day}/${c.region}/s3/aws4_request`
  const all: Record<string, string> = { host: url.host, 'x-amz-content-sha256': payload, 'x-amz-date': time, ...headers }, names = Object.keys(all).map((n) => n.toLowerCase()).sort()
  const query = [...url.searchParams].map(([k, v]) => `${enc(k)}=${enc(v)}`).sort().join('&')
  const canonical = [method, url.pathname, query, ...names.map((n) => `${n}:${all[n].trim()}`), '', names.join(';'), payload].join('\n')
  const key = ['s3', 'aws4_request'].reduce((k, s) => mac(k, s), mac(mac(`AWS4${c.secret}`, day), c.region))
  const signature = createHmac('sha256', key).update(['AWS4-HMAC-SHA256', time, scope, hex(canonical)].join('\n')).digest('hex')
  const { host: _h, ...send } = all
  return { ...send, authorization: `AWS4-HMAC-SHA256 Credential=${c.accessKey}/${scope}, SignedHeaders=${names.join(';')}, Signature=${signature}` }
}
const unxml = (s: string) => s.replace(/&(lt|gt|quot|apos|amp|#x?[0-9a-f]+);/gi, (_m, e: string) => ({ lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' })[e.toLowerCase()] ?? String.fromCodePoint(/^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1))))
const tag = (xml: string, name: string) => { const m = new RegExp(`<${name}>([^<]*)</${name}>`).exec(xml); return m ? unxml(m[1]) : undefined }
const blocks = (xml: string, name: string) => [...xml.matchAll(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`, 'g'))].map((m) => m[1])

/** Macht aus der Eingabe eine Adresse. Unverschlüsselt geht es nur zum eigenen Rechner. */
export function readEndpoint(s: string): string {
  try {
    const u = new URL(/^[a-z]+:\/\//i.test(s.trim()) ? s.trim() : `https://${s.trim()}`)
    if (u.protocol === 'https:' || (u.protocol === 'http:' && /^(localhost|127\.0\.0\.1)$/.test(u.hostname))) return u.origin
  } catch { /* unten */ }
  throw new AppError('cloud_endpoint')
}
/** Bei den meisten Anbietern steht der Standort in der Adresse, etwa s3.eu-central-003.example.com. */
export const guessRegion = (endpoint: string) => /^s3[.-]([a-z]{2}[a-z0-9]*(?:-[a-z0-9]+)+)\./.exec(new URL(endpoint).hostname)?.[1] ?? 'us-east-1'

/** Der Server hat eine ruhende Verbindung geschlossen, während die Anfrage schon unterwegs war. Mit dem Internet hat das nichts zu tun. */
const DROPPED = /ECONNRESET|EPIPE|UND_ERR_SOCKET|other side closed|ERR_CONNECTION_(RESET|CLOSED|ABORTED)|ERR_EMPTY_RESPONSE/

export class S3 {
  cfg: S3Config
  private fetch: Fetch
  constructor(cfg: S3Config, fetch: Fetch) { this.cfg = cfg; this.fetch = fetch }

  private async call(method: string, path: string, o: { query?: Record<string, string>; body?: Blob | string; hash?: string; ok?: number[]; ms?: number; retry?: boolean } = {}): Promise<Response> {
    const url = new URL(this.cfg.endpoint + path)
    for (const [k, v] of Object.entries(o.query ?? {})) url.searchParams.set(k, v)
    // Leerzeichen müssen als %20 gesendet werden, sonst passt die Unterschrift nicht.
    if (o.query) url.search = Object.entries(o.query).map(([k, v]) => `${enc(k)}=${enc(v)}`).join('&')
    const headers = sign(this.cfg, method, url, {}, o.hash ?? (typeof o.body === 'string' ? hex(o.body) : EMPTY), new Date())
    const send = () => this.fetch(url.href, { method, headers, body: o.body, redirect: 'manual', signal: AbortSignal.timeout(o.ms ?? 30_000) } as RequestInit)
    const why = (e: unknown) => { const x = e as Error & { cause?: { code?: string; message?: string } }; return [x.message, x.cause?.code, x.cause?.message].filter(Boolean).join(' ') }
    let r: Response
    // Lesen, Löschen und das Ablegen einer Datei dürfen doppelt ankommen, das Anlegen eines Speicherbereichs nicht.
    try { r = await send().catch((e) => { if (DROPPED.test(why(e)) && (method !== 'PUT' || o.body instanceof Blob)) return send(); throw e }) }
    catch (e) {
      const text = why(e)
      throw new AppError(/cert|self.signed|SSL|TLS/i.test(text) ? 'cloud_tls' : 'cloud_connect', new URL(this.cfg.endpoint).host)
    }
    if (r.ok || o.ok?.includes(r.status)) return r
    const xml = await r.text().catch(() => ''), code = tag(xml, 'Code') ?? '', region = tag(xml, 'Region')
    if (code === 'AuthorizationHeaderMalformed' && region && region !== this.cfg.region && !o.retry) { this.cfg = { ...this.cfg, region }; return this.call(method, path, { ...o, retry: true }) }
    if (/^(InvalidAccessKeyId|SignatureDoesNotMatch|InvalidSecurity|InvalidToken|Unauthorized)$/.test(code)) throw new AppError('cloud_auth', code)
    if (code === 'RequestTimeTooSkewed') throw new AppError('cloud_clock')
    if (code === 'NoSuchBucket') throw new AppError('cloud_no_bucket')
    if (r.status === 401 || r.status === 403) throw new AppError('cloud_denied', code || String(r.status))
    throw new AppError('cloud_failed', [code, tag(xml, 'Message') ?? '', r.status].filter(Boolean).join(' '))
  }
  async buckets(): Promise<string[]> { return blocks(await (await this.call('GET', '/')).text(), 'Bucket').map((b) => tag(b, 'Name')!).filter(Boolean) }
  async create(bucket: string): Promise<void> {
    const at = `<CreateBucketConfiguration xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><LocationConstraint>${this.cfg.region}</LocationConstraint></CreateBucketConfiguration>`
    const go = (body?: string) => this.call('PUT', `/${enc(bucket)}`, { body })
    // Manche Anbieter verlangen den Standort, andere lehnen ihn ab.
    try { await go(this.cfg.constraint ? at : undefined) }
    catch (e) { if (!(e instanceof AppError) || e.code !== 'cloud_failed' || !/LocationConstraint|MalformedXML/i.test(String(e.detail))) throw e; await go(this.cfg.constraint ? undefined : at) }
  }
  bucket(name: string): Store {
    const at = (key: string) => `/${enc(name)}/${key.split('/').map(enc).join('/')}`
    return {
      list: async (prefix) => blocks(await (await this.call('GET', `/${enc(name)}`, { query: { 'list-type': '2', prefix } })).text(), 'Contents').map((b) => ({ key: tag(b, 'Key')!, size: Number(tag(b, 'Size')) })),
      // Zeitgrenze für langsame Leitungen: mindestens 20 kB je Sekunde.
      put: async (key, u) => { await this.call('PUT', at(key), { body: await openAsBlob(u.file), hash: u.sha256, ms: 120_000 + Math.ceil(u.size / 20) }) },
      get: async (key, file) => {
        const r = await this.call('GET', at(key), { ms: 3_600_000 })
        try { await pipeline(Readable.fromWeb(r.body as never), createWriteStream(file)) } catch { throw new AppError('cloud_connect', new URL(this.cfg.endpoint).host) }
      },
      del: async (key) => { await this.call('DELETE', at(key), { ok: [404] }) },
    }
  }
}

// ---- Abgleich-Ordner ----
export const SYNC_LABELS: Record<string, string> = { onedrive: 'OneDrive', 'onedrive-business': 'OneDrive Business', dropbox: 'Dropbox', nextcloud: 'Nextcloud', icloud: 'iCloud Drive', googledrive: 'Google Drive' }
export interface SyncFolder { id: string; label: string; path: string }
/** Findet Ordner, die ein Abgleichprogramm schon in die Cloud überträgt. Dort braucht es keine Zugangsschlüssel. */
export function findSyncFolders(home = homedir(), env: NodeJS.ProcessEnv = process.env): SyncFolder[] {
  const out: SyncFolder[] = [], add = (id: string, path?: string) => { if (path && !out.some((x) => x.path.toLowerCase() === path.toLowerCase()) && statSync(path, { throwIfNoEntry: false })?.isDirectory()) out.push({ id: out.some((x) => x.id === id) ? `${id}-${out.length}` : id, label: SYNC_LABELS[id], path }) }
  add('onedrive-business', env.OneDriveCommercial); add('onedrive', env.OneDriveConsumer ?? env.OneDrive)
  for (const base of [env.LOCALAPPDATA, env.APPDATA, join(home, '.dropbox')]) if (base) {
    const info = base.endsWith('.dropbox') ? join(base, 'info.json') : join(base, 'Dropbox', 'info.json')
    if (existsSync(info)) try { for (const a of Object.values(JSON.parse(readFileSync(info, 'utf8')) as Record<string, { path?: string }>)) add('dropbox', a.path) } catch { /* unlesbar: der übliche Ordner folgt */ }
  }
  add('dropbox', join(home, 'Dropbox')); add('nextcloud', join(home, 'Nextcloud')); add('icloud', join(home, 'iCloudDrive')); add('icloud', join(home, 'Library/Mobile Documents/com~apple~CloudDocs')); add('onedrive', join(home, 'OneDrive'))
  const shared = join(home, 'Library/CloudStorage')
  if (existsSync(shared)) for (const d of readdirSync(shared)) { const [, n] = /^(OneDrive|Dropbox|GoogleDrive)/.exec(d) ?? []; if (n) add(n.toLowerCase(), join(shared, d)) }
  return out
}
export function folderStore(dir: string): Store {
  const at = (key: string) => join(dir, ...key.split('/')), wrap = <T>(f: () => T): T => { try { return f() } catch (e) { throw e instanceof AppError ? e : new AppError('cloud_folder', dir) } }
  return {
    list: async (prefix) => wrap(() => { if (!existsSync(dirname(dir))) throw new AppError('cloud_folder', dir); const d = at(prefix); return existsSync(d) ? readdirSync(d).map((f) => ({ key: `${prefix}${f}`, size: statSync(join(d, f)).size })) : [] }),
    // Erst vollständig schreiben, dann umbenennen. So überträgt das Abgleichprogramm nie eine halbe Datei als fertig.
    put: async (key, u) => wrap(() => { if (!existsSync(dirname(dir))) throw new AppError('cloud_folder', dir); mkdirSync(dirname(at(key)), { recursive: true }); const tmp = `${at(key)}.tmp`; copyFileSync(u.file, tmp); renameSync(tmp, at(key)) }),
    get: async (key, file) => wrap(() => copyFileSync(at(key), file)),
    del: async (key) => wrap(() => rmSync(at(key), { force: true })),
  }
}
