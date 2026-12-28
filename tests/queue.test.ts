/** Warteschlange auf dem Telefon: was liegen bleibt, wann es abgeht und dass nichts bei der falschen Person oder Firma landet */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { build } from 'esbuild'
import { fakeIndexedDb } from './fake-idb.ts'

type Hit = { url: string; headers: Record<string, string>; body: unknown[] }
type Later = typeof import('../src/ui/later.ts')
type Net = typeof import('../src/ui/net.ts')
type Queue = typeof import('../src/ui/queue.ts')
const JPG = (n: number) => ({ name: `Foto ${n}.jpg`, bytes: new Uint8Array([0xff, 0xd8, 0xff, n]) }), mia = { id: 'mia', name: 'Mia', firm: 'f1', firmName: 'Eins', receipt: true, time: true }
const ok = (value: unknown) => new Response(JSON.stringify({ ok: true, value })), no = (code: string) => new Response(JSON.stringify({ ok: false, error: { code } }))
let hits: Hit[], answer: (h: Hit) => Response | Promise<Response>, store: Map<string, string>
/** Ein eigenes Fenster: Speicher und Warteschlange sind gemeinsam, alles andere hat jedes für sich. */
async function open(): Promise<{ later: Later; net: Net; queue: Queue }> { vi.resetModules(); return { later: await import('../src/ui/later.ts'), net: await import('../src/ui/net.ts'), queue: await import('../src/ui/queue.ts') } }
beforeEach(() => {
  hits = []; answer = () => ok([{ status: 'imported' }]); store = new Map()
  const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v) }, removeItem: (k: string) => { store.delete(k) } }
  vi.stubGlobal('window', {}); vi.stubGlobal('document', { querySelector: () => ({}), hidden: false }); vi.stubGlobal('localStorage', storage); vi.stubGlobal('sessionStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined })
  vi.stubGlobal('location', { hash: '', reload: vi.fn() }); vi.stubGlobal('navigator', { locks: { request: async (_n: string, _o: object, f: (l: object) => unknown) => f({}) } }); vi.stubGlobal('indexedDB', fakeIndexedDb())
  vi.stubGlobal('fetch', async (url: string, i: { headers: Record<string, string>; body: string }) => { const h = { url, headers: i.headers, body: JSON.parse(i.body) as unknown[] }; hits.push(h); return answer(h) })
})
const ids = async (q: Queue) => (await q.all()).map((w) => (w.kind === 'receipt' ? w.name : w.time.customer))

