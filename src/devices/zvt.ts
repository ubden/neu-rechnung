/** Kartengeräte nach dem ZVT-Protokoll (PA00P015 13.05) über das eigene Netz. So sprechen fast alle Geräte deutscher Netzbetreiber. */
import { connect, type Socket } from 'node:net'
import { setTimeout as sleep } from 'node:timers/promises'
import { dec, m2 } from '../core/calc.ts'
import { AppError } from '../core/errors.ts'
import { kindOf, type CardCase, type CardHooks, type CardNeed, type CardReason, type CardReply, type CardStep, type CardTerminal, type SlipLine, type Verdict } from './card.ts'

export const ZVT_PORTS = [20007, 22000]
export interface ZvtAccess { host: string; port: number; /** Kassenpasswort, ab Werk 000000 */ password?: string; /** Das Gerät hat keinen Drucker, also druckt die Kasse seinen Beleg */ slips?: boolean; /** Zeichen je Zeile */ width?: number }
export interface Apdu { cmd: number; data: Buffer }
const EUR = '0978', ACK = Buffer.from([0x80, 0, 0]), ANSWER = 10_000, IDLE = 190_000

// ---- Bytes ----
export function apdu(cmd: number, data: Uint8Array = Buffer.alloc(0)): Buffer {
  const n = data.length
  return Buffer.concat([Buffer.from(n < 0xff ? [cmd >> 8, cmd & 0xff, n] : [cmd >> 8, cmd & 0xff, 0xff, n & 0xff, n >> 8]), data])
}
/** Nimmt vollständige Nachrichten vom Anfang des Puffers. Der Rest bleibt für die nächsten Bytes. */
export function split(buf: Buffer): { list: Apdu[]; rest: Buffer } {
  const list: Apdu[] = []
  for (;;) {
    if (buf.length < 3) break
    const long = buf[2] === 0xff
    if (long && buf.length < 5) break
    const at = long ? 5 : 3, n = long ? buf.readUInt16LE(3) : buf[2]
    if (buf.length < at + n) break
    list.push({ cmd: buf.readUInt16BE(0), data: buf.subarray(at, at + n) }); buf = buf.subarray(at + n)
  }
  return { list, rest: buf }
}
const cents = (amount: string) => Buffer.from(dec(amount).abs().times(100).toFixed(0).padStart(12, '0'), 'hex')
const HIGH: Record<number, string> = { 0x80: 'Ç', 0x81: 'ü', 0x82: 'é', 0x84: 'ä', 0x85: 'à', 0x87: 'ç', 0x8a: 'è', 0x8e: 'Ä', 0x94: 'ö', 0x99: 'Ö', 0x9a: 'Ü', 0xd5: '€', 0xe1: 'ß', 0xee: '€' }
/** Zeichensatz CP437, den jedes Gerät beherrschen muss */
export const cp437 = (b: Uint8Array): string => Array.from(b, (c) => (c >= 0x20 && c < 0x7f ? String.fromCharCode(c) : HIGH[c] ?? (c < 0x20 ? '' : '?'))).join('')

