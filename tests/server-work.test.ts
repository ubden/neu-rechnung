/** Der Server bei der Arbeit: mehrere Fenster und Firmen, viele Personen zugleich, Belege vom Handy, Hintergrundarbeit, Start als Programm */
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { crc32, deflateSync } from 'node:zlib'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { MeasureData } from '../src/core/measure.ts'
import { turn } from '../src/pdf/photo.ts'
import type { ImportResult } from '../src/service/incoming.ts'
import { procedureFacts } from '../src/service/procedure.ts'
import type { AppState, DocDetail, DocSummary, IncomingDetail, IncomingSummary, MeasureDetail, ProcedureState, Recurring } from '../src/service/types.ts'
import { company, doc, line } from './helpers.ts'
import { Client, PASSWORD, ready } from './server-helpers.ts'
import { onPg, tempDir } from './service-helpers.ts'

const code = (p: Promise<unknown>) => p.then(() => 'ok', (e: { code?: string }) => e.code ?? String(e)), wait = (ms: number) => new Promise((ok) => { setTimeout(ok, ms) })
const today = new Date().toLocaleDateString('sv-SE'), fresh = (o: Parameters<typeof doc>[0] = {}) => doc({ date: today, serviceDate: today, dueDate: undefined, ...o })
let s: Awaited<ReturnType<typeof ready>>
beforeAll(async () => { s = await ready() }, 120_000)
afterAll(async () => { await s.stop() })

function png(w: number, h: number): Uint8Array {
  const part = (type: string, data: Buffer) => { const b = Buffer.concat([Buffer.from(type), data]), n = Buffer.alloc(4), c = Buffer.alloc(4); n.writeUInt32BE(data.length); c.writeUInt32BE(crc32(b)); return Buffer.concat([n, b, c]) }
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 0
  return new Uint8Array(Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), part('IHDR', head), part('IDAT', deflateSync(Buffer.alloc((w + 1) * h, 200))), part('IEND', Buffer.alloc(0))]))
}
/** Kopf eines Fotos vom Handy. Drehung 6 heißt: hochkant gehalten. */
function jpeg(orientation: number, le = false): Uint8Array {
  const u16 = (n: number) => (le ? [n & 255, n >> 8] : [n >> 8, n & 255]), tiff = [...(le ? [0x49, 0x49] : [0x4d, 0x4d]), ...u16(42), ...(le ? [8, 0, 0, 0] : [0, 0, 0, 8]), ...u16(1), ...u16(0x0112), ...u16(3), ...(le ? [1, 0, 0, 0] : [0, 0, 0, 1]), ...u16(orientation), 0, 0, 0, 0, 0, 0], exif = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff]
  return new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0, exif.length + 2, ...exif, 0xff, 0xc0, 0, 11, 8, 0, 60, 0, 80, 1, 1, 0x11, 0, 0xff, 0xd9])
}

