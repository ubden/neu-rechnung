import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { AppError } from '../src/core/errors.ts'
import { contactUse, deleteContact } from '../src/service/contacts.ts'
import { deleteMeasure, getMeasure, newMeasure, saveMeasure } from '../src/service/measures.ts'
import { deleteRecurring, saveRecurring } from '../src/service/recurring.ts'
import { deleteTime, saveTime, startTimer, stopTimer } from '../src/service/times.ts'
import { doc, partner } from './helpers.ts'
import { dbFile, newApp, onPg } from './service-helpers.ts'

type A = ReturnType<typeof newApp>
const FREE = { final: 0, drafts: 0, recurring: 0, times: 0, measures: 0 }
const code = (f: () => unknown): string => { try { f(); return 'ok' } catch (e) { return e instanceof AppError ? e.code : (e as Error).message } }
const add = (app: A, name: string, o = {}) => app.saveContact({ ...partner, name, customerNo: undefined, ...o }).id
const exists = (app: A, id: number) => !!app.db.get('SELECT 1 FROM contacts WHERE id = ?', id)
/** Sucht in allen Dateien der Datenbank, auch in den noch nicht übernommenen Schreibvorgängen. */
const onDisk = (app: A, s: string) => (onPg && dbFile(app), readdirSync(app.opt.dataDir, { withFileTypes: true }).filter((f) => f.isFile()).some((f) => readFileSync(join(app.opt.dataDir, f.name)).includes(s)))

