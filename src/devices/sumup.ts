/** SumUp-Kartengeräte (Solo) über die Cloud-Schnittstelle des Anbieters. Das Gerät kann überall stehen, es muss nur online sein. */
import { randomBytes } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import type { Fetch } from '../cloud/store.ts'
import { dec, m2 } from '../core/calc.ts'
import { AppError } from '../core/errors.ts'
import { localIso } from '../core/till.ts'
import { kindOf, type CardCase, type CardHooks, type CardNeed, type CardReply, type CardStep, type CardTerminal, type Verdict } from './card.ts'

export const SUMUP = 'https://api.sumup.com'
export interface SumUpAccess { key: string; merchant?: string; reader?: string; name?: string }
interface Reader { id: string; name: string; status: 'unknown' | 'processing' | 'paired' | 'expired'; device?: { model?: string } }
interface Tx { id?: string; transaction_id?: string; client_transaction_id?: string; transaction_code?: string; amount?: number; currency?: string; timestamp?: string; status?: string; auth_code?: string; product_summary?: string; refunded_amount?: number; card_type?: string; card?: { last_4_digits?: string; type?: string } }
const STEP: Record<string, CardStep> = { SELECTING_TIP: 'choose', WAITING_FOR_CARD: 'card', WAITING_FOR_PIN: 'pin', WAITING_FOR_SIGNATURE: 'choose', UPDATING_FIRMWARE: 'wait' }
const cents = (a: string) => Number(dec(a).abs().times(100).toFixed(0))
/** Kennzeichen eines Auftrags, dessen Antwort nie ankam. Es steht in der Beschreibung beim Anbieter. */
const TAG = /^NR-[0-9A-F]{10}$/

export class SumUp implements CardTerminal {
  access: SumUpAccess
  private fetch: Fetch
  private url: string
  /** Pause zwischen zwei Abfragen, im Test kürzer */ private beat: number
  constructor(access: SumUpAccess, fetch: Fetch, url?: string) { this.access = access; this.fetch = fetch; this.url = url ?? SUMUP; this.beat = url ? 25 : 1200 }

