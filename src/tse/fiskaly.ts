/** Cloud-TSE von fiskaly (SIGN DE, Schnittstelle Version 2) */
import { randomInt, randomUUID } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import type { Fetch } from '../cloud/store.ts'
import { AppError } from '../core/errors.ts'
import { unixIso } from '../core/till.ts'
import type { Tse, TseInfo, TseReply } from './tse.ts'

export const FISKALY = 'https://kassensichv-middleware.fiskaly.com'
/** Zugangsdaten und Kennungen. Alles liegt verschlüsselt auf dem Rechner. */
export interface Access { key: string; secret: string; tss?: string; puk?: string; pin?: string; client?: string }
interface TssReply { state: string; serial_number: string; public_key: string; certificate: string; signature_algorithm: string; signature_timestamp_format: string; transaction_data_encoding: string; bsi_certification_id?: string; admin_puk?: string; _env?: string }
interface TxReply { number: number; time_start: number; time_end?: number; qr_code_data?: string; log?: { timestamp: number }; signature?: { value: string; counter: number | string } }
interface Call { body?: unknown; query?: string; ms?: number; admin?: boolean }

export class Fiskaly implements Tse {
  access: Access
  private url: string
  private fetch: Fetch
  private token?: { value: string; until: number; test: boolean }
  /** Eigene Adresse nur für Tests auf diesem Rechner. Dort gilt der Zugang immer als Test. */
  private local: boolean
  constructor(access: Access, fetch: Fetch, url?: string) { this.access = access; this.fetch = fetch; this.url = `${url ?? FISKALY}/api/v2`; this.local = !!url }

  private async send(method: string, path: string, o: Call = {}, token?: string): Promise<Response> {
    try {
      return await this.fetch(this.url + path + (o.query ? `?${o.query}` : ''), { method, redirect: 'error', signal: AbortSignal.timeout(o.ms ?? 5000), headers: { accept: 'application/json', ...(o.body === undefined ? {} : { 'content-type': 'application/json' }), ...(token ? { authorization: `Bearer ${token}` } : {}) }, ...(o.body === undefined ? {} : { body: JSON.stringify(o.body) }) })
    } catch { throw new AppError('tse_offline') }
  }
  private async fail(r: Response): Promise<never> {
    const e = await r.json().catch(() => ({})) as { code?: string; message?: string }, detail = e.code || `HTTP ${r.status}`
    throw new AppError(r.status === 401 ? 'tse_auth' : r.status === 423 ? 'tse_broken' : r.status === 429 || r.status === 503 ? 'tse_busy' : r.status >= 500 ? 'tse_offline' : 'tse_reply', detail)
  }
  async auth(ms?: number): Promise<{ value: string; test: boolean; until: number }> {
    if (this.token && this.token.until > Date.now() + 60_000) return this.token
    const r = await this.send('POST', '/auth', { body: { api_key: this.access.key, api_secret: this.access.secret }, ms })
    if (!r.ok) return r.status >= 400 && r.status < 429 ? Promise.reject(new AppError('tse_auth')) : this.fail(r)
    const j = await r.json() as { access_token: string; access_token_expires_at?: number; access_token_claims?: { env?: string } }
    return (this.token = { value: j.access_token, until: (j.access_token_expires_at ?? 0) * 1000, test: this.local || j.access_token_claims?.env !== 'LIVE' })
  }
  private async call(method: string, path: string, o: Call = {}): Promise<Response> {
    let r = await this.send(method, path, o, (await this.auth(o.ms)).value)
    // Ein abgelaufener Zugang wird einmal erneuert.
    if (r.status === 401) { this.token = undefined; r = await this.send(method, path, o, (await this.auth(o.ms)).value) }
    return r.ok ? r : this.fail(r)
  }
  private json = async <T>(method: string, path: string, o?: Call): Promise<T> => (await this.call(method, path, o)).json() as Promise<T>
  private get tss(): string { return `/tss/${this.access.tss}` }