describe('Warteschlange', () => {
  it('schickt nach einer Unterbrechung alles genau einmal und dabei jedes Mal dieselben Bytes', async () => {
    const { later, queue } = await open(); later.keepPerson(mia); await later.laterFiles([JPG(1), JPG(2)]); await later.laterTime({ customer: 'Muster GmbH', minutes: 30, once: '11111111-1111-4111-8111-111111111111' })
    answer = () => { throw new TypeError('Failed to fetch') }; expect(await later.sendLater()).toBe(0); expect(hits).toHaveLength(1); expect((await queue.all()).every((w) => !w.fault && !w.tries)).toBe(true)
    answer = () => new Response('<h1>502 Bad Gateway</h1>', { status: 502 }); expect(await later.sendLater()).toBe(0); expect(hits).toHaveLength(2); expect(await queue.all()).toHaveLength(3)
    answer = (h) => ok(h.url.endsWith('timeSave') ? 7 : [{ status: 'imported' }]); expect(await later.sendLater()).toBe(3); expect(await queue.all()).toEqual([]); expect(hits.slice(0, 3).map((h) => JSON.stringify(h.body)).every((b, _i, l) => b === l[0])).toBe(true)
    expect(hits.at(-1)).toMatchObject({ url: '/api/timeSave', headers: { 'x-person': 'mia', 'x-firma': 'f1' }, body: [{ customer: 'Muster GmbH', once: '11111111-1111-4111-8111-111111111111' }] })
  })
  it('hebt ein geteiltes Foto verkleinert auf, bevor es das erste Mal reist', async () => {
    const { later, queue } = await open(); later.keepPerson(mia); await queue.put({ id: 'g', at: '1', user: '', firm: '', firmName: '', kind: 'receipt', ...JPG(3) }); expect(await later.sendLater()).toBe(0); expect(hits).toEqual([])
    answer = () => { throw new TypeError('weg') }; await later.take(await queue.all()); expect(await queue.all()).toMatchObject([{ user: 'mia', firm: 'f1', small: true }])
  })
  it('lässt sich von einem unklaren Fehler nicht aufhalten und gibt nach fünf Versuchen auf', async () => {
    const { later, queue } = await open(); later.keepPerson(mia); await later.laterFiles([JPG(1)]); await later.laterFiles([JPG(2)])
    const first = (await queue.all())[0].id; answer = (h) => (JSON.stringify(h.body).includes('Foto 1') ? new Response('kaputt', { status: 500 }) : ok([{ status: 'duplicate' }]))
    expect(await later.sendLater()).toBe(1); expect(await queue.all()).toMatchObject([{ id: first, tries: 1 }]); for (let i = 0; i < 4; i++) await later.sendLater()
    expect(await queue.all()).toMatchObject([{ id: first, tries: 5, fault: 'unexpected' }]); const n = hits.length; await later.sendLater(); expect(hits).toHaveLength(n)
    answer = () => ok([{ status: 'imported' }]); await later.again((await queue.all())[0]); expect(await queue.all()).toEqual([])
  })
  it('zeigt eine Ablehnung sofort', async () => {
    const { later, queue } = await open(); later.keepPerson(mia); await later.laterFiles([JPG(1)]); answer = () => new Response('zu groß', { status: 413 }); await later.sendLater(); expect(await queue.all()).toMatchObject([{ fault: 'too_big' }]); expect(await later.left()).toBe(1)
  })
  it('wartet bei abgelaufener Anmeldung und hält das Foto fest', async () => {
    const { later, net, queue } = await open(), out = vi.fn(); net.setGate({ out, noFirm: vi.fn(), line: vi.fn() }); net.showPerson('mia'); later.keepPerson(mia); answer = () => no('signed_out')
    const e = await net.brisk('incomingImport', [[JPG(1)]]).catch((x: unknown) => x); expect(e).toMatchObject({ code: 'signed_out' }); expect(out).toHaveBeenCalledTimes(1); expect(later.held(e)).toBe(true); expect(hits[0].headers['x-person']).toBe('mia')
    await later.laterFiles([JPG(1)]); expect(await later.sendLater()).toBe(0); expect(await queue.all()).toMatchObject([{ user: 'mia' }]); expect((await queue.all())[0].tries).toBeUndefined()
  })
  it('schickt nichts, was jemand anderem gehört, und verwechselt keine zwei Fenster', async () => {
    const a = await open(); a.later.keepPerson(mia); const b = await open(); b.later.keepPerson({ ...mia, firm: 'f2', firmName: 'Zwei' })
    expect(a.later.person()?.firm).toBe('f1'); await a.later.laterFiles([JPG(1)]); await b.later.laterFiles([JPG(2)]); expect((await a.queue.all()).map((w) => w.firm).sort()).toEqual(['f1', 'f2'])
    const c = await open(); c.later.keepPerson({ ...mia, id: 'otto' }); expect(await c.later.sendLater()).toBe(0); expect(hits).toEqual([]); expect(await ids(c.queue)).toHaveLength(2)
    expect(await a.later.sendLater()).toBe(2); expect(hits.map((h) => h.headers['x-firma']).sort()).toEqual(['f1', 'f2'])
  })
  it('nennt beim An- und Abmelden keine Person, sonst immer', async () => {
    const { net } = await open(); net.showPerson('mia'); answer = () => ok(null); await net.auth.logout(); await net.auth.team(); await net.call('state', []); expect(hits.map((h) => h.headers['x-person'])).toEqual([undefined, 'mia', 'mia'])
  })
})

describe('Teilen-Menü', () => {
  async function share(files: { name: string; size: number }[], referrer = '') {
    const out = await build({ entryPoints: ['src/ui/sw.ts'], bundle: true, write: false, format: 'iife', platform: 'browser', define: { FILES: '[]', BUILD: '"neu"' } }), on = new Map<string, (e: unknown) => void>()
    new Function('self', 'location', out.outputFiles[0].text)({ addEventListener: (t: string, f: (e: unknown) => void) => on.set(t, f) }, { origin: 'https://nr.test' })
    class Big extends File { constructor(name: string, n: number) { super(['x'], name); Object.defineProperty(this, 'size', { value: n }) } }
    let r: Promise<Response> | undefined; on.get('fetch')!({ request: { url: 'https://nr.test/teilen', method: 'POST', mode: 'navigate', referrer, formData: async () => ({ getAll: () => files.map((f) => new Big(f.name, f.size)) }) }, respondWith: (x: Promise<Response>) => { r = x } })
    const { queue } = await open(); return { to: (await r!).headers.get('location'), names: await ids(queue).catch(() => null) }
  }
  it('nimmt Dateien an, aber keine von fremden Seiten', async () => {
    expect(await share([{ name: 'a.jpg', size: 10 }], 'https://fremd.example/x')).toEqual({ to: 'https://nr.test/', names: [] })
    expect(await share([{ name: 'a.jpg', size: 10 }, { name: 'leer.jpg', size: 0 }])).toEqual({ to: 'https://nr.test/#/receipt', names: ['a.jpg'] })
  })
  it('sagt, wenn etwas nicht mehr passte', async () => {
    expect(await share([{ name: 'a.jpg', size: 90 * 1024 * 1024 }, { name: 'b.jpg', size: 20 * 1024 * 1024 }, { name: 'c.jpg', size: 1024 }])).toEqual({ to: 'https://nr.test/#/receipt/voll', names: ['a.jpg', 'c.jpg'] })
    vi.stubGlobal('indexedDB', fakeIndexedDb(true)); expect(await share([{ name: 'd.jpg', size: 10 }])).toEqual({ to: 'https://nr.test/#/receipt/voll', names: null })
  })
})