describe('Mehrere Fenster', () => {
  it('lässt jedes Fenster bei seiner Firma, auch wenn ein anderes wechselt', async () => {
    const first = s.staff.firms()[0].id, boss = s.client(); await boss.auth('login', { login: 'ina', password: PASSWORD })
    await boss.api('docSave', fresh({ intro: 'nur in der ersten' })); await boss.api('companyAdd'); await boss.api('companySave', { ...company, name: 'Zweite GmbH' })
    const second = s.staff.firms().find((f) => f.name === 'Zweite GmbH')!.id
    // Die Sitzung steht jetzt auf der zweiten Firma. Das andere Fenster nennt weiter die erste.
    const here = await boss.post('/api/docs', []), there = await boss.post('/api/docs', [], { 'x-firma': first }); expect(here.value).toEqual([]); expect((there.value as DocSummary[]).length).toBe(1)
    const saved = await boss.post('/api/docSave', [fresh({ intro: 'aus dem alten Fenster' })], { 'x-firma': first }); expect(saved.ok).toBe(true)
    expect(((await boss.post('/api/docs', [], { 'x-firma': second })).value as unknown[]).length).toBe(0); expect(((await boss.post('/api/docs', [], { 'x-firma': first })).value as unknown[]).length).toBe(2)
    expect((await boss.api<AppState>('state')).companies.find((c) => c.active)?.id).toBe(second)
    // Wer in einer Firma nicht arbeitet, kommt auch über die Angabe nicht hinein.
    const olga = await s.join('Olga Office', { role: 'office' }); expect((await olga.post('/api/docs', [], { 'x-firma': second })).error?.code).toBe('no_firm'); expect((await olga.post('/api/docs', [], { 'x-firma': '../../etc' })).error?.code).toBe('no_firm')
    // Meldungen über Änderungen kommen nur dort an, wo dieselbe Firma offen ist und die Person sie öffnen darf.
    await wait(1700); const hear = async (c: Client, tab: string, firm: string) => { const ac = new AbortController(), r = await fetch(`${s.base}/ereignisse?tab=${tab}&firma=${firm}`, { headers: { cookie: c.cookie }, signal: ac.signal }), rd = r.body!.getReader(); let text = ''; void (async () => { try { for (;;) { const v = await rd.read(); if (v.done) break; text += Buffer.from(v.value).toString() } } catch { /* beendet */ } })(); return () => { ac.abort(); return text.includes('event: neu') } }
    const spy = await hear(olga, 'a', second), same = await hear(boss, 'b', second), old = await hear(boss, 'c', first); await boss.post('/api/docSave', [fresh()], { 'x-firma': second, 'x-tab': 'd' }); await wait(1900); expect([spy(), same(), old()]).toEqual([false, true, false])
  })
})

describe('Zu zweit am selben Stück', () => {
  it('schreibt keinen Stand fest, den die Person nicht gesehen hat', async () => {
    const olga = await s.join('Otto Office', { role: 'office' }), id = await s.owner.api<number>('docSave', fresh()), seen = await olga.api<DocDetail>('doc', id)
    await s.owner.api('docSave', { ...seen.data, lines: [line({ unitPrice: '999' })] }, id, seen.rev)
    expect(await code(olga.api('docFinalize', id, seen.rev))).toBe('draft_changed'); expect((await s.owner.api<DocDetail>('doc', id)).status).toBe('draft')
    const now = await olga.api<DocDetail>('doc', id); await olga.api('docFinalize', id, now.rev); expect((await s.owner.api<DocDetail>('doc', id)).status).toBe('final')
  })
  it('überschreibt kein Aufmaß', async () => {
    await s.owner.api('prefsSave', { modules: ['quotes', 'measure', 'expenses'] }); const mia = await s.join('Mia Mit', { role: 'staff' }), id = await s.owner.api<number>('measureNew'), x = await s.owner.api<MeasureDetail>('measure', id), d = (title: string): MeasureData => ({ ...x.data, title })
    const y = await mia.api<MeasureDetail>('measure', id), at = await s.owner.api<string>('measureSave', id, d('Ina'), x.at); expect(at > x.at).toBe(true); expect(await code(mia.api('measureSave', id, d('Mia'), y.at))).toBe('draft_changed')
    expect((await mia.api<MeasureDetail>('measure', id)).data.title).toBe('Ina'); await mia.api('measureSave', id, d('Mia'), at); expect((await mia.api<MeasureDetail>('measure', id)).data.title).toBe('Mia')
  })
})

