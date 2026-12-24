import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { AppError } from '../src/core/errors.ts'
import { kindOf, type CardHooks, type CardReply, type CardStep } from '../src/devices/card.ts'
import { isPrivate, neighbours, search } from '../src/devices/find.ts'
import { SumUp, type SumUpAccess } from '../src/devices/sumup.ts'
import { apdu, cp437, fields, judge, readStatus, reasonOf, Slips, split, tlv, Zvt } from '../src/devices/zvt.ts'
import { fakeSumUp, type FakeSumUp } from './fake-sumup.ts'
import { fakeZvt, type FakeZvt } from './fake-zvt.ts'

const code = async (p: Promise<unknown>) => { try { await p; return 'ok' } catch (e) { return e instanceof AppError ? (e.code === 'card_declined' ? `${e.code}:${String(e.detail)}` : e.code) : String(e) } }
const hooks = () => { const stop = new AbortController(), steps: CardStep[] = [], sent: (string | undefined)[] = [], approved: CardReply[] = []; const h: CardHooks = { step: (s) => { steps.push(s) }, sent: (r) => { sent.push(r) }, approved: (r) => { approved.push(r) }, signal: stop.signal }; return { h, stop, steps, sent, approved } }
const hex = (s: string) => Buffer.from(s.replace(/\s/g, ''), 'hex')