describe('Kunden löschen', () => {
  it('löscht einen Kunden ohne Belege mit allen Angaben, auch aus der Datei', () => {
    const app = newApp(), a = add(app, 'Bleibt GmbH'), id = add(app, 'Verschwindibus AG', { note: 'Geheimnotiz-4711', email: 'weg@verschwindibus.example' })
    app.saveContact({ ...partner, id, name: 'Verschwindibus AG', note: 'Geheimnotiz-4712', email: 'weg@verschwindibus.example' })
    expect(onDisk(app, 'Geheimnotiz-4712')).toBe(true)
    expect(contactUse(app, id)).toEqual(FREE); deleteContact(app, id)
    expect(exists(app, id)).toBe(false); expect(app.listContacts().map((c) => c.id)).toEqual([a])
    for (const s of ['Verschwindibus', 'verschwindibus', 'Geheimnotiz']) expect(onDisk(app, s), s).toBe(false)
    expect(app.db.get("SELECT entity_id, detail FROM audit WHERE action = 'contact_delete'")).toEqual({ entity_id: String(id), detail: '{}' })
    expect(app.db.verify().ok).toBe(true); expect(code(() => deleteContact(app, id))).toBe('not_found')
  })
  it('vergibt die Nummer eines gelöschten Kunden nicht noch einmal', () => {
    const app = newApp(), a = add(app, 'A'), b = add(app, 'B'), no = app.listContacts().find((c) => c.id === b)!.customerNo
    deleteContact(app, b); const c = add(app, 'C'); expect(c).toBeGreaterThan(b); expect(app.listContacts().find((x) => x.id === c)!.customerNo).not.toBe(no)
    deleteContact(app, a); deleteContact(app, c); expect(add(app, 'D')).toBeGreaterThan(c)
  })
  it('lässt Kunden mit festgeschriebenen Belegen nur aus der Liste verschwinden', async () => {
    const app = newApp(), id = add(app, 'Käufer mit Beleg'), n = app.saveDraft(doc({ contactId: id, partner: { ...partner, name: 'Käufer mit Beleg' } }))
    expect(contactUse(app, id)).toEqual({ ...FREE, drafts: 1 })
    await app.finalize(n); expect(contactUse(app, id)).toEqual({ ...FREE, final: 1 })
    app.saveContact({ ...partner, id, name: 'Neuer Name' }); expect(contactUse(app, id).final).toBe(1)
    expect(code(() => deleteContact(app, id))).toBe('contact_used'); expect(exists(app, id)).toBe(true)
    app.archiveContact(id); expect(app.listContacts()).toEqual([]); expect(exists(app, id)).toBe(true); expect(app.db.verify().ok).toBe(true)
  })
  it('zählt Belege mit, die nur den Namen kennen, aber nicht die eines Namensvetters', () => {
    const app = newApp(), a = add(app, 'Müller'), b = add(app, 'Müller')
    const named = app.saveDraft(doc({ contactId: undefined, partner: { ...partner, name: 'Müller' } })); expect([contactUse(app, a).drafts, contactUse(app, b).drafts]).toEqual([1, 1])
    app.deleteDraft(named); app.saveDraft(doc({ contactId: a, partner: { ...partner, name: 'Müller' } })); expect([contactUse(app, a).drafts, contactUse(app, b).drafts]).toEqual([1, 0])
    deleteContact(app, b); expect(exists(app, a)).toBe(true); expect(exists(app, b)).toBe(false)
  })
  it('hinterlässt auch über wiederkehrende Rechnungen keine Spur', () => {
    const app = newApp(), id = add(app, 'Zyxel Unikat'), d = doc({ kind: 'invoice', contactId: id, partner: { ...partner, name: 'Zyxel Unikat' }, deliverTo: { name: 'Zyxel Unikat', street: 'Lieferweg 77', zip: '20457', city: 'Hamburg', country: 'DE' }, intro: 'Liebe Frau Unikat' })
    const x = { interval: 'monthly' as const, next_date: '2099-01-01', end_date: null, active: 1 }, r = saveRecurring(app, { ...x, name: 'Zyxel Unikat, Wartung', data: d }), rows = () => app.db.all<{ action: string; detail: string }>("SELECT action, detail FROM audit WHERE entity = 'recurring' ORDER BY id")
    saveRecurring(app, { ...x, id: r, name: 'Zyxel Unikat, Pflege', data: d }); expect(rows().at(-1)).toMatchObject({ action: 'update', detail: '{"fields":["text"]}' })
    saveRecurring(app, { ...x, id: r, name: 'Zyxel Unikat, Pflege', data: d }); expect(rows()).toHaveLength(2)
    saveRecurring(app, { ...x, id: r, name: 'Zyxel Unikat, Pflege', data: { ...d, lines: d.lines.map((l) => ({ ...l, unitPrice: '77' })) } }); expect(rows()).toHaveLength(3); expect(app.db.get<{ now: string }>("SELECT now FROM history WHERE entity = 'recurring'")!.now).toContain('"77"')
    deleteRecurring(app, r); deleteContact(app, id); expect(app.db.verify().ok).toBe(true)
    const f = readFileSync(dbFile(app)).toString('latin1'); for (const s of ['Zyxel', 'Lieferweg', 'Liebe Frau']) expect(f, s).not.toContain(s)
  })
  it('nennt alles Offene und löscht erst, wenn es weg ist', () => {
    const app = newApp(), id = add(app, 'Bauherr'), other = add(app, 'Andere'), steps: [Partial<typeof FREE>, () => void][] = []
    const d = app.saveDraft(doc({ contactId: id })); steps.push([{ drafts: 1 }, () => app.deleteDraft(d)])
    const r = saveRecurring(app, { name: 'Wartung', interval: 'monthly', next_date: '2099-01-01', end_date: null, active: 1, data: doc({ kind: 'invoice', contactId: id }) }); steps.push([{ recurring: 1 }, () => deleteRecurring(app, r)])
    const z = saveTime(app, { contactId: id, minutes: 60, rate: '50' }); steps.push([{ times: 1 }, () => deleteTime(app, z)])
    const m = newMeasure(app); saveMeasure(app, m, { ...getMeasure(app, m).data, contactId: id, customer: 'Bauherr' }); steps.push([{ measures: 1 }, () => deleteMeasure(app, m)])
    let left = Object.assign({ ...FREE }, ...steps.map(([k]) => k)) as typeof FREE
    for (const [k, undo] of steps) { expect(contactUse(app, id)).toEqual(left); expect(code(() => deleteContact(app, id))).toBe('contact_used'); undo(); left = { ...left, ...Object.fromEntries(Object.keys(k).map((x) => [x, 0])) } }
    startTimer(app, { contactId: id }, new Date(2027, 1, 1, 8, 0)); expect(contactUse(app, id).times).toBe(1); expect(code(() => deleteContact(app, id))).toBe('contact_used')
    deleteTime(app, stopTimer(app, new Date(2027, 1, 1, 9, 0))!.id); expect(contactUse(app, id)).toEqual(FREE); expect(contactUse(app, other)).toEqual(FREE)
    deleteContact(app, id); expect(app.listContacts().map((c) => c.id)).toEqual([other]); expect(app.db.verify().ok).toBe(true)
  })
})