describe('Belege vom Handy', () => {
  it('erkennt, wie das Handy gehalten wurde', () => { for (const le of [false, true]) { expect(turn(jpeg(6, le))).toBe(90); expect(turn(jpeg(3, le))).toBe(180); expect(turn(jpeg(8, le))).toBe(270); expect(turn(jpeg(1, le))).toBe(0) } expect(turn(png(2, 2))).toBe(0); for (let n = 0; n < 60; n++) expect(() => turn(jpeg(6).slice(0, n))).not.toThrow() })
  it('nimmt ein Foto an, ohne dass die Person den Eingang sieht', async () => {
    const mia = await s.join('Mara Mit', { role: 'staff' }), send = (name: string, bytes: Uint8Array) => mia.api<ImportResult[]>('incomingImport', [{ name, bytes }]), a = png(120, 80), [r] = await send('Tankbeleg.png', a); expect(r.status).toBe('imported')
    expect(await code(mia.api('incoming'))).toBe('no_right'); expect((await send('noch einmal.png', a))[0].status).toBe('duplicate'); expect((await send('quer.jpg', jpeg(6)))[0].status).toBe('imported')
    const list = await s.owner.api<IncomingSummary[]>('incoming'); expect(list.map((x) => x.name).sort()).toEqual(['Tankbeleg.pdf', 'quer.pdf'])
    const x = await s.owner.api<IncomingDetail>('incomingGet', list.find((k) => k.name === 'quer.pdf')!.id); expect(x.isPdf).toBe(true)
    const bytes = Buffer.from((await s.owner.api<{ bytes: Uint8Array }>('incomingBytes', x.id)).bytes); expect(bytes.subarray(0, 5).toString()).toBe('%PDF-'); expect(bytes.includes(Buffer.from(jpeg(6)))).toBe(true)
    expect((await send('kaputt.png', new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2])))[0].status).toBe('error')
  })
})

it('vergibt bei vielen Personen zugleich jede Nummer genau einmal', async () => {
  const people = [s.owner, ...await Promise.all(Array.from({ length: 7 }, (_, i) => s.join(`Person${i} Test`, { role: 'office' })))], before = (await s.owner.api<DocSummary[]>('docs', { status: 'final' })).length
  const made = (await Promise.all(people.map(async (p, i) => { const n: string[] = []; for (let k = 0; k < 4; k++) { const id = await p.api<number>('docSave', fresh({ lines: [line({ name: `Arbeit ${i}-${k}` })] })); await p.api('docFinalize', id, (await p.api<DocDetail>('doc', id)).rev); n.push((await p.api<DocDetail>('doc', id)).number!) } return n }))).flat()
  expect(new Set(made).size).toBe(32); const all = (await s.owner.api<DocSummary[]>('docs', { status: 'final' })).map((d) => Number(d.number!.match(/\d+$/)![0])).sort((a, b) => a - b); expect(all).toHaveLength(before + 32); expect(all.at(-1)! - all[0]).toBe(all.length - 1)
  const { app } = s.firms.load(s.staff.firms()[0].id); expect(app.db.verify().ok).toBe(true); expect(s.logs).toEqual([])
}, 180_000)

it('schreibt Personen und Rollen in die Verfahrensdokumentation und merkt, wenn sich daran etwas ändert', async () => {
  const state = () => s.owner.api<ProcedureState>('records').then((r) => (r as unknown as { procedure: ProcedureState }).procedure), p = await state(); expect(p.server).toBe(true)
  await s.owner.api('procedureSave', { ...p.answers, responsible: 'Ina Haber' }); expect((await state()).changed).toEqual([])
  // Eine Betriebsprüfung ist nur zu Gast.
  await s.join('Petra Prüfer', { role: 'auditor', years: [2026], until: '2099-12-31' }); expect((await state()).changed).toEqual([])
  const x = await s.join('Karl Kontor', { role: 'office' }); expect((await state()).changed).toEqual(['people'])
  const { app } = s.firms.load(s.staff.firms()[0].id), f = procedureFacts(app); expect(f.people!.find((y) => y.name.startsWith('Karl'))).toEqual({ name: `Karl Kontor (${x.login})`, role: 'office' }); expect(f.place).toMatchObject(onPg ? { server: 'PostgreSQL', split: true } : { server: 'SQLite', split: false })
}, 60_000)

it('erledigt Wiederkehrendes, Sicherung und Prüfung ohne offenen Browser', async () => {
  const r = { name: 'Wartung', interval: 'monthly', next_date: today, end_date: null, active: 1, data: fresh() } satisfies Partial<Recurring> & object
  await s.owner.api('recurringSave', r); const drafts = async () => (await s.owner.api<DocSummary[]>('docs', { status: 'draft' })).length, n = await drafts(); await s.jobs.tick(); expect(await drafts()).toBe(n + 1)
  // Dieselbe Runde gleich noch einmal legt nichts doppelt an.
  await s.jobs.tick(); expect(await drafts()).toBe(n + 1)
  const found: string[] = [], look = (d: string) => { for (const e of readdirSync(d, { withFileTypes: true })) if (e.isDirectory()) look(join(d, e.name)); else found.push(e.name) }; look(s.dataDir); expect(found.filter((f) => f.endsWith('.nrbackup')).length).toBeGreaterThanOrEqual(1); expect(s.logs).toEqual([])
}, 60_000)

