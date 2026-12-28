/** ELSTER auf dem Server: Den Ordner von ERiC bestimmt nur der Betreiber, senden darf nur, wer abschließen darf, und die PIN bleibt nirgends stehen */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, expect, it } from 'vitest'
import type { ElsterCheck, ElsterOp, ElsterState, ElsterTask, ElsterView } from '../src/service/types.ts'
import { fake, mk, PFX, Q } from './elster-helpers.ts'
import { fakeFolder, GOOD_PIN, seen } from './fake-eric.ts'
import { company } from './helpers.ts'
import { ready } from './server-helpers.ts'
import { tempDir } from './service-helpers.ts'

const code = (p: Promise<unknown>) => p.then(() => 'ok', (e: { code?: string }) => e.code ?? String(e))
const dir = fakeFolder(tempDir()), RULE = { year: 2026, rule: { period: 'quarter', basis: 'soll', extended: false }, since: '2026-Q1' }
let s: Awaited<ReturnType<typeof ready>>
beforeAll(async () => {
  s = await ready({ elster: fake({ folder: dir }) }); await s.owner.api('companySave', { ...company, taxNumber: '198/815/08152', zip: '80331', city: 'München' }); await s.owner.api('vatRule', RULE)
  await mk(s.firms.all()[0].app, '2026-02-10', '1000')
}, 120_000)
afterAll(() => s.stop())
const files = (d: string): string[] => readdirSync(d).flatMap((n) => { const f = join(d, n); return statSync(f).isDirectory() ? files(f) : [f] })
const view = async (c = s.owner) => (await c.api<{ elster: ElsterView | null }>('vat', '2026-Q1')).elster

it('nimmt den Ordner des Betreibers und lässt sonst niemanden einrichten', async () => {
  const books = await s.join('Bea Buch', { role: 'books' }), staff = await s.join('Mia Mit', { role: 'staff' })
  for (const c of [books, staff]) for (const [n, ...a] of [['elsterOn', true], ['elsterMaker', '12345'], ['elsterFolder'], ['elsterCert'], ['elsterTest', true]] as [string, ...unknown[]][]) expect(await code(c.api(n, ...a))).toBe('no_right')
  expect(await s.owner.api<ElsterState>('elster')).toMatchObject({ here: true, server: true, on: false, ready: false }); expect(await view()).toBeNull()
  await s.owner.api('elsterOn', true); await s.owner.api('elsterMaker', '12345')
  // Ein mitgeschickter Ordner zählt nicht, geprüft wird der aus NR_ERIC.
  expect(await s.owner.api<ElsterState>('elsterFolder', tempDir())).toMatchObject({ eric: { version: '45.2.6.0' } })
  const t = await s.owner.upload('firma.pfx', PFX), r = await s.owner.post('/api/elsterCert', [], { 'x-dateien': t }); expect(r.value).toMatchObject({ ready: true, maker: '…45', cert: { name: 'firma.pfx' } })
  const all = JSON.stringify(r.value); expect(all).not.toContain('12345'); expect(all).not.toContain(dir.replaceAll('\\', '\\\\'))
})
it('sendet nur für Leute, die abschließen dürfen, und jede Person bestätigt den Hinweis selbst', async () => {
  const books = await s.join('Bodo Buch', { role: 'books' }), office = await s.join('Olga Office', { role: 'office' }), staff = await s.join('Max Mit', { role: 'staff' })
  for (const c of [office, staff]) for (const [n, ...a] of [['elsterCheck', Q], ['elsterSend', Q, GOOD_PIN, 'x'], ['elsterAnswer', 1, true], ['elsterAgree']] as [string, ...unknown[]][]) expect(await code(c.api(n, ...a))).toBe('no_right')
  await s.owner.api('elsterAgree'); const c = await books.api<ElsterCheck>('elsterCheck', Q); expect(c).toMatchObject({ read: false, errors: [], amount: '190.00' })
  expect(await code(books.api('elsterSend', Q, GOOD_PIN, c.key))).toBe('elster_read'); await books.api('elsterAgree')
  expect(await books.api<ElsterOp>('elsterSend', Q, GOOD_PIN, c.key)).toMatchObject({ state: 'sent', pdf: true }); expect(seen(dir)).toHaveLength(1)
  expect(await view(books)).toMatchObject({ ready: true, ops: [{ state: 'sent' }] })
})
it('lässt zwei gleichzeitige Klicks nur einmal senden', async () => {
  await mk(s.firms.all()[0].app, '2026-03-10', '500'); const c = await s.owner.api<ElsterCheck>('elsterCheck', Q), n = seen(dir).length
  const r = await Promise.all([1, 2, 3].map(() => code(s.owner.api('elsterSend', Q, GOOD_PIN, c.key)))); expect(r.filter((x) => x === 'ok')).toHaveLength(1); expect(seen(dir)).toHaveLength(n + 1)
})
it('zeigt dem Prüfer nur seine Jahre und keine Knöpfe', async () => {
  const until = new Date(Date.now() + 90 * 864e5).toISOString().slice(0, 10), now = await s.join('Petra Prüfer', { role: 'auditor', years: [2026], until }), old = await s.join('Otto Prüfer', { role: 'auditor', years: [2025], until })
  const id = (await view())!.ops[0].id; expect(await view(now)).toMatchObject({ ready: false, special: null, ask: null }); expect((await view(now))!.ops.length).toBeGreaterThan(0); expect(await code(old.api('vat', '2026-Q1'))).toBe('not_found')
  expect(await code(now.api('elsterPdf', id))).toBe('ok'); expect(await code(old.api('elsterPdf', id))).not.toBe('ok')
  for (const c of [now, old]) expect(await code(c.api('elsterCheck', Q))).toBe('no_right')
})
it('schreibt PIN, Hersteller-ID und Zertifikat nirgends lesbar hin', () => {
  expect(s.logs).toEqual([]); const raw = [GOOD_PIN, Buffer.from(PFX).toString('base64').slice(0, 60)]
  for (const f of files(s.dataDir)) { const b = readFileSync(f).toString('latin1'); for (const x of raw) expect(b.includes(x), f).toBe(false) }
})
it('bietet ohne Ordner vom Betreiber nichts an', async () => {
  const x = await ready(); try {
    expect(await x.owner.api<ElsterState>('elster')).toMatchObject({ here: false, ready: false }); expect(await code(x.owner.api('elsterOn', true))).toBe('elster_here'); expect(await code(x.owner.api('elsterCheck', Q satisfies ElsterTask))).toMatch(/^elster_/)
  } finally { await x.stop() }
}, 60_000)
