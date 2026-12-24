/**
 * TSE von Epson: als USB-Stick an diesem Rechner (über den TSE-Treiber von Epson), als microSD-Karte im Bondrucker oder in einem TSE-Server.
 * Alle drei sprechen dasselbe: XML über TCP, darin JSON-Befehle (Epson, German Fiscal Element Developer's Guide und JSON Specification).
 */
import { createHash, randomInt } from 'node:crypto'
import { connect as dial, type Socket } from 'node:net'
import { AppError } from '../core/errors.ts'
import { qrText } from '../core/till.ts'
import type { Spot } from '../devices/find.ts'
import type { Begun, Tse, TseInfo, TseReply } from './tse.ts'

export const EPSON_PORT = 8009
/** Mit diesem Schlüssel weist sich das Kassenprogramm beim Gerät aus. Epson liefert ihn so aus. Wer ihn ändert und verliert, sperrt sich aus, deshalb bleibt er. */
const HOST_SECRET = 'EPSONKEY'
/** Zugang zur TSE. `admin` und `puk` liegen nur hier, bis der Nutzer sie auf Papier hat. */
export interface EpsonAccess { kind: 'epson'; host: string; port: number; device: string; register: string; pin?: string; admin?: string; puk?: string }
type Out = Record<string, unknown>
/** `missing`: Treiber oder Drucker antwortet, aber es steckt keine TSE darin */
export interface EpsonState { state: 'new' | 'ready' | 'dead' | 'missing'; serial: string; certId: string; until: string }

