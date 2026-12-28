import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { localToday } from '../src/core/calc.ts'
import { ericHost, nodeProc } from '../src/elster/eric.ts'
import { elsterAnswer, elsterCheck, elsterFolder, elsterOn, elsterSend, elsterTest, elsterView } from '../src/service/elster.ts'
import { archiveExport } from '../src/service/exports.ts'
import { type ElsterTask } from '../src/service/types.ts'
import { fileVat, saveVatOwn, vatPage } from '../src/service/vat.ts'
import { code, fake, left, mk, Q, ready, report, send, YEAR } from './elster-helpers.ts'
import { behave, fakeFolder, GOOD_PIN, seen } from './fake-eric.ts'
import { newApp, tempDir, unzip } from './service-helpers.ts'

describe('Abbruch', () => {
  it('gilt vor dem Senden als nicht gesendet', async () => {
    const { app, dir } = await ready({ crash: 'check' }); await mk(app, '2026-02-10', '1000'); expect(await code(() => elsterCheck(app, Q))).toBe('elster_crash')
    behave(dir, {}); const { key } = await elsterCheck(app, Q); behave(dir, { crash: 'check' }); expect(await elsterSend(app, Q, GOOD_PIN, key)).toMatchObject({ state: 'failed', reason: 'elster_crash' }); expect(seen(dir)).toEqual([]); expect(left()).toEqual([])
  })
  it('bleibt nach dem Senden offen, bis ein Mensch entscheidet', async () => {
    const { app, dir } = await ready({}); await mk(app, '2026-02-10', '1000'); const { key } = await elsterCheck(app, Q); behave(dir, { crash: 'after' })
    const op = await elsterSend(app, Q, GOOD_PIN, key); expect(op).toMatchObject({ state: 'unknown', reason: 'elster_unclear', returnId: null }); expect(seen(dir)).toHaveLength(1)
    behave(dir, {}); expect(await code(() => send(app))).toBe('elster_open'); expect(await code(() => fileVat(app, '2026-Q1'))).toBe('elster_open'); expect(seen(dir)).toHaveLength(1); expect(report(app).filed).toEqual([])
    // Angekommen: Der Zeitraum zählt mit genau den Zahlen von damals, auch wenn seither etwas dazukam.
    await mk(app, '2026-02-12', '10'); expect(elsterAnswer(app, op.id, true)).toMatchObject({ state: 'sent', ticket: null, reason: 'manual' }); expect(report(app).filed[0].result).toBe('190.00'); expect(elsterAnswer(app, op.id, false).state).toBe('sent')
    expect(app.db.verify().problems).toEqual([])
  })
  it('lässt nach „nicht angekommen“ neu senden', async () => {
    const { app, dir } = await ready({ send: 610101271, server: null }); await mk(app, '2026-02-10', '1000'); const op = await send(app); expect(op.state).toBe('unknown'); expect(elsterAnswer(app, op.id, false)).toMatchObject({ state: 'failed', reason: 'elster_missing' })
    behave(dir, {}); expect((await send(app)).state).toBe('sent'); expect(seen(dir)).toHaveLength(2)
  })
  it('wartet nicht ewig', async () => {
    const { app, dir } = await ready({}, { host: { limit: { check: 1500, send: 2500 } } }); await mk(app, '2026-02-10', '1000'); const { key } = await elsterCheck(app, Q)
    behave(dir, { hang: 'after' }); expect(await elsterSend(app, Q, GOOD_PIN, key)).toMatchObject({ state: 'unknown' }); behave(dir, { hang: 'check' }); expect(await code(() => elsterCheck(app, Q))).toBe('elster_crash'); expect(left()).toEqual([])
  })
  it('ordnet nach einem Neustart, was offen blieb', async () => {
    const { app, dataDir } = await ready(); const put = (period: string, sent: boolean, test: number) => { const id = app.db.run("INSERT INTO elster_ops (kind, period, test, state, data, xml, created_at) VALUES ('return',?,?,'open',?,'<x/>','2026-05-01T10:00:00.000Z')", period, test, JSON.stringify({ corrected: false, taxNo: '1', snap: { kz: {}, result: '0.00', items: {} } })); if (sent) app.db.run("UPDATE elster_ops SET sent_at = '2026-05-01T10:00:01.000Z' WHERE id = ?", id) }
    put('2026-Q1', true, 0); put('2026-Q2', false, 0); put('2026-Q3', true, 1); app.close()
    const again = newApp({ dataDir, setup: false, elster: fake() }); expect(again.db.all('SELECT state, reason FROM elster_ops ORDER BY id')).toEqual([{ state: 'unknown', reason: 'elster_unclear' }, { state: 'failed', reason: 'elster_stopped' }, { state: 'failed', reason: 'elster_unclear' }])
  })
  it('sendet nie zweimal zugleich', async () => {
    const { app, dir } = await ready(); await mk(app, '2026-02-10', '1000'); const { key } = await elsterCheck(app, Q)
    const r = await Promise.allSettled([elsterSend(app, Q, GOOD_PIN, key), elsterSend(app, Q, GOOD_PIN, key)]); expect(r.map((x) => x.status)).toEqual(['fulfilled', 'rejected']); expect(seen(dir)).toHaveLength(1)
  })
})

