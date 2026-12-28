import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { doc } from './helpers.ts'
import { newApp, tempDir } from './service-helpers.ts'

type A = ReturnType<typeof newApp>
const make = (app: A, x = {}) => app.finalize(app.saveDraft(doc({ eformat: 'pdf', ...x })))
const of = (app: A, id: number) => { const d = app.listDocs().find((r) => r.id === id)!; expect(app.getDoc(id)).toMatchObject({ open: d.open, payStatus: d.payStatus }); return [d.payStatus, d.open] }

describe('Belegliste', () => {
  afterEach(() => vi.useRealTimers())

  it('zeigt nach jedem Schreiben den neuen Stand', async () => {
    const app = newApp(), id = await make(app), gross = app.getDoc(id).gross, first = of(app, id)
    expect(first[1]).toBe(gross)
    app.addPayment({ docId: id, date: app.getDoc(id).date, amount: '1.00', type: 'payment' }); const part = of(app, id); expect(part).not.toEqual(first)
    const storno = await app.finalize(app.createFollowUp(await make(app), 'cancellation')); expect(app.listDocs().map((d) => d.id)).toContain(storno); expect(app.listDocs({ status: 'final' }).filter((d) => d.payStatus === 'cancelled')).toHaveLength(1)
    const draft = app.saveDraft(doc()); expect(app.listDocs({ status: 'draft' }).map((d) => d.id)).toEqual([draft]); app.deleteDraft(draft); expect(app.listDocs({ status: 'draft' })).toEqual([])
  })
  it('vergisst, was in einem abgebrochenen Vorgang zu sehen war', async () => {
    const app = newApp(), id = await make(app), before = of(app, id)
    expect(() => app.db.tx(() => { app.db.run("INSERT INTO payments (doc_id, date, amount, type, created_at) VALUES (?, '2026-01-01', '1.00', 'payment', '')", id); expect(app.listDocs().find((d) => d.id === id)!.open).not.toBe(before[1]); throw new Error('halt') })).toThrow('halt')
    expect(of(app, id)).toEqual(before)
  })
  it('gibt jedem Aufrufer eigene Zeilen', async () => {
    const app = newApp(), id = await make(app), list = app.listDocs(); list[0].open = '-1'; list.length = 0
    expect(app.listDocs().find((d) => d.id === id)!.open).toBe(app.getDoc(id).gross)
  })
  it('merkt, dass über Nacht eine Rechnung überfällig wird', async () => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(2026, 9, 19, 23, 50))
    const app = newApp(), id = await make(app, { date: '2026-10-05', serviceDate: '2026-10-05', dueDate: '2026-10-19' }); expect(of(app, id)[0]).toBe('open')
    vi.setSystemTime(new Date(2026, 9, 20, 0, 10)); expect(of(app, id)[0]).toBe('overdue')
  })
  it('zeigt nach dem Einspielen einer Sicherung deren Stand', async () => {
    const app = newApp(), id = await make(app), before = of(app, id), file = join(tempDir(), 'a.nrbackup'); app.snapshot(file)
    app.addPayment({ docId: id, date: app.getDoc(id).date, amount: '1.00', type: 'payment' }); await make(app); expect(app.listDocs()).toHaveLength(2)
    app.restore(file); expect(app.listDocs()).toHaveLength(1); expect(of(app, id)).toEqual(before)
  })
})
