/** Umzug vom Rechner auf den Server und zurück: Alles kommt mit, und der alte Stand vergibt keine Nummer mehr. */
import { expect, it } from 'vitest'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createApi, type Host } from '../src/service/api.ts'
import type { App } from '../src/service/app.ts'
import { still } from '../src/service/reads.ts'
import { NEEDS } from '../src/service/rights.ts'
import type { DocDetail } from '../src/service/types.ts'
import { doc } from './helpers.ts'
import { ready, type Client } from './server-helpers.ts'
import { newApp, tempDir } from './service-helpers.ts'

const code = async (run: () => unknown) => { try { await run(); return 'ok' } catch (e) { return (e as { code?: string }).code } }
function desk(app: App, file: string) { const host = { pickSave: async () => file, pickOpen: async () => [file], saveFile: async () => null, printers: async () => [] } as unknown as Host; return createApi(app, host) }
const issue = async (api: { docSave(d: unknown): unknown; docFinalize(id: number): Promise<number> }) => { const id = (await api.docSave(doc({ eformat: 'pdf' }))) as number; await api.docFinalize(id); return id }
const number = (d: DocDetail) => Number(/(\d+)$/.exec(d.number!)![1])

it('zieht auf den Server und wieder zurück', async () => {
  const out = join(tempDir(), 'umzug.nrbackup'), app = newApp(), api = desk(app, out), first = await issue(api as never), nr = number(await api.doc(first))
  await api.moveOut(); expect(existsSync(out)).toBe(true); expect(api.state().moved).toMatchObject({ name: 'umzug.nrbackup' })
  // Hier geht nur noch Nachschlagen.
  expect(await code(() => api.docSave(doc()))).toBe('moved'); expect(await code(() => api.recurringRun())).toBe('moved'); expect(await code(() => api.moveOut())).toBe('moved'); expect(await code(() => api.contactSave({ name: 'X' } as never))).toBe('moved')
  expect(await code(() => app.finalize(app.saveDraft(doc({ eformat: 'pdf' }))))).toBe('moved'); expect((await api.docs()).some((d) => d.id === first)).toBe(true); expect(await code(() => api.backup())).toBe('ok')

  const s = await ready()
  try {
    const { owner } = s, take = async (c: Client, bytes: Uint8Array) => c.post('/api/restore', [], { 'x-dateien': await c.upload('umzug.nrbackup', bytes) })
    const r = await take(owner, readFileSync(out)); expect(r.ok, s.logs.join()).toBe(true)
    expect((await owner.api<{ moved: unknown }>('state')).moved).toBeNull(); expect(await owner.api('verify')).toMatchObject({ ok: true })
    const next = await owner.api<number>('docSave', doc({ eformat: 'pdf' })); await owner.api('docFinalize', next); expect(number(await owner.api<DocDetail>('doc', next))).toBe(nr + 1)
    const server = s.firms.all()[0].app, log = () => server.db.all<{ action: string }>('SELECT action FROM audit ORDER BY id').map((x) => x.action)
    expect(log()).toEqual(expect.arrayContaining(['move', 'restore'])); expect(log().indexOf('move')).toBeLessThan(log().indexOf('restore'))

    const m = await owner.post('/api/moveOut', []), back = join(tempDir(), 'zurueck.nrbackup'); expect(m.ok, s.logs.join()).toBe(true); writeFileSync(back, new Uint8Array(await (await owner.get(m.files![0].url)).arrayBuffer()))
    expect((await owner.post('/api/docSave', [doc()])).error?.code).toBe('moved'); await s.jobs.tick(); expect(s.logs).toEqual([])

    const home = newApp({ dataDir: tempDir(), setup: false }), at = desk(home, back); await at.restore(); expect(at.state().moved).toBeNull(); expect(home.db.verify().ok).toBe(true)
    const last = await issue(at as never); expect(number(await at.doc(last))).toBe(nr + 2); home.close()
    // Doch auf dem Server bleiben
    await owner.api('moveBack'); expect((await owner.post('/api/docSave', [doc()])).ok).toBe(true); expect(log().at(-1)).not.toBe('move')
  } finally { await s.stop(); app.close() }
})
it('sperrt nach dem Umzug jeden Aufruf, der etwas erzeugt oder bezahlt', () => {
  const open = Object.keys(NEEDS).filter(still)
  for (const k of ['docSave', 'docFinalize', 'docVoid', 'sell', 'paymentAdd', 'cardStart', 'drawerOpen', 'tillStart', 'tillSettle', 'mailSend', 'mailFetch', 'shopSync', 'cloudRun', 'cloudConnect', 'timeSave', 'entrySave', 'monthClose', 'numberSet', 'recurringRun', 'moveOut']) expect(open).not.toContain(k)
  for (const k of ['state', 'docs', 'doc', 'artifactBytes', 'archiveExport', 'datevExport', 'verify', 'backup', 'restore', 'moveBack', 'companySelect', 'cloud', 'vat', 'profit']) expect(open).toContain(k)
})