describe('ZVT-Nachrichten', () => {
  it('setzt Nachrichten zusammen und trennt sie, auch über Paketgrenzen und mit langer Längenangabe', () => {
    expect(apdu(0x0601, hex('04 000000001234 49 0978'))).toEqual(hex('0601 0a 04 000000001234 49 0978'))
    const long = apdu(0x06d3, Buffer.alloc(300, 7)); expect(long.subarray(0, 5)).toEqual(hex('06d3 ff 2c01'))
    const all = Buffer.concat([hex('80 00 00'), long, hex('04 ff 01')]), a = split(all)
    expect(a.list.map((x) => [x.cmd, x.data.length])).toEqual([[0x8000, 0], [0x06d3, 300]]); expect(a.rest).toEqual(hex('04ff01'))
    expect(split(Buffer.concat([a.rest, hex('0a')])).list[0]).toMatchObject({ cmd: 0x04ff }); expect(split(long.subarray(0, 4)).list).toEqual([])
  })
  it('liest Felder, Zusatzangaben und das Ergebnis einer Zahlung', () => {
    const f = fields(hex('27 00 04 000000002350 49 0978 22 f0f8 6727ffff eeee123f 8b f0f9 6769726f63617264 00 06 06 1f2b 03 000777'))
    expect([...f.keys()]).toEqual([0x27, 0x04, 0x49, 0x22, 0x8b, 0x06]); expect(tlv(f.get(0x06)).map((x) => [x.tag, x.value.toString('hex')])).toEqual([[0x1f2b, '000777']])
    const r = readStatus(hex('27 00 04 000000002350 49 0978 0b 000815 0c 143005 0d 1224 22 f0f8 672700eeeeee1234 29 62349876 87 0042 8a 05 8b f0f9 6769726f63617264 00'))
    expect(r).toMatchObject({ ok: true, code: '00', amount: '23.50', trace: '000815', receipt: '0042', tid: '62349876', brand: 'girocard', kind: 'giro', pan: '672700******1234' }); expect(r.at).toMatch(/^\d{4}-12-24T14:30:05$/)
    expect(readStatus(hex('27 05'))).toMatchObject({ ok: false, code: '05' }); expect(readStatus(hex('27 a0')).ok).toBe(false); expect(readStatus(hex('77 01 02'))).toMatchObject({ ok: false, code: 'FF' })
    // Lange Vorgangsnummer und Kartenart aus den Zusatzangaben
    expect(readStatus(hex('27 00 0b 000000 8a ff 06 08 1f2b 02 1234 41 01 06'))).toMatchObject({ trace: '1234', kind: 'credit' })
  })
  it('kennt Zeichensatz, Kartenarten und Gründe', () => {
    expect(cp437(hex('48 84 6e 64 6c 65 72 20 81 94 e1 00'))).toBe('Händler üöß')
    expect([kindOf('girocard'), kindOf('VISA'), kindOf('Mastercard'), kindOf('MAESTRO'), kindOf(undefined), kindOf('Edenred')]).toEqual(['giro', 'credit', 'credit', 'other', undefined, 'other'])
    expect([5, 55, 0x64, 0x6c, 0x78, 0x9c, 0xc3, 0xa1, 0xcc, 0xf0, 0xe4, 0xb4, 0xb5, 0xff].map(reasonOf)).toEqual(['declined', 'pin', 'unreadable', 'canceled', 'expired', 'busy', 'limit', 'network', 'paper', 'batch', 'attention', 'reversed', 'impossible', 'declined'])
  })
  it('trennt Kunden- und Händlerbeleg, auch ohne Angabe der Art', () => {
    const s = new Slips(), put = (attr: string, text: string) => s.line(Buffer.concat([hex(attr), Buffer.from(text, 'latin1')]))
    put('40', '  Haendlerbeleg  '); put('00', 'Unterschrift: ______'); put('81', ''); put('ff', '\x02'); put('00', 'Kundenbeleg'); put('00', 'Betrag   5,00'); put('81', '')
    const r = s.result(); expect(r.sign?.map((l) => l.text)).toEqual(['Haendlerbeleg', 'Unterschrift: ______']); expect(r.sign?.[0].center).toBe(true); expect(r.slip?.map((l) => l.text)).toEqual(['Kundenbeleg', 'Betrag   5,00'])
  })
  it('entscheidet nach einem Abriss nur, was sicher ist', () => {
    const t = Date.parse('2026-12-24T14:30:00'), r = (o: Partial<CardReply>): CardReply => ({ ok: true, code: '00', amount: '5.00', trace: '000010', at: '2026-12-24T14:30:20', ...o }), c = { amount: '5.00', started: t }
    expect(judge(undefined, c).is).toBe('unsure'); expect(judge(r({}), c).is).toBe('paid'); expect(judge(r({ ok: false }), c).is).toBe('not'); expect(judge(r({ at: '2026-12-24T14:00:00' }), c).is).toBe('not')
    expect(judge(r({ amount: '6.00' }), c).is).toBe('unsure'); expect(judge(r({ at: undefined }), c).is).toBe('unsure'); expect(judge(r({}), { ...c, before: '000010' }).is).toBe('not')
    // Uhr des Geräts geht nach: ohne Vergleichsnummer fragt das Programm lieber.
    expect(judge(r({ at: '2026-12-24T14:27:00' }), c).is).toBe('unsure'); expect(judge(r({ at: '2026-12-24T14:27:00' }), { ...c, before: '000009' }).is).toBe('paid')
    const seen = r({}); expect(judge(r({}), { ...c, reply: seen }).is).toBe('paid'); expect(judge(r({ trace: '000009', at: '2026-12-24T12:00:00' }), { ...c, reply: seen }).is).toBe('not'); expect(judge(r({ trace: '000011' }), { ...c, reply: seen }).is).toBe('unsure')
  })
})

