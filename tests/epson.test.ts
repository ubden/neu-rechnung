import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { AppError } from '../src/core/errors.ts'
import type { App } from '../src/service/app.ts'
import { sell } from '../src/service/sale.ts'
import { inTurn, receipts, tillClose, tillEpson, tillFind, tillPins, tillPinsDone, tillResume, tillRetire, tillRetry, tillRows, tillSetup, tillStart, tillState, tillUnblock, tseExport } from '../src/service/till.ts'
import { pinPdf, tillExport, tillNotice } from '../src/service/tillexport.ts'
import { localToday } from '../src/core/calc.ts'
import { fakeEpson, type FakeEpson } from './fake-epson.ts'
import { newApp, tempDir } from './service-helpers.ts'

let dev: FakeEpson
beforeAll(async () => { dev = await fakeEpson() })
afterAll(() => dev.stop())
beforeEach(() => { dev.reset(); dev.mode = 'ok'; dev.lose = null; dev.calls.length = 0 })
const open: App[] = []
afterEach(() => { for (const a of open.splice(0)) try { a.close() } catch { /* schon geschlossen */ } })
const code = async (p: Promise<unknown>) => { try { await p; return 'ok' } catch (e) { return e instanceof AppError ? e.code : String(e) } }
const start = (dataDir?: string) => { const app = newApp({ devices: { epson: [dev.port], zvt: [], lan: false }, dataDir }); app.savePrefs({ modules: [...app.prefs().modules, 'till'] }); open.push(app); return app }
const at = () => ({ host: '127.0.0.1', port: dev.port })
const till = async (dataDir?: string) => { const app = start(dataDir); await tillEpson(app, at()); return app }
const cart = (gross: string) => [{ name: 'Kaffee', qty: '1', gross, taxCase: 'S19' as const }]
const quiet = (app: App) => inTurn(app, () => undefined)

