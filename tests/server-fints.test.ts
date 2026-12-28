/** Kontoabruf auf dem Server: wer verbinden und wer abrufen darf, welche Adressen zu bleiben und der tägliche Abruf ohne offenen Browser */
import { afterAll, beforeAll, expect, it } from 'vitest'
import type { FintsState, FintsStep } from '../src/service/types.ts'
import { OWN } from './bank-samples.ts'
import { fakeBank, type FakeBank } from './fake-fints.ts'
import { ready } from './server-helpers.ts'

const code = (p: Promise<unknown>) => p.then(() => 'ok', (e: { code?: string }) => e.code ?? String(e)), day = (n: number) => new Date(Date.now() - n * 86400e3).toISOString().slice(0, 10)
/** Eine Adresse im Internet. Der Test leitet sie auf die nachgebaute Bank um, der Server prüft sie vorher wie jede andere. */
const PUBLIC = 'https://93.184.216.34/fints'
let s: Awaited<ReturnType<typeof ready>>, b: FakeBank
beforeAll(async () => {
  b = await fakeBank({ sca: { login: false, statements: false }, accounts: [{ iban: OWN, name: 'Geschäftskonto', tx: [{ date: day(5), amount: '119.00', name: 'Kunde A' }, { date: day(3), amount: '-20.00', name: 'Laden B' }] }] })
  s = await ready({ fetch: ((u: string | URL, i?: RequestInit) => (String(u) === PUBLIC ? fetch(b.url, i) : Promise.reject(new Error('Kein Netz im Test')))) as typeof fetch })
}, 120_000)
afterAll(async () => { await s.stop(); await b.stop() })
const input = (o = {}) => ({ iban: OWN, url: PUBLIC, login: b.login, pin: b.pin, keep: false, ...o })

it('richtet nur ein, wer Einstellungen ändern darf, und erreicht keine Adresse im Inneren', async () => {
  const books = await s.join('Bea Buch', { role: 'books' }), staff = await s.join('Mia Mit', { role: 'staff' })
  for (const c of [books, staff]) { expect(await code(c.api('fintsOn', true))).toBe('no_right'); expect(await code(c.api('fintsConnect', input()))).toBe('no_right') }
  for (const call of ['fints', 'fintsFetch', 'fintsAnswer', 'fintsStop', 'fintsDaily']) expect(await code(staff.api(call, 'b1'))).toBe('no_right')
  await s.owner.api('fintsOn', true); await s.owner.api('fintsNumber', b.product)
  for (const url of ['https://127.0.0.1/fints', 'https://169.254.169.254/fints', 'https://[::1].example/']) expect(['address_closed', 'fints_url']).toContain(await code(s.owner.api('fintsConnect', input({ url }))))
  expect(b.requests).toBe(0)
  expect(await s.owner.api<FintsStep>('fintsConnect', input())).toMatchObject({ ask: 'done', added: 2 })
  // Buchhaltung holt ab, sieht aber weder PIN noch Nummer.
  expect(await books.api<FintsStep>('fintsFetch', 'b1', { pin: b.pin })).toMatchObject({ ask: 'done', added: 0, known: 2 })
  const seen = JSON.stringify(await books.api<FintsState>('fints')); expect(seen).not.toContain(b.pin); expect(seen).not.toContain(b.product); expect(seen).toContain(b.product.slice(-4))
  expect(await code(books.api('fintsOff', 'b1'))).toBe('no_right')
})
it('holt täglich ab, ohne dass jemand angemeldet ist, und nur einmal am Tag', async () => {
  await s.owner.api('fintsFetch', 'b1', { pin: b.pin, keep: true }); const n = b.requests; expect(await s.owner.api('fintsDaily')).toBeNull(); expect(b.requests).toBe(n)
  const app = s.firms.all()[0].app, set = app.setting<{ links: { next?: string }[] }>('fints')!; set.links[0].next = new Date(Date.now() - 1000).toISOString(); app.db.tx(() => { app.setSetting('fints', set) })
  b.accounts[0].tx.push({ date: day(0), amount: '50.00', name: 'Kunde C' }); await s.jobs.tick(); expect(b.requests).toBeGreaterThan(n)
  const rows = await s.owner.api<{ rows: { amount: string }[] }>('bank', {}); expect(rows.rows.map((r) => r.amount)).toContain('50.00')
  const m = b.requests; await s.jobs.tick(); expect(await s.owner.api('fintsDaily')).toBeNull(); expect(b.requests).toBe(m); expect(s.logs).toEqual([])
})