/** Feste Längen der Felder. 'l' und 'L' sind Felder mit zwei oder drei Ziffern Längenangabe. */
const LEN: Record<number, number | 'l' | 'L'> = {
  0x01: 1, 0x02: 1, 0x03: 1, 0x04: 6, 0x05: 1, 0x0b: 3, 0x0c: 3, 0x0d: 2, 0x0e: 2, 0x17: 2, 0x19: 1, 0x22: 'l', 0x23: 'l', 0x24: 'L', 0x27: 1, 0x29: 4, 0x2a: 15, 0x2d: 'l', 0x2e: 'L', 0x37: 3, 0x3a: 2, 0x3b: 8, 0x3c: 'L', 0x3d: 3, 0x49: 2, 0x4c: 'l', 0x60: 'L', 0x87: 2, 0x88: 3, 0x8a: 1, 0x8b: 'l', 0x8c: 1,
  0x92: 'L', 0x9a: 'L', 0xa0: 1, 0xa7: 'l', 0xaa: 3, 0xaf: 'L', 0xba: 5, 0xd0: 1, 0xd1: 'l', 0xd2: 1, 0xd3: 1, 0xe0: 1, 0xe1: 'l', 0xe2: 'l', 0xe3: 'l', 0xe4: 'l', 0xe5: 'l', 0xe6: 'l', 0xe7: 'l', 0xe8: 'l', 0xe9: 1, 0xea: 1, 0xeb: 8, 0xf0: 1, 0xf1: 'l', 0xf2: 'l', 0xf3: 'l', 0xf4: 'l', 0xf5: 'l', 0xf6: 'l', 0xf7: 'l', 0xf8: 'l', 0xf9: 1, 0xfa: 1, 0xfb: 1, 0xfc: 1,
}
const berLength = (d: Buffer, p: number): [n: number, next: number] => (d[p] === 0x81 ? [d[p + 1], p + 2] : d[p] === 0x82 ? [d.readUInt16BE(p + 1), p + 3] : [d[p], p + 1])
/** Zerlegt einen Datenblock. Ein unbekanntes Feld beendet das Lesen, was davor stand, gilt. */
export function fields(d: Buffer): Map<number, Buffer> {
  const out = new Map<number, Buffer>()
  let p = 0
  while (p < d.length) {
    const tag = d[p++]
    if (tag === 0x06) { if (p + 3 > d.length && d[p] >= 0x80) break; const [n, q] = berLength(d, p); out.set(tag, d.subarray(q, q + n)); p = q + n; continue }
    const len = LEN[tag]
    if (len === undefined) break
    let n = 0
    if (typeof len === 'number') n = len; else for (let i = len === 'l' ? 2 : 3; i > 0; i--) n = n * 10 + (d[p++] & 0x0f)
    if (p + n > d.length) break
    out.set(tag, d.subarray(p, p + n)); p += n
  }
  return out
}
export interface Tlv { tag: number; value: Buffer }
export function tlv(d: Buffer | undefined): Tlv[] {
  const out: Tlv[] = []
  let p = 0
  while (d && p + 1 < d.length) {
    let tag = d[p++]
    if ((tag & 0x1f) === 0x1f) tag = (tag << 8) | d[p++]
    if (p >= d.length || (d[p] >= 0x81 && p + (d[p] & 0x7f) >= d.length)) break
    const [n, q] = berLength(d, p)
    out.push({ tag, value: d.subarray(q, q + n) }); p = q + n
  }
  return out
}

