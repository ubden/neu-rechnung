/** Telefon-App: Was ohne Netz liegen bleibt, kommt genau einmal an, und der Hintergrunddienst hebt nur Programmdateien auf. */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { build } from 'esbuild'
import { ready } from './server-helpers.ts'
import { newApp } from './service-helpers.ts'
import { saveTime } from '../src/service/times.ts'

describe('Nachreichen', () => {
  let s: Awaited<ReturnType<typeof ready>>
  beforeAll(async () => { s = await ready(); await s.owner.api('prefsSave', { modules: ['time'] }) }); afterAll(() => s.stop())
  const PNG = new Uint8Array(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64'))
  it('legt denselben Zeiteintrag beim zweiten Versuch nicht noch einmal an', async () => {
    const mia = await s.join('Mia Mit', { role: 'staff' }), once = randomUUID(), x = { customer: 'Muster GmbH', activity: 'Montage', billable: true, date: '2027-01-15', minutes: 90, once }
    const ids = await Promise.all(Array.from({ length: 8 }, () => mia.api<number>('timeSave', x))); expect(new Set(ids).size).toBe(1)
    expect(await mia.api('timeSave', x)).toBe(ids[0]); expect((await mia.api<{ rows: unknown[] }>('times')).rows).toHaveLength(1)
    // Das Kennzeichen einer anderen Person öffnet deren Eintrag nicht.
    const otto = await s.join('Otto Mit', { role: 'staff' }), r = await otto.post('/api/timeSave', [x]); expect(r.value).not.toBe(ids[0]); expect((await otto.api<{ rows: unknown[] }>('times')).rows).toHaveLength(0)
    // Ohne oder mit unbrauchbarem Kennzeichen zählt jeder Aufruf.
    for (const m of [undefined, '', 'x', 5, "'; DROP TABLE times; --"]) await mia.api('timeSave', { ...x, once: m }); expect((await mia.api<{ rows: unknown[] }>('times')).rows).toHaveLength(6)
  })
  it('nimmt dasselbe Foto nur einmal an', async () => {
    const mia = await s.join('Mara Mit', { role: 'staff' }), f = [{ name: 'Foto.png', bytes: PNG }]
    expect(await mia.api('incomingImport', f)).toMatchObject([{ status: 'imported' }]); expect(await mia.api('incomingImport', f)).toMatchObject([{ status: 'duplicate' }])
  })
  it('nennt der Seite Beschreibung und Bild und schickt beides mit dem richtigen Typ', async () => {
    const page = await (await s.owner.get('/')).text(); expect(page).toContain('rel="manifest"'); expect(page).toContain('apple-touch-icon'); expect(await s.owner.auth('phone')).toEqual({ qr: null })
  })
})
it('ergänzt bei Einträgen vom Telefon den üblichen Stundensatz', () => {
  const app = newApp(), base = { customer: 'Muster GmbH', activity: 'Montage', billable: true, date: '2027-01-15', minutes: 60 }
  saveTime(app, { ...base, rate: '85.00' }); const id = saveTime(app, { ...base, once: randomUUID() }); expect(app.db.get('SELECT rate FROM times WHERE id = ?', id)).toEqual({ rate: '85' }); app.close()
})

type Hit = { respondWith(r: Response | Promise<Response>): void; waitUntil(p: Promise<unknown>): void; request: { url: string; method: string; mode: string; formData?: () => Promise<FormData> } }
describe('Hintergrunddienst', () => {
  /** Führt den gebauten Dienst mit nachgebauter Browser-Umgebung aus. */
  async function worker(net: (url: string) => Promise<Response>) {
    const out = await build({ entryPoints: ['src/ui/sw.ts'], bundle: true, write: false, format: 'iife', platform: 'browser', define: { FILES: '["/assets/a-1.js"]', BUILD: '"neu"' } })
    const on = new Map<string, (e: Hit) => void>(), store = new Map<string, Map<string, Response>>([['programm-alt', new Map()], ['fremd', new Map()]]), pathOf = (r: string | { url: string }) => new URL(typeof r === 'string' ? r : r.url, 'https://nr.test').pathname
    const caches = {
      open: async (n: string) => { const m = store.get(n) ?? new Map<string, Response>(); store.set(n, m); return { addAll: async (l: { url: string }[]) => { for (const r of l) m.set(pathOf(r), await net(pathOf(r))) } } },
      keys: async () => [...store.keys()], delete: async (n: string) => store.delete(n), match: async (r: string, o: { cacheName: string }) => store.get(o.cacheName)?.get(pathOf(r))?.clone(),
    }
    class Req { url: string; constructor(u: string) { this.url = new URL(u, 'https://nr.test').href } }
    new Function('self', 'caches', 'fetch', 'Request', 'location', 'setTimeout', out.outputFiles[0].text)({ addEventListener: (t: string, f: (e: Hit) => void) => on.set(t, f), clients: { claim: async () => undefined } }, caches, (r: string | { url: string }) => net(pathOf(r)), Req, { origin: 'https://nr.test' }, (f: (x: unknown) => void, _ms: number, x: unknown) => setTimeout(f, 30, x))
    const life = async (t: string) => { let p: Promise<unknown> = Promise.resolve(); on.get(t)!({ waitUntil: (x: Promise<unknown>) => { p = x } } as Hit); await p }
    const ask = async (path: string, o: { method?: string; mode?: string } = {}) => { let r: Response | Promise<Response> | undefined; on.get('fetch')!({ request: { url: `https://nr.test${path}`, method: 'GET', mode: 'cors', ...o }, respondWith: (x) => { r = x }, waitUntil: () => undefined }); return r === undefined ? null : (await r).text() }
    return { life, ask, store }
  }
  it('hält nur Programmdateien bereit, nie Daten', async () => {
    let up = true; const net = vi.fn(async (p: string) => { if (!up) throw new TypeError('offline'); return new Response(`netz ${p}`) }), w = await worker(net)
    await w.life('install'); await w.life('activate'); expect([...w.store.keys()].sort()).toEqual(['fremd', 'programm-neu']); expect([...w.store.get('programm-neu')!.keys()]).toEqual(['/', '/assets/a-1.js'])
    expect(await w.ask('/', { mode: 'navigate' })).toBe('netz /'); expect(await w.ask('/assets/a-1.js')).toBe('netz /assets/a-1.js')
    for (const p of ['/api/docs', '/datei/abc', '/ereignisse', '/gesund', '/hochladen', '/assets/fremd.js']) expect(await w.ask(p)).toBeNull()
    expect(await w.ask('/datei/abc?ansicht', { mode: 'navigate' })).toBeNull(); expect(await w.ask('/api/docSave', { method: 'POST' })).toBeNull()
    up = false; const n = net.mock.calls.length; expect(await w.ask('/', { mode: 'navigate' })).toBe('netz /'); expect(await w.ask('/assets/a-1.js')).toBe('netz /assets/a-1.js'); expect(net.mock.calls.length).toBe(n + 1)
  })
  it('zeigt die Seite vom Gerät, wenn der Server hängt oder der Vermittler davor einen Fehler meldet', async () => {
    let how: 'ok' | 'hang' | 'bad' = 'ok'; const w = await worker(async (p) => (how === 'hang' ? new Promise<Response>(() => undefined) : new Response(how === 'bad' ? 'Bad Gateway' : `netz ${p}`, { status: how === 'bad' ? 502 : 200 })))
    await w.life('install'); how = 'hang'; expect(await w.ask('/', { mode: 'navigate' })).toBe('netz /'); how = 'bad'; expect(await w.ask('/', { mode: 'navigate' })).toBe('netz /')
  })
})
it('beschreibt die App mit Bildern, die es gibt', () => {
  const m = JSON.parse(readFileSync('packaging/web/manifest.webmanifest', 'utf8')) as { icons: { src: string; sizes: string }[]; share_target: { action: string } }
  for (const i of m.icons) { const b = readFileSync(`packaging/web${i.src}`); expect(`${b.readUInt32BE(16)}x${b.readUInt32BE(20)}`).toBe(i.sizes) }
  expect(existsSync('packaging/web/icon-180.png')).toBe(true); expect(readFileSync('src/ui/sw.ts', 'utf8')).toContain(`'${m.share_target.action}'`)
})
