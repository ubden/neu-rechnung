import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { balanced, bon, cashOf, closingSums, docLines, flat, localIso, notes, part, processData, qrText, reversed, tillText, validRegister, vatKey, type Bon } from '../src/core/till.ts'
import { AppError } from '../src/core/errors.ts'
import { tradeModules, tradeOf, toggled, TRADES, USUAL } from '../src/core/modules.ts'
import { Fiskaly, type Access } from '../src/tse/fiskaly.ts'
import { doc, line } from './helpers.ts'
import { fakeFiskaly, type FakeTse } from './fake-fiskaly.ts'

const base = { kind: 'sale' as const, start: '2026-12-24T10:00:00+01:00', end: '2026-12-24T10:00:05+01:00', operator: 'Ayla', sw: '0' }
const cash = (amount: string) => [{ type: 'Bar' as const, name: 'Bar', amount }]
const code = async (p: Promise<unknown>) => { try { await p; return 'ok' } catch (e) { return e instanceof AppError ? e.code : String(e) } }

describe('Kassenbeleg', () => {
  it('bildet die Vorgangsdaten wie in den Beispielen des Anhangs I', () => {
    const p = (lines: Bon['lines'], pays: Bon['pays'], type: Bon['type'] = 'Beleg') => processData(bon({ ...base, type, lines, pays }))
    expect(p([flat('Ware', 'Umsatz', '100', [part(1, '100')])], cash('100.00'))).toBe('Beleg^100.00_0.00_0.00_0.00_0.00^100.00:Bar')
    expect(p([flat('Rechnung', 'Forderungsaufloesung', '100')], cash('100.00'))).toBe('Beleg^0.00_0.00_0.00_0.00_100.00^100.00:Bar')
    expect(p([flat('Zur Bank', 'Geldtransit', '-100')], cash('-100.00'))).toBe('Beleg^0.00_0.00_0.00_0.00_-100.00^-100.00:Bar')
    expect(p([flat('Büromaterial', 'Auszahlung', '-50', [part(1, '-50')])], cash('-50.00'))).toBe('Beleg^-50.00_0.00_0.00_0.00_0.00^-50.00:Bar')
    expect(p([flat('Ware', 'Umsatz', '100', [part(1, '100')]), flat('Rechnung', 'Forderungsentstehung', '-100')], [])).toBe('Beleg^100.00_0.00_0.00_0.00_-100.00^')
    expect(p([flat('Ware', 'Umsatz', '100', [part(1, '100')])], [], 'AVBelegabbruch')).toBe('AVBelegabbruch^0.00_0.00_0.00_0.00_0.00^')
    expect(p([flat('A', 'Umsatz', '60', [part(2, '60')]), flat('B', 'Umsatz', '10', [part(vatKey('MARGIN_USED'), '10')])], [{ type: 'Unbar', name: 'Karte', amount: '40.00' }, ...cash('30.00')])).toBe('Beleg^0.00_60.00_0.00_0.00_10.00^30.00:Bar_40.00:Unbar')
  })
  it('setzt den Prüfwert wie im veröffentlichten Muster zusammen', () => {
    expect(qrText({ register: '955002-00', type: 'Kassenbeleg-V1', data: 'Beleg^0.00_2.55_0.00_0.00_0.00^2.55:Bar', tx: 18, counter: 112, start: '2019-07-10T18:41:04.000Z', end: '2019-07-10T18:41:04.000Z', algorithm: 'ecdsa-plain-SHA256', timeFormat: 'unixTime', signature: 'MEQC==', publicKey: 'BHhW=' }))
      .toBe('V0;955002-00;Kassenbeleg-V1;Beleg^0.00_2.55_0.00_0.00_0.00^2.55:Bar;18;112;2019-07-10T18:41:04.000Z;2019-07-10T18:41:04.000Z;ecdsa-plain-SHA256;unixTime;MEQC==;BHhW=')
  })
  it('übernimmt Beträge, Rabatt und Pfand aus dem Beleg und geht immer auf', () => {
    const d = doc({ prices: 'gross', lines: [line({ name: 'Apfelsaft', qty: '3', gross: '1.99', taxCase: 'S7' }), line({ name: 'Tasse', qty: '1', gross: '9.99', taxCase: 'S19', discountPct: '10' }), line({ name: 'Pfand Apfelsaft', qty: '3', gross: '0.15', taxCase: 'S7' })] })
    const l = docLines(d), b = bon({ ...base, lines: l, pays: cash('15.41') })
    expect(l.map((x) => x.gv)).toEqual(['Umsatz', 'Umsatz', 'Pfand'])
    expect(b.gross).toBe('15.41'); expect(balanced(b)).toBe(true)
    expect(b.vat).toEqual([{ key: 1, gross: '8.99', net: '7.55', tax: '1.44' }, { key: 2, gross: '6.42', net: '6.00', tax: '0.42' }])
    expect(l[1].parts!.map((p) => [p.type, p.gross])).toEqual([['base_amount', '9.99'], ['discount', '-1.00']])
    const back = docLines({ ...d, kind: 'credit_note' })
    expect(back.map((x) => [x.gv, x.qty, x.vat[0].gross])).toEqual([['Umsatz', '-3', '-5.97'], ['Umsatz', '-1', '-8.99'], ['PfandRueckzahlung', '-3', '-0.45']])
    const undo = bon({ ...base, ...reversed(b) })
    expect(undo.gross).toBe('-15.41'); expect(cashOf(undo)).toBe('-15.41')
  })
  it('summiert den Tag, zählt Abbrüche nicht mit und zeigt Steuer nur auf Umsätze', () => {
    const list = [bon({ ...base, kind: 'opening', lines: [flat('Anfangsbestand', 'Anfangsbestand', '50')], pays: cash('50.00') }), bon({ ...base, lines: [flat('Ware', 'Umsatz', '11.9', [part(1, '11.9')])], pays: cash('11.90') }), bon({ ...base, lines: [flat('Ware', 'Umsatz', '10.7', [part(2, '10.7')])], pays: [{ type: 'Unbar', name: 'Karte', amount: '10.70' }] }), bon({ ...base, kind: 'abort', type: 'AVBelegabbruch', lines: [flat('Ware', 'Umsatz', '99', [part(1, '99')])], pays: [] })]
    const s = closingSums(list.map((b, i) => ({ bon: b, signed: i !== 1 })))
    expect([s.cash, s.total, s.turnover, s.receipts, s.sales, s.aborted, s.unsigned]).toEqual(['61.90', '72.60', '22.60', 3, 2, 1, 1])
    expect(s.vat).toEqual([{ key: 1, gross: '11.90', net: '10.00', tax: '1.90' }, { key: 2, gross: '10.70', net: '10.00', tax: '0.70' }])
    expect(s.cases.reduce((a, c) => a + Number(c.gross), 0)).toBeCloseTo(Number(s.total), 2)
  })
  it('schlägt passende Scheine vor und prüft die Kassennummer', () => {
    expect(notes('15.41')).toEqual(['20.00', '50.00', '100.00', '200.00']); expect(notes('3.20')).toEqual(['5.00', '10.00', '20.00', '50.00']); expect(notes('20.00')).toEqual(['50.00', '100.00', '200.00'])
    expect(['NR-1A2B3C4D-1', 'A/1', 'A_1', ' A', ''].map(validRegister)).toEqual([true, false, false, false, false])
    expect(localIso(new Date('2026-07-01T10:00:00Z'))).toMatch(/^2026-07-01T\d\d:00:00[+-]\d\d:\d\d$/)
    expect(tillText({ nr: 7, register: 'NR-1', start: base.start, end: base.end, outage: 'tse_offline', pays: [] }).join()).toContain('TSE ausgefallen')
  })
  it('bleibt ausgeschaltet, bis jemand die Kasse ausdrücklich wählt', () => {
    expect(Object.values(TRADES).some((t) => (t as readonly string[]).includes('till'))).toBe(false); expect(USUAL).not.toContain('till')
    expect(tradeOf([...USUAL, 'till'])).toBe('all'); expect(tradeModules('service', ['till', 'stock'])).toContain('till')
    expect(toggled(['bank'], 'till', true)).toEqual(['bank', 'quick_sale', 'till']); expect(toggled(['quick_sale', 'till'], 'quick_sale', false)).toEqual([])
  })
})