// ---- Bedeutung ----
/** Ergebniscode in einen Grund übersetzt, den der Verkäufer versteht */
export function reasonOf(code: number): CardReason {
  if (code >= 0x01 && code <= 0x63) return code === 55 ? 'pin' : 'declined'
  if ([0x64, 0x65, 0x66, 0x72, 0x73].includes(code)) return 'unreadable'
  if ([0x67, 0x68, 0x7a, 0xc5].includes(code)) return 'unsupported'
  if (code === 0x6c) return 'canceled'
  if (code === 0x78) return 'expired'
  if (code === 0xc3 || code === 0xb7) return 'limit'
  if (code === 0xc8 || code === 0xc9) return 'small'
  if (code === 0x9c || code === 0xa0) return 'busy'
  if ([0x7d, 0x9b, 0xa1, 0xa3].includes(code)) return 'network'
  if (code === 0xcc) return 'paper'
  if (code === 0xf0 || code === 0x6a) return 'batch'
  if ([0x51, 0x62, 0x6b, 0xc2, 0xe4, 0xdf].includes(code)) return 'attention'
  if (code === 0xb4) return 'reversed'
  if ([0x83, 0xb5].includes(code)) return 'impossible'
  return 'declined'
}
const STEP: Record<number, CardStep> = { 0x00: 'amount', 0x01: 'pin', 0x02: 'pin', 0x04: 'wait', 0x05: 'wait', 0x06: 'wait', 0x0a: 'card', 0x0b: 'remove', 0x0e: 'wait', 0x15: 'retry', 0x17: 'wait', 0x28: 'choose', 0x29: 'choose', 0x2c: 'choose' }
const stepOf = (s: number): CardStep | undefined => (s >= 0x41 && s <= 0x5d ? 'remove' : STEP[s])
const hex = (b: Buffer | undefined) => b?.toString('hex')
const two = (n: number) => String(n).padStart(2, '0')
/** Das Gerät nennt nur Tag und Monat. Ein Vorgang vom 31.12. kann am 1.1. ankommen. */
function when(day: string | undefined, time: string | undefined, now = new Date()): string | undefined {
  if (!day || !time) return undefined
  const year = now.getFullYear() - (Number(day.slice(0, 2)) > now.getMonth() + 2 ? 1 : 0)
  return `${year}-${day.slice(0, 2)}-${day.slice(2)}T${time.slice(0, 2)}:${time.slice(2, 4)}:${time.slice(4)}`
}
export function readStatus(d: Buffer): CardReply {
  const f = fields(d), t = tlv(f.get(0x06)), code = f.get(0x27)?.[0] ?? 0xff, brand = f.has(0x8b) ? cp437(f.get(0x8b)!).trim() : '', id = f.get(0x8a)?.[0], amount = hex(f.get(0x04)), pan = hex(f.get(0x22)), short = hex(f.get(0x0b)), trace = short && !/^0+$/.test(short) ? short : hex(t.find((x) => x.tag === 0x1f2b)?.value), receipt = hex(f.get(0x87))
  const more = id === 0xff ? Number(hex(t.find((x) => x.tag === 0x41)?.value) ?? '0') || undefined : id
  return {
    // Codes ab A0 vom Autorisierungssystem gelten als genehmigt, das Gerät meldet sie aber nur als 00.
    ok: code === 0, code: code.toString(16).padStart(2, '0').toUpperCase(), ...(amount ? { amount: m2(dec(amount.replace(/^0+(?=\d)/, '')).div(100)) } : {}), at: when(hex(f.get(0x0d)), hex(f.get(0x0c))),
    ...(brand ? { brand } : {}), kind: kindOf(brand, more), ...(pan ? { pan: pan.toLowerCase().replace(/f/g, '').replace(/[a-e]/g, '*') } : {}), tid: hex(f.get(0x29)), trace, receipt: receipt && receipt !== '0000' ? receipt : undefined, ...(f.has(0x3b) ? { auth: cp437(f.get(0x3b)!).trim() || undefined } : {}),
  }
}
interface Paper { type?: number; lines: SlipLine[] }
/** Sammelt die Zeilen, die das Gerät drucken lassen will, und trennt Kunden- und Händlerbeleg. */
export class Slips {
  private list: Paper[] = [{ lines: [] }]
  private put(attr: number, text: string, type?: number): void {
    const p = this.list.at(-1)!
    if (type !== undefined) p.type = type
    if (attr === 0xff) { for (let i = Math.max(1, text.charCodeAt(0) || 1); i > 0; i--) p.lines.push({ text: '' }); return }
    if (text || attr < 0x80) p.lines.push({ text: attr & 0x40 && attr < 0x80 ? text.trim() : text.trimEnd(), ...(attr & 0x40 && attr < 0x80 ? { center: true as const } : {}) })
    if (attr > 0x80) this.list.push({ lines: [] })
  }
  line(d: Buffer): void {
    if (d[0] === 0xff) { this.put(0xff, String.fromCharCode(d[1] ?? 1)); return }
    const end = d.indexOf(0x06, 1), text = end < 0 ? d.subarray(1) : d.subarray(1, end), more = end < 0 ? undefined : fields(d.subarray(end)).get(0x06)
    this.put(d[0], cp437(text), tlv(more).find((x) => x.tag === 0x1f07)?.value[0])
  }
  block(d: Buffer): void {
    const t = tlv(fields(d).get(0x06)), type = t.find((x) => x.tag === 0x1f07)?.value[0]
    for (const c of t.filter((x) => x.tag === 0x25)) {
      let attr = 0
      for (const x of tlv(c.value)) if (x.tag === 0x09) { attr = x.value[0] ?? 0; if (attr > 0x80) { this.put(attr, '', type); attr = 0 } } else if (x.tag === 0x07) this.put(attr, cp437(x.value), type)
    }
  }
  /** Der Händlerbeleg zählt nur, wenn der Kunde darauf unterschreiben muss. */
  result(): Pick<CardReply, 'slip' | 'sign'> {
    const all = this.list.map((p) => { const lines = [...p.lines]; while (lines[0]?.text === '') lines.shift(); while (lines.at(-1)?.text === '') lines.pop(); return { ...p, lines } }).filter((p) => p.lines.length && p.type !== 3)
    const has = (p: Paper, r: RegExp) => p.lines.some((l) => r.test(l.text)), shop = all.find((p) => p.type === 1 || (p.type === undefined && has(p, /h(ä|ae)ndlerbeleg/i))) ?? (all.length > 1 && all.every((p) => p.type === undefined && !has(p, /kundenbeleg/i)) ? all[0] : undefined)
    const slip = all.find((p) => p !== shop && (p.type === 2 || p.type === undefined))
    return { ...(slip ? { slip: slip.lines } : {}), ...(shop && has(shop, /unterschrift/i) ? { sign: shop.lines } : {}) }
  }
}