const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'), plain = (s: string) => s.replace(/&(lt|gt|quot|apos|#x?[0-9a-f]+);/gi, (_, e: string) => ({ lt: '<', gt: '>', quot: '"', apos: "'" })[e.toLowerCase()] ?? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1)))).replace(/&amp;/g, '&')
const tag = (s: string, name: string) => { const m = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`).exec(s); return m ? plain(m[1]) : '' }

/** Eine Verbindung zum Gerät. Nachrichten enden mit einem Nullbyte. */
class Line {
  private sock: Socket
  private buf = Buffer.alloc(0)
  private got: string[] = []
  private wake?: () => void
  dead = false
  private constructor(sock: Socket) {
    this.sock = sock
    const end = () => { this.dead = true; this.wake?.() }
    sock.setNoDelay(true); sock.on('error', end); sock.on('close', end)
    sock.on('data', (d: Buffer) => { this.buf = Buffer.concat([this.buf, d]); for (let i = this.buf.indexOf(0); i >= 0; i = this.buf.indexOf(0)) { this.got.push(this.buf.subarray(0, i).toString('utf8')); this.buf = this.buf.subarray(i + 1) } this.wake?.() })
  }
  static open(s: Spot, ms: number): Promise<Line> {
    return new Promise((ok, bad) => {
      const c = dial(s), fail = () => { clearTimeout(t); c.destroy(); bad(new AppError('tse_offline')) }, t = setTimeout(fail, ms)
      c.once('error', fail); c.once('connect', () => { clearTimeout(t); c.off('error', fail); ok(new Line(c)) })
    })
  }
  send(s: string): void { if (!this.dead) this.sock.write(`${s}\0`) }
  /** Wartet auf die erste Nachricht, die passt. Alle anderen sind für diese Verbindung ohne Belang. */
  async read(want: RegExp, ms: number): Promise<string> {
    for (const until = Date.now() + ms; ;) {
      const i = this.got.findIndex((m) => want.test(m))
      if (i >= 0) return this.got.splice(0, i + 1)[i]
      const left = until - Date.now()
      if (this.dead || left <= 0) { this.close(); throw new AppError('tse_offline') }
      await new Promise<void>((ok) => { const t = setTimeout(ok, left); this.wake = () => { clearTimeout(t); ok() } })
    }
  }
  close(): void { this.dead = true; this.sock.end(); setTimeout(() => this.sock.destroy(), 200).unref() }
}

/** Antworten des Geräts, übersetzt in das, was der Nutzer tun kann */
const CODES: Record<string, string> = {
  OTHER_ERROR_NO_STORAGE_FOUND: 'tse_missing', OTHER_ERROR_UNKNOWN_STORAGE: 'tse_missing', TSE1_ERROR_NO_TSE: 'tse_missing', TSE1_ERROR_IO: 'tse_missing', OTHER_ERROR_CURRENTLY_EXPORTING: 'tse_busy', TSE1_ERROR_NOT_ALLOWED_EXPORT_IN_PROGRESS: 'tse_busy',
  TSE1_ERROR_CERTIFICATE_EXPIRED: 'tse_expired', TSE1_ERROR_TRANSACTION_SIGNATURES_EXCEEDED: 'tse_expired', TSE1_ERROR_STORE_FULL: 'tse_full', TSE1_ERROR_STORE_FULL_INTERNAL: 'tse_full', TSE1_ERROR_AUTHENTICATION_FAILED: 'tse_pin', TSE1_ERROR_AUTHENTICATION_PIN_BLOCKED: 'tse_blocked',
  OTHER_ERROR_HOST_AUTHENTICATION_FAILED: 'tse_foreign', TSE1_ERROR_CLIENT_NOT_REGISTERED: 'tse_client', TSE1_ERROR_TSE_DECOMMISSIONED: 'tse_dead', OTHER_ERROR_TSE_ALREADY_SET_UP: 'tse_used', TSE1_ERROR_TIMEOUT: 'tse_offline', TSE1_ERROR_POWER_CYCLE_DETECTED: 'tse_offline',
}
/** `left`: so oft darf man die PIN oder den PUK noch eingeben */
class Refused extends AppError {
  result: string
  constructor(result: string, left?: unknown) {
    const code = /SELF_TEST_FAILED|FW_ERROR|CSP_ERROR/.test(result) ? 'tse_broken' : CODES[result] ?? 'tse_reply', n = code === 'tse_pin' && typeof left === 'number' ? left : undefined
    super(n === undefined ? code : n > 0 ? 'tse_pin_left' : 'tse_blocked', n === undefined ? result : String(n)); this.result = result
  }
}
const refused = (e: unknown, ...what: string[]) => e instanceof Refused && what.some((w) => e.result.includes(w))
const isHere = (host: string) => host === '127.0.0.1' || host === 'localhost'
const digits = (n: number) => Array.from({ length: n }, () => randomInt(10)).join('')
const time = () => `${new Date().toISOString().slice(0, 19)}Z`, b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64'), iso = (v: unknown) => new Date(String(v)).toISOString()

export class Epson implements Tse {
  access: EpsonAccess
  private line?: Line
  private timer?: ReturnType<typeof setTimeout>
  private known?: TseInfo
  /** Abschlüsse, deren Antwort verloren ging. Sie werden geklärt, bevor der nächste Vorgang beginnt. */
  private unsure = new Map<number, Out | null>()
  /** Nur für Tests: gilt als Testgerät */
  private test: boolean
  private wait: number
  constructor(access: EpsonAccess, test = false) { this.access = access; this.test = test; this.wait = test ? 1500 : 10_000 }

  // ---- Verbindung ----
  private async open(): Promise<Line> {
    clearTimeout(this.timer)
    if (this.line && !this.line.dead) return this.line
    const l = await Line.open(this.access, Math.min(this.wait, 3000)), id = xml(this.access.device)
    await l.read(/<connect[\s>]/, this.wait)
    // Ist das Gerät gerade an eine andere Kasse vergeben, wird es in der Regel gleich wieder frei.
    for (let i = 0; ; i++) {
      l.send(`<open_device><device_id>${id}</device_id><data><type>type_storage</type></data></open_device>`)
      const code = tag(await l.read(/<open_device[\s>]/, this.wait), 'code')
      if (code === 'OK') break
      if (i >= 4 || !/IN_USE|BUSY|OPEN/i.test(code)) { l.close(); throw new AppError(/IN_USE|BUSY/i.test(code) ? 'tse_busy' : 'tse_missing', code) }
      await new Promise((ok) => setTimeout(ok, this.test ? 20 : 500))
    }
    return (this.line = l)
  }
  /** Gibt das Gerät nach kurzer Ruhe frei, damit auch andere Kassen es nutzen können. Anmeldung und Vorgänge bleiben im Gerät bestehen. */
  private rest(): void {
    clearTimeout(this.timer)
    this.timer = setTimeout(() => this.close(), this.test ? 300 : 3000); this.timer.unref()
  }
  close(): void {
    clearTimeout(this.timer); const l = this.line; this.line = undefined
    if (l && !l.dead) { l.send(`<close_device><device_id>${xml(this.access.device)}</device_id></close_device>`); l.close() }
  }
  private async raw(fn: string, input: Out = {}, ms = this.wait, common = false): Promise<Out> {
    const l = await this.open(), id = xml(this.access.device), body = JSON.stringify({ storage: common ? { type: 'COMMON', vendor: '' } : { type: 'TSE', vendor: 'TSE1' }, function: fn, input, compress: { required: false, type: '' } })
    try {
      l.send(`<device_data><device_id>${id}</device_id><data><type>operate</type><timeout>${ms}</timeout><requestdata>${xml(body)}</requestdata></data></device_data>`)
      const reply = await l.read(/onoperateresult/, ms + (this.test ? 0 : 5000))
      let j: { result?: string; output?: Out }
      try { j = JSON.parse(tag(reply, 'resultdata')) as typeof j } catch { throw new AppError('tse_reply', tag(reply, 'code') || fn) }
      if (j.result !== 'EXECUTION_OK') throw new Refused(String(j.result ?? 'EMPTY'), (j.output as { remainingRetries?: unknown } | undefined)?.remainingRetries)
      return j.output ?? {}
    } finally { this.rest() }
  }

  // ---- Anmelden ----
  private async hash(userId: string): Promise<string> { const { challenge } = await this.raw('GetChallenge', { userId }); return createHash('sha256').update(String(challenge) + HOST_SECRET).digest('base64') }
  private async login(): Promise<void> {
    const id = this.access.register, { pin } = this.access
    if (!pin) throw new AppError('till_reenter')
    const go = async () => this.raw('AuthenticateUserForTimeAdmin', { clientId: id, pin, hash: await this.hash(id) })
    try { await go() } catch (e) { if (!refused(e, 'NEEDS_SELF_TEST')) throw e; await this.selfTest(); await go() }
    await this.clock(id)
  }
  private clock = (userId: string) => this.raw('UpdateTimeForFirst', { userId, newDateTime: time(), useTimeSync: false })
  private selfTest = () => this.raw('RunTSESelfTest', {}, this.test ? this.wait : 120_000)
  /** Führt einen Befehl aus und holt nach, was dafür fehlt: Anmeldung, Uhrzeit oder den täglichen Selbsttest. */
  private async call(fn: string, input: Out = {}): Promise<Out> {
    for (let i = 0; ; i++) {
      try { return await this.raw(fn, input) } catch (e) {
        if (i >= 3) throw e
        if (refused(e, 'NEEDS_SELF_TEST')) { await this.selfTest(); await this.login() }
        else if (refused(e, 'UNAUTHENTICATED', 'NOT_AUTHORIZED', 'NOT_LOGGED_IN', 'NEEDS_TSE_UNLOCK')) await this.login()
        else if (refused(e, 'NO_TIME_SET')) await this.clock(this.access.register)
        else if (refused(e, 'CURRENTLY_EXPORTING')) await this.raw('CancelExport')
        else throw e
      }
    }
  }
  private async admin(pin: string): Promise<void> {
    const go = async () => this.raw('AuthenticateUserForAdmin', { userId: 'Administrator', pin, hash: await this.hash('Administrator') })
    try { await go() } catch (e) { if (refused(e, 'NEEDS_SELF_TEST')) await this.selfTest(); else if (refused(e, 'CURRENTLY_EXPORTING')) await this.raw('CancelExport'); else throw e; await go() }
  }
  private logout = () => this.raw('LogOutForAdmin').catch(() => undefined)

  // ---- Auskunft ----
  async state(): Promise<EpsonState> {
    const o = await this.raw('GetStorageInfo', {}, this.wait, true), t = (o.tseInformation ?? o.tsenformation ?? {}) as Out, is = String(t.tseInitializationState ?? '')
    return { state: is === 'INITIALIZED' ? 'ready' : is === 'UNINITIALIZED' ? 'new' : 'dead', serial: Buffer.from(String(t.serialNumber ?? ''), 'base64').toString('hex'), certId: /BSI-[A-Z]+-TR-\d{4}-\d{4}/.exec(String(t.tseDescription ?? ''))?.[0] ?? '', until: String(t.certificateExpirationDate ?? '').slice(0, 10) }
  }
  async info(): Promise<TseInfo> {
    const o = await this.raw('GetStorageInfo', {}, this.wait, true), t = (o.tseInformation ?? {}) as Out, { state, serial, certId, until } = await this.state()
    if (state !== 'ready') throw new AppError(state === 'dead' ? 'tse_dead' : 'tse_broken', String(t.tseInitializationState))
    const pem = Buffer.from(String((await this.raw('GetLogMessageCertificate')).logMessageCertificate ?? ''), 'base64').toString('latin1')
    // Die Kette steht im Export der TSE. Zu den Stammdaten gehört das Zertifikat, das die Signaturen prüft.
    const certificate = (/-----BEGIN CERTIFICATE-----([\s\S]*?)-----END/.exec(pem)?.[1] ?? '').replace(/\s/g, '')
    return (this.known = { serial, publicKey: String(t.tsePublicKey ?? ''), algorithm: String(t.signatureAlgorithm || 'ecdsa-plain-SHA256'), timeFormat: 'unixTime', encoding: 'UTF-8', certificate, certId, test: this.test, form: isHere(this.access.host) ? 'usb' : 'sd', until })
  }

  // ---- Vorgänge ----
  /** Letzter Eintrag dieser Kasse, solange er zu `tx` gehört */
  private async lastOf(tx: number): Promise<Out | null> {
    const l = await this.call('GetLastTransactionResponse', { clientId: this.access.register }).catch((e: unknown) => { if (refused(e, 'NO_LAST_TRANSACTION')) return null; throw e })
    return l && Number(l.transactionNumber) === tx ? l : null
  }
  /** Vorgänge, die das Gerät für offen hält */
  async started(): Promise<number[]> { const { startedTransactionNumberList: l } = await this.call('GetStartedTransactionList', { clientId: this.access.register }); return Array.isArray(l) ? l.map(Number) : [] }
  /** Was wurde aus einem Abschluss, dessen Antwort fehlt? Danach überschreibt der nächste Vorgang die Auskunft. */
  private async clear(): Promise<void> { for (const [tx, r] of this.unsure) if (!r) { const l = (await this.started()).includes(tx) ? null : await this.lastOf(tx); if (l) this.unsure.set(tx, l); else this.unsure.delete(tx) } }
  async start(): Promise<Begun> {
    await this.clear()
    const r = await this.call('StartTransaction', { clientId: this.access.register, processData: '', processType: '', additionalData: '' })
    return { tx: Number(r.transactionNumber), start: iso(r.logTime) }
  }
  private async reply(tx: number, start: string, type: string, data: string, o: Out): Promise<TseReply> {
    const i = this.known ?? (await this.info()), end = iso(o.logTime), counter = Number(o.signatureCounter), signature = String(o.signature ?? '')
    if (!signature) throw new AppError('tse_reply', 'NO_SIGNATURE')
    return { tx, start, end, counter, signature, qr: qrText({ register: this.access.register, type, data, tx, counter, start, end, algorithm: i.algorithm, timeFormat: i.timeFormat, signature, publicKey: i.publicKey }) }
  }
  async finish(_id: string, type: string, data: string, b: Begun): Promise<TseReply> {
    const { tx, start } = b, known = this.unsure.get(tx)
    if (known) { this.unsure.delete(tx); return this.reply(tx, start, type, data, known) }
    // Alles, was zum Beleg gehört, muss vorher da sein. Danach darf nichts mehr schiefgehen.
    if (!this.known) await this.info()
    const go = () => this.call('FinishTransaction', { clientId: this.access.register, transactionNumber: tx, processData: b64(data), processType: type, additionalData: '' })
    try { const r = await go(); this.unsure.delete(tx); return await this.reply(tx, start, type, data, r) }
    catch (e) {
      const lost = e instanceof AppError && e.code === 'tse_offline', done = refused(e, 'TRANSACTION_NOT_STARTED', 'NO_TRANSACTION_IN_PROGRESS')
      if (!lost && !done) throw e
      if (lost) this.unsure.set(tx, null)
      const l = await this.lastOf(tx)
      if (l && !(await this.started()).includes(tx)) { this.unsure.delete(tx); return this.reply(tx, start, type, data, l) }
      if (done) { this.unsure.delete(tx); throw new AppError('tse_gone') }
      const r = await go(); this.unsure.delete(tx); return this.reply(tx, start, type, data, r)
    }
  }
  /** Beginn eines Vorgangs, von dem die Kasse nichts mehr weiß */
  async began(tx: number): Promise<Begun> { const l = await this.lastOf(tx); return { tx, start: l ? iso(l.logTime) : iso(time()) } }

  /** Gesicherte Protokolldaten. Dafür verlangt das Gerät die Admin-PIN, die nur der Nutzer hat. */
  async export(pin?: string): Promise<Uint8Array> {
    if (!pin) throw new AppError('tse_need_pin')
    await this.admin(pin)
    try {
      await this.clock('Administrator')
      const begin = () => this.raw('ArchiveExport', {}, this.test ? this.wait : 60_000)
      await begin().catch(async (e: unknown) => { if (!refused(e, 'CURRENTLY_EXPORTING')) throw e; await this.raw('CancelExport'); return begin() })
      const parts: Buffer[] = []
      try {
        for (;;) {
          const r = await this.raw('GetExportData', {}, this.test ? this.wait : 60_000)
          if (r.exportData) parts.push(Buffer.from(String(r.exportData), 'base64'))
          if (r.exportStatus === 'EXPORT_COMPLETE') break
        }
        // Gelöscht wird nie etwas. Die Daten bleiben auf dem Gerät.
        await this.raw('FinalizeExport', { deleteData: false })
      } catch (e) { await this.raw('CancelExport').catch(() => undefined); throw e }
      return new Uint8Array(Buffer.concat(parts))
    } finally { await this.logout() }
  }

  // ---- Einrichten ----
  /** Richtet ein neues Gerät ein. PUK und PINs werden vor dem ersten Befehl gesichert: Ein zweiter Versuch mit anderen Werten kann das Gerät unbrauchbar machen. */
  async setup(save: (a: EpsonAccess) => Promise<void>): Promise<TseInfo> {
    const a = this.access, { state } = await this.state()
    if (state === 'dead') throw new AppError('tse_dead')
    if (state === 'ready' && !(a.admin && a.pin)) throw new AppError('tse_used')
    if (state === 'new') {
      if (!a.puk) { Object.assign(a, { puk: digits(6), admin: digits(5), pin: digits(5) }); await save(a) }
      await this.raw('SetUp', { puk: a.puk, adminPIN: a.admin, timeAdminPIN: a.pin }, this.test ? this.wait : 120_000).catch((e: unknown) => { if (!refused(e, 'ALREADY_SET_UP', 'ALREADY_INITIALIZED')) throw e })
    }
    await this.join(a.admin!)
    return this.info()
  }
  /** Meldet sich mit der gespeicherten PIN an. Reicht das nicht, ist das Gerät umgezogen und braucht `join`. */
  hello = (): Promise<void> => this.login()
  /** Hebt die Sperre nach drei falschen Admin-PINs auf und vergibt eine neue */
  async unblock(puk: string): Promise<string> {
    const userId = 'Administrator', pin = digits(5)
    await this.raw('AuthenticateHost', { userId, hash: await this.hash(userId) })
    try { await this.raw('UnblockUserForAdmin', { userId, puk, newPin: pin }) } catch (e) { throw e instanceof AppError && e.code === 'tse_blocked' ? new AppError('tse_puk_blocked') : e } finally { await this.raw('DeauthenticateHost', { userId }).catch(() => undefined) }
    return pin
  }
  /** Meldet diese Kasse am Gerät an, auch nach dem Umzug an einen anderen Rechner oder Drucker */
  async join(admin: string): Promise<void> {
    await this.admin(admin)
    try {
      const add = async () => { const { registeredClientIdList: l } = await this.raw('GetRegisteredClientList').catch(() => ({}) as Out); if (!Array.isArray(l) || !l.includes(this.access.register)) await this.raw('RegisterClient', { clientId: this.access.register }) }
      await this.raw('RunTSESelfTest', {}, this.test ? this.wait : 120_000).catch(async (e: unknown) => { if (!refused(e, 'CLIENT_NOT_REGISTERED')) return; await this.raw('SetUpForPrinter', {}, this.test ? this.wait : 120_000) })
      await add()
    } finally { await this.logout() }
    await this.login()
  }
}
/** Fragt nach, ob an einem offenen Anschluss wirklich eine TSE hängt */
export async function probeEpson(s: Spot, test = false): Promise<(Spot & EpsonState & { device: string }) | undefined> {
  const e = new Epson({ kind: 'epson', ...s, device: 'local_TSE', register: '' }, test)
  try { return { ...s, device: 'local_TSE', ...(await e.state()) } }
  catch (x) { if (x instanceof AppError && x.code === 'tse_missing') return { ...s, device: 'local_TSE', state: 'missing', serial: '', certId: '', until: '' }; throw x }
  finally { e.close() }
}