describe('Kartengerät im eigenen Netz', () => {
  let dev: FakeZvt
  beforeAll(async () => { dev = await fakeZvt() })
  afterAll(() => dev.stop())
  afterEach(() => { dev.mode = 'ok'; dev.oldTlv = false })
  const make = (o = {}) => new Zvt({ host: '127.0.0.1', port: dev.port, ...o }, { connect: 1000, idle: 1500 })
  it('bezahlt, storniert, erstattet und macht den Kassenschnitt', async () => {
    const z = make(), a = hooks(), r = await z.pay('23.50', a.h)
    expect(r).toMatchObject({ ok: true, amount: '23.50', kind: 'giro' }); expect(r.slip).toBeUndefined(); expect(a.sent).toHaveLength(1); expect(a.approved[0].trace).toBe(r.trace); expect(a.steps).toEqual(['connect', 'card', 'card', 'wait', 'remove'])
    expect(await z.refund('23.50', r, true, hooks().h)).toMatchObject({ ok: true, amount: '23.50' }); expect(dev.booked.at(-1)!.kind).toBe('reversal')
    await z.refund('4', r, false, hooks().h); expect(dev.booked.at(-1)).toMatchObject({ kind: 'refund', amount: 400 })
    // Nach dem Kassenschnitt kennt das Gerät den Beleg nicht mehr, dann wird gutgeschrieben.
    await z.refund('5', { ...r, receipt: '9999' }, true, hooks().h); expect(dev.booked.at(-1)).toMatchObject({ kind: 'refund', amount: 500 })
    await z.close(); expect(dev.calls.at(-1)).toBe('0650'); expect(await z.state()).toMatchObject({ need: 'ok', tid: '62349876' })
  })
  it('übernimmt den Kartenbeleg, wenn das Gerät keinen Drucker hat', async () => {
    const r = await make({ slips: true }).pay('8', hooks().h); expect(r.slip?.map((l) => l.text).join('\n')).toContain('Bitte aufbewahren, gültig als Beleg'); expect(r.slip?.[0]).toEqual({ text: '* * Kundenbeleg * *', center: true }); expect(r.sign).toBeUndefined()
    dev.oldTlv = true; const old = await make({ slips: true }).pay('8', hooks().h); expect(old.slip).toEqual(r.slip)
  })
  it('meldet Ablehnung, Abbruch und besetzte Geräte ohne offene Fragen', async () => {
    const z = make(); dev.mode = 'decline'; const a = hooks(); expect(await code(z.pay('5', a.h))).toBe('card_declined:declined'); expect(a.approved).toEqual([])
    dev.mode = 'busy'; expect(await code(z.pay('5', hooks().h))).toBe('card_declined:busy'); dev.mode = 'attention'; expect((await z.state()).need).toBe('attention')
    dev.mode = 'hold'; const b = hooks(), run = code(z.pay('5', b.h)); setTimeout(() => b.stop.abort(), 80); expect(await run).toBe('card_declined:canceled'); expect(dev.calls.at(-1)).toBe('06b0')
    const c = hooks(); c.stop.abort(); expect(await code(z.pay('5', c.h))).toMatch(/card_(offline|declined:canceled)/); expect(c.sent).toEqual([])
    const off = new Zvt({ host: '127.0.0.1', port: 1 }, { connect: 500, idle: 500 }); const d = hooks(); expect(await code(off.pay('5', d.h))).toBe('card_offline'); expect(d.sent).toEqual([]); expect((await off.state()).need).toBe('offline')
  })
  it('klärt nach einem Abriss, ob bezahlt wurde', async () => {
    const z = make(), go = async (mode: FakeZvt['mode'], amount: string) => { dev.mode = 'ok'; const before = (await z.last())!.trace; dev.mode = mode; const h = hooks(), started = Date.now(), c = await code(z.pay(amount, h.h)); dev.mode = 'ok'; return { c, v: await z.check({ amount, started, before, reply: h.approved[0] }) } }
    await z.pay('1', hooks().h)
    // Die Kasse hat die Genehmigung gesehen, das Gerät aber keine Bestätigung bekommen: Es behält den Vorgang nicht.
    const lost = await go('lost', '7'); expect(lost.c).toBe('card_lost'); expect(lost.v.is).toBe('not')
    const late = await go('late', '8'); expect(late.c).toBe('card_lost'); expect(late.v).toMatchObject({ is: 'paid', reply: { amount: '8.00' } })
    const mute = await go('mute', '9'); expect(mute.c).toBe('card_lost'); expect(mute.v).toMatchObject({ is: 'paid', reply: { amount: '9.00' } }); expect((await go('muteno', '9')).v.is).toBe('not')
  })
  it('findet das Gerät auf diesem Rechner von selbst', async () => {
    const hit = await search([dev.port, 1], async (s) => { const z = await new Zvt(s, { connect: 1000, idle: 1000 }).state(); return z.need === 'offline' ? undefined : { ...s, tid: z.tid } }, false)
    expect(hit).toEqual([{ host: '127.0.0.1', port: dev.port, tid: '62349876' }])
    expect(['192.168.1.5', '10.0.0.1', '172.20.1.1', '172.40.1.1', '8.8.8.8'].map(isPrivate)).toEqual([true, true, true, false, false])
    const n = (address: string) => ({ x: [{ address, family: 'IPv4', internal: false } as never] }); expect(neighbours(n('192.168.7.20'))).toHaveLength(253); expect(neighbours(n('84.12.3.4'))).toEqual([])
  })
})