  async start(id: string): Promise<{ tx: number; start: string }> {
    const r = await this.json<TxReply>('PUT', `${this.tss}/tx/${id}`, { query: 'tx_revision=1', body: { state: 'ACTIVE', client_id: this.access.client } })
    return { tx: r.number, start: unixIso(r.time_start) }
  }
  async finish(id: string, type: string, data: string): Promise<TseReply> {
    const r = await this.json<TxReply>('PUT', `${this.tss}/tx/${id}`, { query: 'tx_revision=2', body: { state: 'FINISHED', client_id: this.access.client, schema: { raw: { process_type: type, process_data: Buffer.from(data, 'utf8').toString('base64') } } } })
    if (!r.signature?.value || !r.qr_code_data) throw new AppError('tse_reply', 'E_NO_SIGNATURE')
    return { tx: r.number, start: unixIso(r.time_start), end: unixIso(r.time_end ?? r.log!.timestamp), counter: Number(r.signature.counter), signature: r.signature.value, qr: r.qr_code_data }
  }
  async info(): Promise<TseInfo> {
    const t = await this.json<TssReply>('GET', this.tss)
    if (t.state !== 'INITIALIZED') throw new AppError('tse_broken', t.state)
    return { serial: t.serial_number, publicKey: t.public_key, algorithm: t.signature_algorithm, timeFormat: t.signature_timestamp_format, encoding: t.transaction_data_encoding, certificate: t.certificate, certId: t.bsi_certification_id ?? '', test: this.token!.test }
  }
  /** Mehr als zwölf Abfragen je Minute sind nicht erlaubt. */
  async export(pause = this.local ? 50 : 6000): Promise<Uint8Array> {
    const id = randomUUID(), path = `${this.tss}/export/${id}`
    await this.json('PUT', path, { body: {}, ms: 30_000 })
    for (let i = 0; i < 200; i++) {
      const { state } = await this.json<{ state: string }>('GET', path, { ms: 30_000 })
      if (state === 'COMPLETED') return new Uint8Array(await (await this.call('GET', `${path}/file`, { ms: 300_000 })).arrayBuffer())
      if (state === 'ERROR' || state === 'CANCELLED') throw new AppError('tse_reply', `EXPORT_${state}`)
      await sleep(pause)
    }
    throw new AppError('tse_busy')
  }

  /** Legt TSE und Kasse beim Anbieter an. Nach jedem Schritt wird gesichert, ein zweiter Versuch macht dort weiter. */
  async setup(register: string, save: (a: Access) => Promise<void>): Promise<TseInfo> {
    const a = this.access, slow = 60_000, keep = async (x: Partial<Access>) => { Object.assign(a, x); await save(a) }
    await this.auth(20_000)
    // Den PUK nennt der Anbieter nur ein einziges Mal. Ging die Antwort verloren, ist diese TSE nicht mehr einzurichten.
    if (!a.puk) { const tss = randomUUID(), t = await this.json<TssReply>('PUT', `/tss/${tss}`, { body: {}, ms: slow }); await keep({ tss, puk: t.admin_puk, pin: undefined, client: undefined }) }
    let { state } = await this.json<TssReply>('GET', this.tss, { ms: slow })
    if (state === 'CREATED') { await this.stubborn(() => this.json('PATCH', this.tss, { body: { state: 'UNINITIALIZED' }, ms: slow })); state = 'UNINITIALIZED' }
    if (!['UNINITIALIZED', 'INITIALIZED'].includes(state)) throw new AppError('tse_broken', state)
    if (!a.pin) { const pin = Array.from({ length: 10 }, () => randomInt(10)).join(''); await this.json('PATCH', `${this.tss}/admin`, { body: { admin_puk: a.puk, new_admin_pin: pin }, ms: slow }); await keep({ pin }) }
    await this.json('POST', `${this.tss}/admin/auth`, { body: { admin_pin: a.pin }, ms: slow })
    try {
      if (state === 'UNINITIALIZED') await this.stubborn(() => this.json('PATCH', this.tss, { body: { state: 'INITIALIZED', description: 'Neu-Rechnung' }, ms: slow }))
      if (!a.client) { const client = randomUUID(); await this.json('PUT', `${this.tss}/client/${client}`, { body: { serial_number: register }, ms: slow }); await keep({ client }) }
    } finally { await this.call('POST', `${this.tss}/admin/logout`, { body: {}, ms: slow }).catch(() => undefined) }
    return this.info()
  }
  /** Der Anbieter verlangt, das Einrichten zu wiederholen, wenn es beim ersten Mal nicht klappt. */
  private async stubborn(f: () => Promise<unknown>): Promise<void> {
    for (let i = 0; ; i++) try { await f(); return } catch (e) { if (i >= 2 || !['tse_offline', 'tse_busy'].includes((e as AppError).code)) throw e; await sleep(this.local ? 20 : 3000) }
  }
}