describe('Cloud-TSE', () => {
  let fake: FakeTse, saved: Access
  const make = (a: Access) => new Fiskaly(a, fetch, fake.url)
  beforeAll(async () => { fake = await fakeFiskaly() })
  afterAll(() => fake.stop())
  it('richtet sich in der verlangten Reihenfolge ein und signiert', async () => {
    const t = make({ key: fake.key, secret: fake.secret }), info = await t.setup('NR-TEST-1', async (a) => { saved = structuredClone(a) })
    expect(fake.calls).toEqual(['POST /auth', 'PUT /tss/:id', 'GET /tss/:id', 'PATCH /tss/:id UNINITIALIZED', 'PATCH /tss/:id/admin', 'POST /tss/:id/admin/auth', 'PATCH /tss/:id INITIALIZED', 'PUT /tss/:id/client/:id', 'POST /tss/:id/admin/logout', 'GET /tss/:id'])
    expect(info).toMatchObject({ algorithm: 'ecdsa-plain-SHA256', timeFormat: 'unixTime', test: true, certId: 'BSI-K-TR-0000-2026' }); expect(info.serial).toMatch(/^[0-9a-f]{64}$/)
    const id = crypto.randomUUID(), s = await t.start(id), data = 'Beleg^11.90_0.00_0.00_0.00_0.00^11.90:Bar', r = await t.finish(id, 'Kassenbeleg-V1', data)
    expect(r.tx).toBe(s.tx); expect(r.start).toBe(s.start)
    expect(r.qr).toBe(qrText({ register: 'NR-TEST-1', type: 'Kassenbeleg-V1', data, tx: r.tx, counter: r.counter, start: r.start, end: r.end, algorithm: info.algorithm, timeFormat: info.timeFormat, signature: r.signature, publicKey: info.publicKey }))
    // Die Wiederholung liefert dieselbe Signatur, nicht einen zweiten Vorgang.
    expect(await t.finish(id, 'Kassenbeleg-V1', data)).toEqual(r)
    const tss = [...fake.tss.values()][0]; expect(fake.check(tss.txs.get(id)!, tss)).toBe(true)
    const tar = Buffer.from(await t.export()); expect(tar.subarray(257, 262).toString()).toBe('ustar'); expect(tar.toString()).toContain(data)
  })
  it('macht nach einem Abbruch beim Einrichten dort weiter, wo es stehen blieb', async () => {
    const half = { ...saved, client: undefined }, n = fake.tss.size
    await make(half).setup('NR-TEST-2', async (a) => { saved = structuredClone(a) })
    expect(fake.tss.size).toBe(n); expect(saved.client).toBeTruthy()
  })
  it('unterscheidet Ausfall, falschen Zugang und defekte TSE und erneuert abgelaufene Zugänge', async () => {
    const t = make(saved)
    fake.tokens.clear(); expect(await code(t.start(crypto.randomUUID()))).toBe('ok')
    fake.tokens.clear(); expect(await code(t.start(crypto.randomUUID()))).toBe('ok')
    fake.mode = 'down'; expect(await code(t.start(crypto.randomUUID()))).toBe('tse_offline')
    fake.mode = 'broken'; expect(await code(t.start(crypto.randomUUID()))).toBe('tse_broken')
    fake.mode = 'denied'; expect(await code(make({ ...saved }).info())).toBe('tse_auth')
    fake.mode = 'ok'; expect(await code(make({ ...saved, secret: 'x' }).info())).toBe('tse_auth')
  })
})