// ---- Verbindung ----
/** Eine Verbindung für einen Vorgang. Danach ist das Gerät wieder frei. */
class Link {
  private s: Socket
  private buf: Buffer = Buffer.alloc(0)
  private inbox: Apdu[] = []
  private wake?: () => void
  private gone = false
  constructor(s: Socket) {
    this.s = s; s.setNoDelay(true); s.setKeepAlive(true, 5000)
    s.on('data', (b: Buffer) => { const { list, rest } = split(Buffer.concat([this.buf, b])); this.buf = rest; this.inbox.push(...list); this.wake?.() })
    for (const e of ['close', 'end', 'error']) s.on(e, () => { this.gone = true; this.wake?.() })
  }
  static open(host: string, port: number, ms: number, signal?: AbortSignal): Promise<Link> {
    return new Promise((ok, bad) => {
      const s = connect({ host, port }), stop = () => { s.destroy(); bad(new AppError('card_offline')) }, t = setTimeout(stop, ms)
      signal?.addEventListener('abort', stop, { once: true })
      s.once('error', stop); s.once('connect', () => { clearTimeout(t); signal?.removeEventListener('abort', stop); s.off('error', stop); ok(new Link(s)) })
    })
  }
  send(b: Uint8Array): Promise<void> { return new Promise((ok, bad) => { if (this.gone) bad(new AppError('card_lost')); else this.s.write(b, (e) => (e ? bad(new AppError('card_lost')) : ok())) }) }
  ack(): Promise<void> { return this.send(ACK) }
  async next(ms: number): Promise<Apdu> {
    const end = Date.now() + ms
    while (!this.inbox.length) {
      const left = end - Date.now()
      if (this.gone || left <= 0) throw new AppError('card_lost')
      await new Promise<void>((ok) => { const t = setTimeout(ok, left); this.wake = () => { clearTimeout(t); ok() } })
      this.wake = undefined
    }
    return this.inbox.shift()!
  }
  close(): void { this.s.end(); setTimeout(() => this.s.destroy(), 500).unref() }
}
const declined = (code: number) => new AppError('card_declined', reasonOf(code))

export class Zvt implements CardTerminal {
  private a: ZvtAccess
  private ms: { connect: number; idle: number }
  constructor(a: ZvtAccess, ms = { connect: 6000, idle: IDLE }) { this.a = a; this.ms = ms }
  private get pwd(): Buffer { return Buffer.from((this.a.password || '000000').padStart(6, '0').slice(-6), 'hex') }