describe('TSE von Epson', () => {
  it('findet das Gerät und richtet es ohne Eingaben ein', async () => {
    const app = start(), [f] = await tillFind(app); expect(f).toMatchObject({ state: 'new', certId: 'BSI-K-TR-0000-2026', until: '2031-05-31' })
    const s = await tillEpson(app, f); expect(s).toMatchObject({ ready: true, pins: true, tse: { device: true, until: '2031-05-31', expires: false } }); expect([...dev.clients]).toContain(s.register)
    const p = await tillPins(app); expect([p!.puk, p!.admin, p!.pin]).toEqual([dev.puk, dev.admin, dev.pin]); expect((await pinPdf(app)).bytes.length).toBeGreaterThan(5000)
    await tillPinsDone(app); expect(await tillPins(app)).toBeNull(); expect(tillState(app).pins).toBe(false)
    // Danach bleibt nur die PIN für den täglichen Betrieb.
    const kept = await app.opt.secrets.decrypt(app.setting<string>('till_secrets')!); expect(kept).toContain(dev.pin!); expect(kept).not.toContain(dev.admin!); expect(kept).not.toContain(dev.puk!)
    expect(tillNotice(app)[0].rows).toContainEqual(['tn_tsekind', 'USB-Stick'])
  })
  it('signiert Verkäufe und druckt einen vollständigen QR-Code', async () => {
    const app = await till(); await tillStart(app); const s = await sell(app, { lines: cart('11.90'), pay: 'cash' }); expect(s.outage).toBeFalsy()
    const [b] = receipts(app, 1), t = dev.txs.at(-1)!; expect(dev.check(t)).toBe(true); expect(b.tse).toMatchObject({ tx: 1, counter: 2, signature: t.signature, data: 'Beleg^11.90_0.00_0.00_0.00_0.00^11.90:Bar' })
    const q = b.tse.qr!.split(';'); expect(q).toHaveLength(12); expect(q.slice(0, 4)).toEqual(['V0', tillState(app).register, 'Kassenbeleg-V1', b.tse.data]); expect(q[6]).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.000Z$/); expect(q.slice(8, 10)).toEqual(['ecdsa-plain-SHA256', 'unixTime'])
    await quiet(app); expect(dev.started.size).toBe(0); expect(app.db.verify().problems).toEqual([])
  })
  it('holt Selbsttest, Anmeldung und Uhrzeit am Morgen von selbst nach', async () => {
    const app = await till(); await sell(app, { lines: cart('5'), pay: 'cash' }); await quiet(app); dev.morning(); dev.calls.length = 0
    expect((await sell(app, { lines: cart('5'), pay: 'cash' })).outage).toBeFalsy(); expect(dev.calls).toContain('RunTSESelfTest'); expect(dev.calls).toContain('AuthenticateUserForTimeAdmin'); expect(tillState(app).outage).toBeNull()
  })
  it('klärt Vorgänge, deren Antwort verloren ging', async () => {
    const app = await till(); await sell(app, { lines: cart('1'), pay: 'cash' }); await quiet(app)
    // Der Abschluss kam an, nur die Antwort fehlt: Die Signatur wird noch einmal abgeholt, der Beleg ist vollständig.
    dev.lose = 'FinishTransaction'; expect((await sell(app, { lines: cart('2'), pay: 'cash' })).outage).toBeFalsy(); expect(receipts(app, 2)[0].tse).toMatchObject({ tx: 2, signature: dev.txs.at(-1)!.signature }); await quiet(app)
    // Der Beginn kam an, die Kasse kennt aber keine Nummer: Der Verkauf läuft ohne Signatur weiter, der offene Vorgang wird als Abbruch beendet.
    dev.lose = 'StartTransaction'; expect((await sell(app, { lines: cart('3'), pay: 'cash' })).outage).toBe(true); await quiet(app); expect(dev.started.size).toBe(1)
    await tillRetry(app); await quiet(app); expect(dev.started.size).toBe(0); expect(tillRows(app)[0]).toMatchObject({ kind: 'abort', signed: true }); expect(tillState(app).outage).toBeNull(); expect(app.db.verify().problems).toEqual([])
  })
  it('verkauft ohne Stick weiter und holt die Signatur nach', async () => {
    const app = await till(); await tillStart(app); dev.mode = 'missing'
    expect((await sell(app, { lines: cart('4'), pay: 'cash' })).outage).toBe(true); expect(tillState(app).outage?.reason).toBe('tse_missing'); dev.mode = 'ok'
    await tillRetry(app); expect(dev.started.size).toBe(0); expect(receipts(app, 1)[0].tse).toMatchObject({ tx: 1, signature: dev.txs.at(-1)!.signature, error: 'tse_missing' })
  })
  it('bringt nach einem Absturz den begonnenen Vorgang zu Ende', async () => {
    const dir = tempDir(), app = await till(dir); await tillStart(app); app.close()
    const next = start(dir); await tillResume(next); expect(dev.started.size).toBe(0); expect(tillRows(next)[0]).toMatchObject({ kind: 'abort', signed: true })
  })
  it('gibt die Daten nur mit der Admin-PIN heraus und kennt den Weg über den PUK', async () => {
    const app = await till(); await sell(app, { lines: cart('7'), pay: 'cash' }); await tillClose(app, {}); const today = localToday(), admin = dev.admin!
    // Solange das PIN-Blatt noch nicht abgehakt ist, muss niemand etwas eintippen.
    expect((await tseExport(app)).length).toBe(1536); await tillPinsDone(app)
    expect(await code(tseExport(app))).toBe('tse_need_pin'); expect(await code(tillExport(app, today, today, true, '1'))).toBe('tse_pin_left'); expect(tillState(app).outage).toBeNull(); expect((await tillExport(app, today, today, true, admin)).tse).toBe(true)
    for (const x of ['tse_pin_left', 'tse_pin_left', 'tse_blocked']) expect(await code(tseExport(app, '1'))).toBe(x)
    expect(await code(tseExport(app, admin))).toBe('tse_blocked'); expect(await code(tillUnblock(app, '1'))).toBe('tse_pin_left')
    const old = dev.puk!; await tillUnblock(app, old); expect((await tillPins(app))!.admin).toBe(dev.admin); expect(dev.admin).not.toBe(admin); expect((await tseExport(app)).length).toBe(1536)
    for (const x of ['tse_pin_left', 'tse_pin_left', 'tse_puk_blocked', 'tse_puk_blocked']) expect(await code(tillUnblock(app, '1'))).toBe(x)
    dev.mode = 'missing'; expect((await tillExport(app, today, today, true)).tse).toBe(false)
  })
  it('setzt ein abgebrochenes Einrichten mit denselben PINs fort', async () => {
    const app = start(); dev.lose = 'SetUp'; expect(await code(tillEpson(app, at()))).toBe('tse_offline'); const puk = dev.puk
    expect((await tillEpson(app, at())).ready).toBe(true); expect(dev.puk).toBe(puk); expect(dev.calls.filter((c) => c.startsWith('SetUp ')).length + dev.calls.filter((c) => c === 'SetUp').length).toBe(1)
  })
  it('zieht mit der TSE um und verlangt dann die PINs', async () => {
    const app = await till(); dev.move(); expect(await code(tillEpson(app, at()))).toBe('ok'); await tillPinsDone(app)
    dev.move(); expect(await code(tillEpson(app, at()))).toBe('tse_need_pins'); expect((await tillEpson(app, { ...at(), admin: dev.admin, pin: dev.pin })).ready).toBe(true); expect((await sell(app, { lines: cart('5'), pay: 'cash' })).outage).toBeFalsy()
    // Eine Neuinstallation kennt die TSE nicht und braucht das PIN-Blatt.
    app.close(); const other = start(); expect(await code(tillEpson(other, at()))).toBe('tse_used'); expect(await code(tillEpson(other, { ...at(), admin: dev.admin, pin: dev.pin }))).toBe('ok')
  })
  it('sagt, was fehlt, und lässt sich stilllegen', async () => {
    const app = start(); dev.mode = 'missing'; expect((await tillFind(app))[0].state).toBe('missing'); expect(await code(tillEpson(app, at()))).toBe('tse_missing')
    dev.mode = 'used'; expect(await code(tillEpson(app, at()))).toBe('tse_busy'); dev.mode = 'down'; expect(await tillFind(app)).toEqual([]); expect(await code(tillEpson(app, at()))).toBe('tse_offline'); expect(await code(tillEpson(app, { host: 'a b' }))).toBe('card_host')
    dev.mode = 'ok'; await tillEpson(app, at()); expect(await code(tillSetup(app, 'x', 'y'))).toBe('till_other_tse'); await tillRetire(app); expect(tillState(app).ready).toBe(false); expect(dev.calls.some((c) => /Disable|Deregister/.test(c))).toBe(false)
    // Dieselbe TSE darf eine neue Kasse bekommen, das PIN-Blatt war noch nicht abgehakt.
    expect((await tillEpson(app, at())).register).toMatch(/-2$/)
  })
})