// Als eigenes Programm mit eigenen Dateien. Mit PostgreSQL startet es die Prüfung auf GitHub, dort gibt es eine echte Datenbank.
describe.skipIf(onPg)('Start als Programm', () => {
  const dir = tempDir(), ui = join(dir, 'ui'); mkdirSync(ui, { recursive: true }); writeFileSync(join(ui, 'index.html'), '<!doctype html><title>x</title>')
  const start = (args: string[] = [], env: Record<string, string> = {}) => { const p = spawn(process.execPath, [resolve('src/server/main.ts'), ...args], { env: { ...process.env, NR_DATA: join(dir, 'daten'), NR_PORT: '0', NR_UI: ui, NODE_NO_WARNINGS: '1', ...env } }), out = { text: '' }; for (const x of [p.stdout, p.stderr]) x.on('data', (b: Buffer) => { out.text += b.toString() }); const over = once(p, 'exit').then(([c]) => c as number | null); return { p, out, over, until: async (re: RegExp) => { for (let i = 0; i < 300; i++) { const m = re.exec(out.text); if (m) return m; await wait(100) } throw new Error(`Kommt nicht: ${re}\n${out.text}`) } } }
  it('richtet sich ein, hält andere fern und hilft Ausgesperrten', async () => {
    const a = start(); const [, url] = await a.until(/läuft: (http:\/\/localhost:\d+)/), [, setup] = await a.until(/Einrichtungscode: (\S+)/); expect((await fetch(`${url}/gesund`)).status).toBe(200)
    const c = new Client(url); await c.auth('setup', { code: setup, name: 'Ina Haber', login: 'ina', password: PASSWORD }); await c.api('companySave', company); await c.api('docSave', fresh())
    const b = start(); expect(await b.over).toBe(1); expect(b.out.text).toContain('schon ein anderer Server'); const l = start(['--link', 'ina']); expect(await l.over).toBe(1); expect(l.out.text).toContain('zuerst den Server beenden')
    a.p.kill('SIGTERM'); const end = await a.over; if (process.platform !== 'win32') { expect(end).toBe(0); expect(a.out.text).toContain('wird beendet') }
    const k = start(['--link', 'ina']); expect(await k.over).toBe(0); const token = /zugang\/([\w-]+)/.exec(k.out.text)![1], no = start(['--link', 'niemand']); expect(await no.over).toBe(1); expect(no.out.text).toContain('gibt es nicht')
    const d = start(), [, again] = await d.until(/läuft: (http:\/\/localhost:\d+)/); expect(d.out.text).not.toContain('Einrichtungscode'); const e = new Client(again); await e.auth('linkUse', token, `${PASSWORD}-neu`); expect((await e.api<DocSummary[]>('docs')).length).toBe(1); d.p.kill('SIGTERM'); await d.over
  }, 120_000)
  it('nimmt keine unsicheren Angaben', async () => {
    const bad = async (env: Record<string, string>) => { const x = start([], { NR_DATA: join(dir, 'andere'), ...env }); expect(await x.over).toBe(1); return x.out.text }
    const [a, b, c, d] = await Promise.all([bad({ NR_URL: 'http://rechnung.example.de' }), bad({ NR_URL: 'https://rechnung.example.de/pfad' }), bad({ NR_PORT: 'abc' }), bad({ NR_UI: join(dir, 'fehlt') })])
    expect(a).toContain('https://'); expect(b).toContain('ohne Pfad'); expect(c).toContain('NR_PORT'); expect(d).toContain('Oberfläche fehlt'); expect(existsSync(join(dir, 'andere'))).toBe(false)
  }, 60_000)
})