  /** Meldet die Kasse am Gerät an. Vor jedem Vorgang, weil ein neu gestartetes Gerät die Anmeldung vergisst. */
  private async register(l: Link, more = true): Promise<{ status: number; tid?: string }> {
    const slips = this.a.slips, config = slips ? 0x8e : 0x08, width = Buffer.from(String(this.a.width ?? 40).padStart(2, '0'), 'hex')
    const box = slips && more ? Buffer.concat([Buffer.from([0x06, 0x0d, 0x12, 0x01]), width, Buffer.from([0x26, 0x08, 0x0a, 0x02, 0x06, 0xd1, 0x0a, 0x02, 0x06, 0xd3])]) : Buffer.alloc(0)
    await l.send(apdu(0x0600, Buffer.concat([this.pwd, Buffer.from([config]), Buffer.from(EUR, 'hex'), box])))
    for (;;) {
      const m = await l.next(ANSWER)
      if (m.cmd === 0x8000) continue
      if (m.cmd >> 8 === 0x84 || m.cmd === 0x061e) {
        const code = m.cmd === 0x061e ? m.data[0] ?? 0xff : m.data[0] ?? m.cmd & 0xff
        if (m.cmd === 0x061e) await l.ack()
        // Ältere Geräte kennen die Zusatzangaben nicht.
        if (box.length && ![0x9c, 0x6f].includes(code)) return this.register(l, false)
        throw declined(code)
      }
      await l.ack()
      if (m.cmd === 0x060f) { const f = fields(m.data); return { status: f.get(0x19)?.[0] ?? 0, tid: hex(f.get(0x29)) } }
    }
  }
  private async open(signal?: AbortSignal): Promise<{ l: Link; status: number; tid?: string }> {
    const l = await Link.open(this.a.host, this.a.port, this.ms.connect, signal)
    // Bis hierher ist nichts gebucht. Reißt die Verbindung, war das Gerät einfach nicht bereit.
    try { return { l, ...(await this.register(l)) } } catch (e) { l.close(); throw e instanceof AppError && e.code === 'card_lost' ? new AppError('card_offline') : e }
  }

  private async run(cmd: number, data: Buffer, h?: CardHooks): Promise<CardReply | undefined> {
    h?.step('connect')
    const { l } = await this.open(h?.signal), slips = new Slips()
    let last: CardReply | undefined, wait = this.ms.idle
    const abort = () => { void l.send(apdu(0x06b0)).catch(() => undefined) }
    try {
      if (h?.signal.aborted) throw new AppError('card_declined', 'canceled')
      h?.sent(); await l.send(apdu(cmd, data))
      let first = await l.next(ANSWER)
      // „Bitte warten“: Das Gerät räumt noch auf und hat den Auftrag nicht angenommen.
      for (let i = 0; first.cmd === 0x849c && i < 4 && !h?.signal.aborted; i++) { await sleep(this.ms.idle < IDLE ? 40 : 700); await l.send(apdu(cmd, data)); first = await l.next(ANSWER) }
      if (first.cmd >> 8 === 0x84) throw declined(first.data[0] ?? first.cmd & 0xff)
      if (first.cmd !== 0x8000) throw new AppError('card_lost')
      h?.signal.addEventListener('abort', abort, { once: true })
      if (h?.signal.aborted) abort()
      h?.step('card')
      for (;;) {
        const m = await l.next(wait)
        if (m.cmd === 0x8000) continue
        // Das Gerät lässt sich gerade nicht von hier abbrechen, nur mit seiner roten Taste.
        if (m.cmd >> 8 === 0x84) { h?.step('device'); continue }
        if (m.cmd === 0x040f) { last = readStatus(m.data); if (last.ok) h?.approved(last) }
        else if (m.cmd === 0x04ff) { const s = stepOf(m.data[0]), min = Number(hex(m.data.subarray(1, 2)) || 0); if (s) h?.step(s); wait = Math.max(this.ms.idle, (min || 0) * 60_000 + 10_000) }
        else if (m.cmd === 0x06d1) slips.line(m.data)
        else if (m.cmd === 0x06d3) slips.block(m.data)
        await l.ack()
        if (m.cmd === 0x061e) { if (last?.ok) throw new AppError('card_lost'); throw declined(m.data[0] ?? 0xff) }
        if (m.cmd === 0x060f) return last && { ...last, ...slips.result() }
      }
    } finally { h?.signal.removeEventListener('abort', abort); l.close() }
  }
  private async money(cmd: number, data: Buffer, h: CardHooks): Promise<CardReply> { const r = await this.run(cmd, data, h); if (!r) throw new AppError('card_lost'); if (!r.ok) throw declined(parseInt(r.code, 16)); return r }

