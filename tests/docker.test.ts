/**
 * Prüft einen laufenden Server von außen, so wie ihn jemand nach docs/server.md startet. Läuft nur mit NR_LIVE_URL.
 * NR_LIVE_CODE: Einrichtungscode aus dem Protokoll. Ohne ihn folgt der zweite Teil nach einem Neustart oder einer neuen Version.
 */
import { describe, expect, it } from 'vitest'
import { PDFDocument } from '@cantoo/pdf-lib'
import { DatabaseSync } from 'node:sqlite'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { DocDetail } from '../src/service/types.ts'
import { company, doc } from './helpers.ts'
import { Client, PASSWORD } from './server-helpers.ts'
import { tempDir, unzip } from './service-helpers.ts'

const base = process.env.NR_LIVE_URL, setup = process.env.NR_LIVE_CODE, number = (d: DocDetail) => Number(/(\d+)$/.exec(d.number!)![1])
const signedIn = async (login: string) => { const c = new Client(base!); await c.auth('login', { login, password: PASSWORD }); return c }
const issue = async (c: Client, eformat: 'zugferd' | 'xrechnung-cii') => { const id = await c.api<number>('docSave', doc({ eformat })); await c.api('docFinalize', id); return c.api<DocDetail>('doc', id) }
const load = async (c: Client, url: string) => { const r = await c.get(url); expect(r.status).toBe(200); return new Uint8Array(await r.arrayBuffer()) }

describe.skipIf(!base || !setup)('Frisch gestarteter Server', () => {
  it('richtet ein, schreibt eine Rechnung und lässt eine zweite Person hinein', async () => {
    const owner = new Client(base!); expect((await owner.get('/')).status).toBe(200); expect((await owner.get('/gesund')).status).toBe(200)
    await expect(owner.auth('setup', { code: '000000', name: 'X', login: 'x', password: PASSWORD })).rejects.toThrow()
    await owner.auth('setup', { code: setup, name: 'Ina Haber', login: 'ina', password: PASSWORD }); await owner.api('companySave', company)
    const d = await issue(owner, 'zugferd'); expect(d.status).toBe('final'); const pdf = d.artifacts.find((a) => a.name.endsWith('.pdf'))!, bytes = await owner.api<{ bytes: Uint8Array }>('artifactBytes', pdf.id).then((r) => r.bytes ?? (r as unknown as Uint8Array))
    expect((await PDFDocument.load(bytes)).getPageCount()).toBeGreaterThan(0)
    const x = await issue(owner, 'xrechnung-cii'); expect(number(x)).toBe(number(d) + 1)

    const { link } = await owner.auth<{ link: string }>('memberAdd', { role: 'office', name: 'Olga Büro', login: 'olga' }); expect(link.startsWith(base!)).toBe(true)
    const olga = new Client(base!); await olga.auth('linkUse', link.split('/').at(-1), PASSWORD); expect((await olga.api<unknown[]>('docs')).length).toBe(2); expect((await olga.post('/api/backup', [])).error?.code).toBe('no_right')
    const z = await owner.post('/api/archiveExport', [`${d.date!.slice(0, 4)}-01-01`, `${d.date!.slice(0, 4)}-12-31`]); expect(Object.keys(unzip(await load(owner, z.files![0].url)))).toContain('index.xml')
  })
})
describe.skipIf(!base || !!setup)('Server nach einem Neustart', () => {
  it('kennt Personen und Belege noch, zählt weiter und sichert', async () => {
    const olga = await signedIn('olga'), before = await olga.api<{ id: number; number: string | null }[]>('docs'); expect(before.length).toBeGreaterThanOrEqual(2)
    const top = Math.max(...before.filter((d) => d.number).map((d) => Number(/(\d+)$/.exec(d.number!)![1]))); expect(number(await issue(olga, 'zugferd'))).toBe(top + 1)
    const owner = await signedIn('ina'); expect(await owner.api('verify')).toMatchObject({ ok: true })
    const b = await owner.post('/api/backup', []), file = join(tempDir(), 'x.nrbackup'), bytes = await load(owner, b.files![0].url); writeFileSync(file, bytes)
    const db = new DatabaseSync(file, { readOnly: true }); expect((db.prepare("SELECT count(*) n FROM documents WHERE status = 'final'").get() as { n: number }).n).toBe(before.length + 1); db.close()
    const back = await owner.post('/api/restore', [], { 'x-dateien': await owner.upload('x.nrbackup', bytes) }); expect(back.ok).toBe(true); expect((await owner.api<unknown[]>('docs')).length).toBe(before.length + 1)
  })
})