describe('SumUp', () => {
  let s: FakeSumUp, a: SumUpAccess
  beforeEach(async () => { s = await fakeSumUp(); a = await new SumUp({ key: s.key }, fetch, s.url).connect(`${s.code.slice(0, 4)}-${s.code.slice(4)}`.toLowerCase()) })
  afterEach(() => s.stop())
  const make = () => new SumUp(a, fetch, s.url)
  it('koppelt das Gerät mit Schlüssel und Code und findet den Händler selbst', async () => {
    expect(a).toMatchObject({ merchant: 'MTEST123', name: 'SumUp Solo' })
    expect((await new SumUp({ key: s.key }, fetch, s.url).connect('')).reader).toBe(a.reader)
    expect(await code(new SumUp({ key: 'falsch' }, fetch, s.url).connect(s.code))).toBe('card_key'); expect(await code(new SumUp({ key: s.key }, fetch, s.url).connect('AAAA0000'))).toBe('card_code')
    s.paired = false; expect(await code(new SumUp({ key: s.key }, fetch, s.url).connect(''))).toBe('card_code_need')
  })
  it('bezahlt und erstattet ganz oder teilweise', async () => {
    const h = hooks(), r = await make().pay('12.30', h.h); expect(r).toMatchObject({ ok: true, amount: '12.30', brand: 'MASTERCARD', kind: 'credit', pan: '************4242' }); expect(h.sent[0]).toMatch(/^NR-/); expect(h.steps).toContain('pin')
    const b = hooks(); expect(await make().refund('2.30', r, false, b.h)).toMatchObject({ ok: true, amount: '2.30' }); expect(s.txs[0].refunded_amount).toBeCloseTo(2.3)
    expect(await code(make().refund('12.30', r, false, hooks().h))).toBe('card_declined:impossible')
    s.mode = 'drop'; const c = hooks(), started = Date.now(); expect(await code(make().refund('3', r, false, c.h))).toBe('card_lost'); expect((await make().check({ amount: '3', started, ref: c.sent.at(-1) })).is).toBe('paid')
  })
  it('erkennt Ablehnung, Weggehen, Abbruch und verlorene Antworten', async () => {
    s.mode = 'decline'; expect(await code(make().pay('5', hooks().h))).toBe('card_declined:declined'); s.mode = 'silent'; expect(await code(make().pay('5', hooks().h))).toBe('card_declined:canceled')
    s.mode = 'hold'; const h = hooks(); setTimeout(() => h.stop.abort(), 120); expect(await code(make().pay('5', h.h))).toBe('card_declined:canceled')
    s.mode = 'busy'; expect(await code(make().pay('5', hooks().h))).toBe('card_declined:busy'); s.mode = 'offline'; expect(await code(make().pay('5', hooks().h))).toBe('card_offline'); expect((await make().state()).need).toBe('offline')
    s.mode = 'drop'; const d = hooks(), started = Date.now(); expect(await code(make().pay('6', d.h))).toBe('card_lost'); expect(await make().check({ amount: '6', started, ref: d.sent.at(-1) })).toMatchObject({ is: 'paid', reply: { amount: '6.00' } })
    s.mode = 'dropno'; const e = hooks(); expect(await code(make().pay('6', e.h))).toBe('card_lost'); expect((await make().check({ amount: '6', started: Date.now(), ref: e.sent.at(-1) })).is).toBe('unsure'); expect((await make().check({ amount: '6', started: Date.now() - 5000, ref: e.sent.at(-1) })).is).toBe('not')
  })
})