  // 40: Das Gerät entscheidet selbst, ob es mit Chip, PIN oder kontaktlos arbeitet.
  pay = (amount: string, h: CardHooks): Promise<CardReply> => this.money(0x0601, Buffer.concat([Buffer.from([0x04]), cents(amount), Buffer.from(`49${EUR}1940`, 'hex')]), h)
  async refund(amount: string, was: CardReply | undefined, whole: boolean, h: CardHooks): Promise<CardReply> {
    const today = new Date(), day = `${today.getFullYear()}-${two(today.getMonth() + 1)}-${two(today.getDate())}`
    if (whole && was?.receipt && was.at?.startsWith(day)) {
      // Nach dem Kassenschnitt lässt sich nichts mehr stornieren. Dann bleibt die Gutschrift.
      try { return await this.money(0x0630, Buffer.concat([this.pwd, Buffer.from(`87${was.receipt}`, 'hex')]), h) } catch (e) { if (!(e instanceof AppError && e.code === 'card_declined' && ['impossible', 'declined'].includes(String(e.detail)))) throw e }
    }
    return this.money(0x0631, Buffer.concat([this.pwd, Buffer.from([0x04]), cents(amount), Buffer.from(`49${EUR}`, 'hex')]), h)
  }
  /** Lässt sich den letzten Vorgang des Geräts noch einmal melden, ohne Druck. */
  last = (): Promise<CardReply | undefined> => this.run(0x0620, Buffer.concat([this.pwd, Buffer.from([0x03, 0x03])]))
  async check(c: CardCase): Promise<Verdict> {
    let r: CardReply | undefined
    try { r = await this.last() } catch (e) { if (e instanceof AppError && e.code === 'card_declined' && !['busy', 'network'].includes(String(e.detail))) return { is: 'unsure' }; throw e instanceof AppError && e.code === 'card_lost' ? new AppError('card_offline') : e }
    return judge(r, c)
  }
  async state(): Promise<{ need: CardNeed; tid?: string }> {
    try { const { l, status, tid } = await this.open(); l.close(); return { need: status & 0x07 ? 'attention' : 'ok', tid } }
    catch (e) { if (e instanceof AppError && e.code === 'card_offline') return { need: 'offline' }; throw e }
  }
  async close(): Promise<void> { await this.run(0x0650, this.pwd) }
}
/** Vergleicht den letzten Vorgang des Geräts mit dem abgerissenen. Im Zweifel entscheidet ein Mensch. */
export function judge(r: CardReply | undefined, c: CardCase): Verdict {
  if (!r) return { is: 'unsure' }
  const same = r.amount !== undefined && dec(r.amount).eq(dec(c.amount).abs()), at = r.at ? Date.parse(r.at) : NaN
  if (c.reply?.trace && r.trace === c.reply.trace) return r.ok && same ? { is: 'paid', reply: { ...r, ...c.reply } } : { is: 'not', reply: r }
  // Der letzte gespeicherte Vorgang ist ein älterer, also hat das Gerät diesen nicht behalten. Seine Uhr darf ein paar Minuten abweichen.
  if ((c.before && r.trace === c.before) || at < c.started - 10 * 60_000) return { is: 'not', reply: r }
  if (c.reply?.trace) return { is: 'unsure', reply: r }
  if (Number.isNaN(at) || at > c.started + 15 * 60_000) return { is: 'unsure', reply: r }
  return !same ? { is: 'unsure', reply: r } : r.ok ? (c.before || at >= c.started - 60_000 ? { is: 'paid', reply: r } : { is: 'unsure', reply: r }) : { is: 'not', reply: r }
}
