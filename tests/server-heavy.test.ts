/** Lange Arbeiten und viele Personen zugleich, auf der Datei und auf PostgreSQL über das Netz */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { Bridge } from '../src/db/pg.ts'
import { Db } from '../src/db/db.ts'
import { doc } from './helpers.ts'
import { place } from './pg-real.ts'
import { ready } from './server-helpers.ts'
import { onPg, tempDir, unzip } from './service-helpers.ts'

let at: Awaited<ReturnType<typeof place>>
beforeAll(async () => { at = await place() })
afterAll(async () => { await at.stop() })
const year = String(doc().date).slice(0, 4), from = `${year}-01-01`, to = `${year}-12-31`
/** Vervielfacht einen festgeschriebenen Beleg direkt in der Datenbank. Einzeln ausgestellt dauerte der Test Minuten. */
function many(db: Db, n: number): void {
  const row = db.get('SELECT * FROM documents WHERE id = 1')!, files = db.all('SELECT * FROM artifacts WHERE doc_id = 1')
  const put = (t: string, r: object) => { const k = Object.entries(r).filter(([x]) => x !== 'id'); return db.run(`INSERT INTO ${t} (${k.map(([x]) => x).join(', ')}) VALUES (${k.map(() => '?').join(', ')})`, ...k.map(([, v]) => v)) }
  db.tx(() => { for (let i = 0; i < n; i++) { const id = put('documents', { ...row, number: `K-${i}` }); for (const f of files) put('artifacts', { ...f, doc_id: id, name: `K-${i}.pdf` }) } })
}

describe.each(onPg ? ['PostgreSQL'] : ['Datei', 'PostgreSQL'])('Lange Arbeiten (%s)', (where) => {
  it('hält beim Packen und Sichern niemanden auf und nimmt alles mit', async () => {
    const bridge = where === 'Datei' ? undefined : new Bridge(at.url), s = await ready(bridge ? { database: bridge } : {}), { owner } = s
    try {
      const pal = await s.join('Paul Büro', { role: 'office' }), id = await owner.api<number>('docSave', doc({ eformat: 'pdf' }))
      await owner.api('docFinalize', id); const { app } = s.firms.all()[0]; many(app.db, 250)
      let calls = 0, slowest = 0, busy = true
      const work = (async () => { while (busy) { const t = performance.now(); await pal.api('docs'); slowest = Math.max(slowest, performance.now() - t); calls++ } })()
      const t = performance.now(), r = await owner.post('/api/archiveExport', [from, to]), took = performance.now() - t; busy = false; await work
      expect(r.ok, s.logs.join()).toBe(true); expect(calls).toBeGreaterThan(3); expect(slowest).toBeLessThan(took)
      const files = unzip(new Uint8Array(await (await owner.get(r.files![0].url)).arrayBuffer())), names = Object.keys(files)
      expect(names.filter((n) => n.startsWith('Ausgang/'))).toHaveLength(251); expect(names).toEqual(expect.arrayContaining(['index.xml', 'LIESMICH.txt', 'pruefung.json']))
      expect(r.files![0].name).toBe(`Neu-Rechnung_Archiv_${from}_${to}.zip`)

      await owner.api('prefsSave', { datev: { ...app.prefs().datev, consultant: '1001', client: '1' } })
      const d = await owner.post('/api/datevExport', [from, to, true]); expect((d.value as { count: number }).count).toBe(251); expect(Object.keys(unzip(new Uint8Array(await (await owner.get(d.files![0].url)).arrayBuffer()))).some((n) => n.startsWith('EXTF_'))).toBe(true)
      expect((await owner.post('/api/datevExport', ['1999-01-01', '1999-12-31', true])).files).toBeUndefined()
      // Fehler kommen mit ihrer Kennung an, nicht als Absturz.
      expect((await owner.post('/api/archiveExport', [to, from])).error).toMatchObject({ code: 'period_order' })

      const b = await owner.post('/api/backup', []), copy = join(tempDir(), 'x.nrbackup'); writeFileSync(copy, new Uint8Array(await (await owner.get(b.files![0].url)).arrayBuffer())); Db.check(copy)
      const x = new DatabaseSync(copy, { readOnly: true }); expect(x.prepare('SELECT count(*) n FROM artifacts').get()).toEqual({ n: 251 }); x.close()
      await s.jobs.tick(); expect(readdirSync(s.firms.backups(s.firms.all()[0].id))).toHaveLength(1)
      const log = app.db.all<{ action: string; actor: string }>("SELECT action, actor FROM audit WHERE action IN ('export', 'backup') ORDER BY id"); expect(log.map((l) => l.action)).toEqual(['export', 'export', 'export', 'backup', 'backup']); expect(log[0].actor).toContain('Ina Haber'); expect(log.at(-1)!.actor).toBe('Automatik')
      expect(readdirSync(join(s.firms.dir(s.firms.all()[0].id), 'backups')).filter((f) => f.endsWith('.tmp'))).toEqual([])
      // Einspielen wartet, bis niemand mehr liest.
      const slow = owner.post('/api/archiveExport', [from, to]), token = await owner.upload('x.nrbackup', new Uint8Array(await (await owner.get(b.files![0].url)).arrayBuffer())), back = await owner.post('/api/restore', [], { 'x-dateien': token })
      expect(back.ok, s.logs.join()).toBe(true); expect((await slow).ok).toBe(true); expect(await owner.api<unknown[]>('docs')).toHaveLength(251); expect(s.logs).toEqual([])
    } finally { await s.stop(); if (bridge) await bridge.stop() }
  })
})

/** NR_LOAD nennt die Zahl der Rechnungen für den großen Lauf. */
it('zählt lückenlos, wenn zwanzig Personen zugleich Rechnungen ausstellen', { timeout: 280_000 }, async () => {
  const s = await ready(), all = Number(process.env.NR_LOAD ?? 60), people = 20
  try {
    const team = await Promise.all(Array.from({ length: people }, (_, i) => s.join(`Person${i} Büro`, { role: 'books' }))), { app } = s.firms.all()[0]
    const numbers = (await Promise.all(team.map(async (c, i) => {
      const mine: string[] = []
      for (let n = i; n < all; n += people) { const id = await c.api<number>('docSave', doc({ eformat: n % 2 ? 'zugferd' : 'pdf' })); await c.api('docFinalize', id); mine.push((await c.api<{ number: string }>('doc', id)).number); if (n % 3 === 0) await c.api('paymentAdd', { docId: id, date: doc().date, amount: '1.00', type: 'payment' }) }
      return mine
    }))).flat().sort()
    expect(numbers).toHaveLength(all); const last = numbers.map((n) => Number(/(\d+)$/.exec(n)![1])).sort((a, b) => a - b); expect(last).toEqual(Array.from({ length: all }, (_, i) => last[0] + i))
    expect(app.db.verify()).toMatchObject({ ok: true, documents: all }); expect(new Set(app.db.all<{ actor: string }>("SELECT actor FROM audit WHERE action = 'finalize'").map((r) => r.actor)).size).toBe(people); expect(s.logs).toEqual([])
  } finally { await s.stop() }
})