describe('Test, Sondervorauszahlung und Dauerfristverlängerung', () => {
  it('markiert Testsendungen und lässt den Zeitraum offen', async () => {
    const { app, dir } = await ready(); await mk(app, '2026-02-10', '1000'); elsterTest(app, true); expect(await send(app)).toMatchObject({ state: 'sent', test: true, returnId: null }); expect(seen(dir)[0].xml).toContain('<Testmerker>700000004</Testmerker>'); expect(report(app).filed).toEqual([])
    elsterTest(app, false); expect(await send(app)).toMatchObject({ state: 'sent', test: false, corrected: false }); expect(seen(dir)[1].xml).not.toContain('Testmerker')
  })
  it('erinnert nicht an eine Sondervorauszahlung aus der Zeit vor dem Programm', async () => {
    const { app } = await ready({}, { rule: { period: 'month', extended: true }, since: '2026-09' }), y = new Date().getFullYear(), past = localToday() > `${y}-02-10`
    if (y === 2026 && past) expect(elsterView(app, report(app, '2026-09'))!.special).toBeNull()
  })
  it('meldet die Sondervorauszahlung und trägt sie ein', async () => {
    const { app, dir } = await ready({}, { rule: { period: 'month', extended: true }, since: '2026-01' }); saveVatOwn(app, { kz: '65', amount: '110', note: 'x', from: '2026-01', each: false })
    const v = elsterView(app, report(app, '2026-01'))!; expect(v).toMatchObject({ ready: true, year: true, ask: null }); if (YEAR === 2026) expect(v.special).toEqual({ year: 2026, amount: null, due: '2026-02-10' })
    const T: ElsterTask = { kind: 'special', year: 2026, amount: '1234,56'.replace(',', '.') }, c = await elsterCheck(app, T); expect(c.amount).toBe('1234.00'); expect(await elsterSend(app, T, GOOD_PIN, c.key)).toMatchObject({ kind: 'special', state: 'sent', returnId: null })
    expect(seen(dir)[0].xml).toContain('<Kz38>1234</Kz38>'); expect(vatPage(app, '2026-01').setup.special).toMatchObject({ 2026: '1234.00' })
    // Im Folgejahr steht hier schon dessen eigene Sondervorauszahlung.
    if (YEAR === 2026) expect(elsterView(app, report(app, '2026-01'))!.special).toBeNull()
    expect(await code(() => elsterCheck(app, T))).toBe('elster_same'); expect(await elsterCheck(app, { ...T, amount: '1500' })).toMatchObject({ corrected: true }); expect(await code(() => elsterCheck(app, { kind: 'extension', year: 2026 }))).toBe('elster_rule')
  })
  it('beantragt die Dauerfristverlängerung im Vierteljahr einmal', async () => {
    const { app, dir } = await ready({}, { rule: { extended: true } }); if (YEAR === 2026) expect(elsterView(app, report(app))).toMatchObject({ special: null, ask: 2026 })
    const T: ElsterTask = { kind: 'extension', year: 2026 }; expect((await send(app, T)).state).toBe('sent'); expect(seen(dir)[0].xml).toContain('Dauerfristverlaengerung'); expect(elsterView(app, report(app))!.ask).toBeNull(); expect(await code(() => elsterCheck(app, T))).toBe('elster_same')
    expect(await code(() => elsterCheck(app, { kind: 'special', year: 2026, amount: '1' }))).toBe('elster_rule')
  })
  it('sagt, wenn ERiC das Jahr nicht kennt', async () => {
    const dir = fakeFolder(tempDir(), {}, [2024]), { app } = await ready(); await elsterFolder(app, dir); expect(await code(() => elsterCheck(app, Q))).toBe('elster_year'); expect(elsterView(app, report(app))!.year).toBe(false)
  })
})

it('legt Nachricht, Antwort und Protokoll ins Archiv', async () => {
  const { app } = await ready(); await mk(app, '2026-02-10', '1000'); const op = await send(app), y = localToday().slice(0, 4), a = archiveExport(app, `${y}-01-01`, `${y}-12-31`), files = unzip(a.zip), names = Object.keys(files)
  for (const e of ['.xml', '_Antwort.xml', '.pdf']) expect(names).toContain(`ELSTER/UStVA_2026-Q1_${op.id}${e}`)
  expect(Buffer.from(files['elster.csv']).toString()).toContain('et000000000000004711'); expect(Buffer.from(files['index.xml']).toString()).toContain('elster.csv')
})
it('zeigt frühere Sendungen auch nach dem Ausschalten', async () => {
  const { app } = await ready(); await mk(app, '2026-02-10', '1000'); await send(app); elsterOn(app, false); expect(elsterView(app, report(app))).toMatchObject({ ready: false, special: null, ask: null, ops: [{ state: 'sent' }] })
})
it('findet im echten Prozess ohne passende Bibliothek einen verständlichen Fehler', async () => {
  const app = newApp({ elster: ericHost(nodeProc(resolve('src/elster/worker.ts')), { can: true }) }); elsterOn(app, true); expect(await code(() => elsterFolder(app, fakeFolder(tempDir())))).toBe('eric_load')
})