  private async send(method: string, path: string, body?: unknown, ms = 15_000): Promise<Response> {
    try { return await this.fetch(this.url + path, { method, redirect: 'error', signal: AbortSignal.timeout(ms), headers: { accept: 'application/json', authorization: `Bearer ${this.access.key}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }) }
    catch { throw new AppError('card_offline') }
  }
  private async json<T>(method: string, path: string, body?: unknown): Promise<T> { const r = await this.send(method, path, body); if (!r.ok) throw this.wrong(r.status); return await r.json() as T }
  private wrong(status: number): AppError { return status === 401 || status === 403 ? new AppError('card_key') : status === 429 || status >= 500 ? new AppError('card_offline') : new AppError('card_reply', `HTTP ${status}`) }
  private get shop(): string { return `/merchants/${encodeURIComponent(this.access.merchant!)}` }

  /** Verbindet Konto und Gerät. Ist schon ein Gerät gekoppelt, reicht der Schlüssel. */
  async connect(code: string): Promise<SumUpAccess> {
    const a = this.access, { items } = await this.json<{ items?: { resource_id: string; resource?: { name?: string } }[] }>('GET', '/v0.1/memberships?kind=merchant&status=accepted&limit=25')
    if (!items?.length) throw new AppError('card_key')
    a.merchant = items[0].resource_id
    const pair = code.replace(/[^0-9a-z]/gi, '').toUpperCase()
    let r: Reader | undefined
    if (pair) {
      const s = await this.send('POST', `/v0.1${this.shop}/readers`, { pairing_code: pair, name: 'Neu-Rechnung' })
      if ([400, 404, 409, 422].includes(s.status)) throw new AppError('card_code')
      if (!s.ok) throw this.wrong(s.status)
      r = await s.json() as Reader
      // Das Gerät bestätigt die Kopplung selbst, das dauert ein paar Sekunden.
      for (let i = 0; i < 40 && r.status !== 'paired'; i++) { if (r.status === 'expired') throw new AppError('card_code'); await sleep(this.beat); r = await this.json<Reader>('GET', `/v0.1${this.shop}/readers/${r.id}`) }
      if (r.status !== 'paired') throw new AppError('card_code')
    } else r = (await this.json<{ items?: Reader[] }>('GET', `/v0.1${this.shop}/readers`)).items?.find((x) => x.status === 'paired')
    if (!r) throw new AppError('card_code_need')
    a.reader = r.id; a.name = r.device?.model?.includes('solo') ? 'SumUp Solo' : 'SumUp'
    return a
  }
  private reply(t: Tx, ok = t.status === 'SUCCESSFUL'): CardReply {
    const brand = t.card?.type ?? t.card_type, last = t.card?.last_4_digits
    return { ok, code: t.status ?? '', ...(t.amount === undefined ? {} : { amount: m2(dec(String(t.amount))) }), ...(t.timestamp ? { at: localIso(new Date(t.timestamp)).slice(0, 19) } : {}), ...(brand && brand !== 'UNKNOWN' ? { brand: brand.replace(/_/g, ' '), kind: kindOf(brand) } : {}), ...(last ? { pan: `************${last}` } : {}), trace: t.transaction_code, ref: t.id ?? t.transaction_id, auth: t.auth_code }
  }
  private async find(ref: string): Promise<Tx | undefined> {
    if (TAG.test(ref)) return (await this.json<{ items?: Tx[] }>('GET', `/v2.1${this.shop}/transactions/history?order=descending&limit=20`)).items?.find((t) => t.product_summary?.includes(ref))
    const r = await this.send('GET', `/v2.1${this.shop}/transactions?client_transaction_id=${encodeURIComponent(ref)}`)
    if (r.status === 404) return undefined
    if (!r.ok) throw this.wrong(r.status)
    return await r.json() as Tx
  }
  private status = async (): Promise<{ status?: string; state?: string }> => (await this.json<{ data?: { status?: string; state?: string } }>('GET', `/v0.1${this.shop}/readers/${this.access.reader}/status`)).data ?? {}

  async pay(amount: string, h: CardHooks): Promise<CardReply> {
    h.step('connect')
    const tag = `NR-${randomBytes(5).toString('hex').toUpperCase()}`
    if (h.signal.aborted) throw new AppError('card_declined', 'canceled')
    h.sent(tag)
    let r: Response
    try { r = await this.send('POST', `/v0.1${this.shop}/readers/${this.access.reader}/checkout`, { total_amount: { currency: 'EUR', value: cents(amount) }, description: tag }) } catch { throw new AppError('card_lost') }
    if (!r.ok) {
      const e = await r.json().catch(() => ({})) as { errors?: { type?: string; detail?: string } | { type?: string }[]; type?: string; detail?: string }, text = JSON.stringify(e).toUpperCase()
      if (r.status >= 500) throw new AppError('card_lost')
      throw text.includes('OFFLINE') ? new AppError('card_offline') : r.status === 422 || r.status === 409 ? new AppError('card_declined', 'busy') : r.status === 404 ? new AppError('card_setup') : this.wrong(r.status)
    }
    const ref = (await r.json() as { data: { client_transaction_id: string } }).data.client_transaction_id; h.sent(ref); h.step('card')
    const stop = () => { void this.send('POST', `/v0.1${this.shop}/readers/${this.access.reader}/terminate`).then((x) => { if (!x.ok) h.step('device') }, () => h.step('device')) }
    h.signal.addEventListener('abort', stop, { once: true }); if (h.signal.aborted) stop()
    try {
      let busy = false, idle = 0, lost = 0
      for (const end = Date.now() + 300_000; Date.now() < end; await sleep(this.beat)) {
        let t: Tx | undefined, s: { status?: string; state?: string }
        try { [t, s] = await Promise.all([this.find(ref), this.status().catch(() => ({} as { status?: string; state?: string }))]); lost = 0 } catch (e) { if (++lost > 8) throw new AppError('card_lost', e instanceof AppError ? e.code : undefined); continue }
        const done = this.end(t, h)
        if (done) return done
        if (s.state === 'IDLE') idle++; else if (s.state) { busy = true; idle = 0; if (STEP[s.state]) h.step(STEP[s.state]) }
        // Bricht der Kunde ab, bevor die Karte gelesen wurde, entsteht beim Anbieter oft gar kein Vorgang.
        if (idle >= (busy || h.signal.aborted ? 5 : 60)) { await sleep(this.beat * 2); const x = this.end(await this.find(ref), h); if (x) return x; throw new AppError('card_declined', 'canceled') }
      }
      throw new AppError('card_lost')
    } finally { h.signal.removeEventListener('abort', stop) }
  }
  /** Ergebnis, sobald es eines gibt */
  private end(t: Tx | undefined, h: CardHooks): CardReply | undefined {
    if (t?.status === 'SUCCESSFUL') { const r = this.reply(t); h.approved(r); return r }
    if (t?.status === 'FAILED' || t?.status === 'CANCELLED') throw new AppError('card_declined', h.signal.aborted || t.status === 'CANCELLED' ? 'canceled' : 'declined')
    return undefined
  }
  private back = async (code: string | undefined): Promise<string> => m2(dec(String((code ? (await this.json<{ items?: Tx[] }>('GET', `/v2.1${this.shop}/transactions/history?transaction_code=${encodeURIComponent(code)}`)).items?.find((t) => t.transaction_code === code)?.refunded_amount : 0) ?? 0)))
  async refund(amount: string, was: CardReply | undefined, _whole: boolean, h: CardHooks): Promise<CardReply> {
    h.step('connect')
    if (!was?.ref) throw new AppError('card_declined', 'impossible')
    const before = await this.back(was.trace)
    if (h.signal.aborted) throw new AppError('card_declined', 'canceled')
    h.sent(`${was.trace}|${before}`); h.step('wait')
    let r: Response
    try { r = await this.send('POST', `/v1.0${this.shop}/payments/${encodeURIComponent(was.ref)}/refunds`, { amount: cents(amount) }, 60_000) } catch { throw new AppError('card_lost') }
    if (r.status >= 500) throw new AppError('card_lost')
    if (!r.ok) throw r.status === 401 ? new AppError('card_key') : new AppError('card_declined', r.status === 403 ? 'denied' : 'impossible')
    const done: CardReply = { ok: true, code: 'REFUNDED', amount: m2(dec(amount).abs()), at: localIso(new Date()).slice(0, 19), brand: was.brand, kind: was.kind, pan: was.pan, trace: was.trace, ref: was.ref }
    h.approved(done); return done
  }
  async check(c: CardCase): Promise<Verdict> {
    if (c.reply) return { is: 'paid', reply: c.reply }
    // Ein Auftrag startet spätestens nach einer Minute. Erst danach heißt „nicht gefunden“ auch „nicht bezahlt“.
    const old = Date.now() - c.started > (this.url === SUMUP ? 180_000 : 1000)
    if (c.ref?.includes('|')) { const [code, before] = c.ref.split('|'); return dec(await this.back(code)).minus(before).gte(dec(c.amount).abs()) ? { is: 'paid' } : { is: old ? 'not' : 'unsure' } }
    const t = c.ref ? await this.find(c.ref) : undefined
    if (!t) return { is: old ? 'not' : 'unsure' }
    return t.status === 'SUCCESSFUL' ? { is: 'paid', reply: this.reply(t) } : ['FAILED', 'CANCELLED', 'REFUNDED'].includes(t.status ?? '') ? { is: 'not', reply: this.reply(t, false) } : { is: 'unsure' }
  }
  async state(): Promise<{ need: CardNeed; tid?: string }> { try { return { need: (await this.status()).status === 'OFFLINE' ? 'offline' : 'ok' } } catch (e) { if (e instanceof AppError && e.code === 'card_offline') return { need: 'offline' }; throw e } }
}
