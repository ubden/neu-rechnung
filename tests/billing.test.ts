import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { describe, expect, it } from 'vitest'
import { AppError } from '../src/core/errors.ts'
import { localToday } from '../src/core/calc.ts'
import type { MeasureData } from '../src/core/measure.ts'
import type { TimeInput } from '../src/service/types.ts'
import { archiveExport } from '../src/service/exports.ts'
import { billMeasure, deleteMeasure, getMeasure, listMeasures, measureBill, measureSheet, newMeasure, saveMeasure } from '../src/service/measures.ts'
import { billTimes, deleteTime, openTimesFor, previewTimes, saveTime, startTimer, stopTimer, timer, timeSheet, timesState } from '../src/service/times.ts'
import { doc, line, partner } from './helpers.ts'
import { newApp, tempDir, unzip } from './service-helpers.ts'

type A = ReturnType<typeof newApp>
const code = async (f: () => unknown): Promise<string> => { try { await f(); return 'ok' } catch (e) { return e instanceof AppError ? e.code : (e as Error).message } }
const text = async (b: Uint8Array) => { const d = await getDocument({ data: new Uint8Array(b), verbosity: 0 }).promise, out: string[] = []; for (let i = 1; i <= d.numPages; i++) out.push(...(await (await d.getPage(i)).getTextContent()).items.map((x) => ('str' in x ? x.str : ''))); return out.join(' ').replace(/\s+/g, ' ') }
const contact = (app: A, o = {}) => app.saveContact({ ...partner, ...o }).id
const time = (app: A, c: number, o: Partial<TimeInput> = {}) => saveTime(app, { contactId: c, activity: 'Montage', rate: '60', date: '2027-02-01', minutes: 90, ...o })
const bill = (app: A, ids: number[], o = {}) => billTimes(app, { ids, group: 'activity', step: 0, sheet: true, ...o })
const states = (app: A) => Object.fromEntries(timesState(app, { show: 'all' }).rows.map((r) => [r.id, r.state]))

describe('Zeiten abrechnen', () => {
  it('macht aus Stunden eine Rechnung mit Nachweis, der bei XRechnung in der XML-Datei steckt', async () => {
    const app = newApp(), c = contact(app, { eformat: 'xrechnung-cii' }), a = time(app, c, { start: '08:00', end: '10:00', pause: 30, note: 'Fenster im Bad', project: 'Umbau' }), b = time(app, c, { date: '2027-02-03', minutes: 50, project: 'Umbau', person: 'Max' }), f = time(app, c, { activity: 'Fahrt', rate: '40', minutes: 20, project: 'Umbau' })
    const s = timesState(app)
    expect(s).toMatchObject({ openMinutes: 160, openNet: '153.00', more: false, persons: ['Max'] }); expect(s.customers).toMatchObject([{ contactId: c, minutes: 160, count: 3 }])
    expect(s.activities.map((x) => [x.activity, x.rate])).toEqual([['Montage', '60'], ['Fahrt', '40']])
    expect(previewTimes(app, { ids: [a, b, f], group: 'activity', step: 0, sheet: true })).toMatchObject({ net: '153.00', minutes: 160 })
    const id = bill(app, [a, b, f]), d = app.getDoc(id).data
    expect(d).toMatchObject({ periodStart: '2027-02-01', periodEnd: '2027-02-03', projectRef: 'Umbau', eformat: 'xrechnung-cii', contactId: c }); expect(d.serviceDate).toBeUndefined()
    expect(d.lines.map((l) => [l.name, l.qty, l.unitPrice])).toEqual([['Montage', '2.33', '60'], ['Fahrt', '0.33', '40']])
    expect(app.check(d).sheets).toEqual(['time'])
    expect(states(app)).toEqual({ [a]: 'draft', [b]: 'draft', [f]: 'draft' })
    app.saveDraft({ ...d, date: localToday() }, id); await app.finalize(id)
    const x = app.getDoc(id), sheet = x.artifacts.find((k) => k.role === 'sheet')!, xml = Buffer.from(app.artifact(x.artifacts.find((k) => k.role === 'xml')!.id).bytes).toString()
    expect(x.report!.verdict).toBe('valid')
    expect(x.artifacts.map((k) => k.role)).toEqual(['xml', 'pdf', 'sheet']); expect(sheet.name).toBe(`Stundennachweis_${x.number}.pdf`)
    expect(xml).toContain(`<ram:TypeCode>916</ram:TypeCode><ram:Name>Stundennachweis</ram:Name><ram:AttachmentBinaryObject mimeCode="application/pdf" filename="Stundennachweis_${x.number}.pdf">JVBERi0`)
    const t = await text(app.artifact(sheet.id).bytes)
    for (const w of ['Stundennachweis', x.number!, '08:00 bis 10:00', 'Pause 0:30', 'Fenster im Bad', '01.02.2027 bis 03.02.2027', 'Umbau', 'Max', '2,33 Std.', 'Summe 2:40 2,66 Std.']) expect(t).toContain(w)
    expect(t).not.toContain('60,00')
    expect(app.db.verify()).toMatchObject({ ok: true })
    expect(states(app)[a]).toBe('billed')
    expect(await code(() => time(app, c, { id: a, minutes: 10 }))).toBe('time_billed'); expect(await code(() => deleteTime(app, a))).toBe('time_billed'); expect(await code(() => bill(app, [a]))).toBe('time_taken')
    expect(() => app.db.run('UPDATE times SET minutes = 1 WHERE id = ?', a)).toThrow(/LOCKED/); expect(() => app.db.run('DELETE FROM doc_work')).toThrow(/LOCKED/)
    expect(Object.keys(unzip(archiveExport(app, '2027-01-01', '2027-12-31').zip))).toContain('arbeitszeiten.csv')
  })
  it('bettet den Nachweis auch in UBL ein und lässt ihn auf Wunsch weg', async () => {
    const app = newApp(), c = contact(app, { eformat: 'xrechnung-ubl' }), one = bill(app, [time(app, c)]), two = bill(app, [time(app, c)], { sheet: false })
    await app.finalize(one); await app.finalize(two)
    expect(app.getDoc(one).report!.verdict).toBe('valid'); expect(app.getDoc(one).artifacts.map((k) => k.role)).toEqual(['xml', 'pdf', 'sheet']); expect(app.getDoc(two).artifacts.map((k) => k.role)).toEqual(['xml', 'pdf'])
    expect(app.prefs().work.sheet).toBe(false)
  })
  it('rundet je Eintrag auf und zeigt beide Zeiten im Nachweis', async () => {
    const app = newApp(), c = contact(app), id = bill(app, [time(app, c, { minutes: 50 }), time(app, c, { minutes: 5 })], { step: 15 })
    expect(app.getDoc(id).data.lines[0].qty).toBe('1.25')
    const [s] = await app.sheets(id); expect(await text(s.bytes)).toMatch(/Dauer Berechnet[\s\S]*0:50 1:00[\s\S]*0:05 0:15[\s\S]*1:15 1,25 Std\./)
    expect(app.prefs().work.step).toBe(15)
  })
  it('gibt Zeiten frei, wenn Entwurf, Zeile oder Rechnung wegfallen', async () => {
    const app = newApp(), c = contact(app), a = time(app, c), b = time(app, c, { activity: 'Fahrt' }), one = bill(app, [a, b]), d = app.getDoc(one).data
    app.saveDraft({ ...d, lines: d.lines.slice(1) }, one); expect(states(app)).toEqual({ [a]: 'open', [b]: 'draft' })
    app.deleteDraft(one); expect(states(app)).toEqual({ [a]: 'open', [b]: 'open' })
    const two = await app.finalize(bill(app, [a, b])); expect(states(app)[a]).toBe('billed')
    await app.finalize(app.createFollowUp(two, 'cancellation'))
    expect(states(app)).toEqual({ [a]: 'open', [b]: 'open' })
    expect(app.getDoc(app.listDocs().find((x) => x.kind === 'cancellation')!.id).artifacts.map((x) => x.role)).toEqual(['pdf'])
    expect(await code(() => deleteTime(app, a))).toBe('time_kept'); expect(time(app, c, { id: a, minutes: 30 })).toBe(a)
    await app.finalize(bill(app, [a])); expect(states(app)).toEqual({ [a]: 'billed', [b]: 'open' })
  })
  it('nimmt die Nachweise in eine Rechnungskorrektur mit', async () => {
    const app = newApp(), c = contact(app), a = time(app, c), b = time(app, c, { activity: 'Fahrt' }), one = await app.finalize(bill(app, [a, b])), fix = app.createFollowUp(one, 'correction'), d = app.getDoc(fix).data
    expect(app.check(d).sheets).toEqual(['time']); expect(states(app)).toEqual({ [a]: 'billed', [b]: 'billed' })
    app.saveDraft({ ...d, reason: 'Fahrt entfällt', lines: d.lines.filter((l) => l.name !== 'Fahrt') }, fix); await app.finalize(fix)
    expect(app.getDoc(fix).artifacts.map((x) => x.role)).toContain('sheet'); expect(states(app)).toEqual({ [a]: 'billed', [b]: 'open' })
    expect(timesState(app, { show: 'billed' }).rows[0].number).toBe(app.getDoc(fix).number)
  })
  it('zieht Entwürfe nach, wenn sich eine Zeit ändert, und warnt bei Abweichung', () => {
    const app = newApp(), c = contact(app), a = time(app, c, { minutes: 60 }), b = time(app, c, { minutes: 60 }), id = bill(app, [a, b], { step: 30 })
    time(app, c, { id: a, minutes: 70 }); expect(app.getDoc(id).data.lines[0].qty).toBe('2.5')
    const d = app.getDoc(id).data; expect(app.check(d).issues.map((i) => i.code)).not.toContain('work_differs')
    expect(app.check({ ...d, lines: [{ ...d.lines[0], qty: '2' }] }).issues.find((i) => i.code === 'work_differs')?.params).toEqual({ n: '2,5 Std.' })
    deleteTime(app, a); expect(app.getDoc(id).data.lines[0].qty).toBe('1'); deleteTime(app, b); expect(app.getDoc(id).data.lines).toEqual([])
    expect(app.db.all<{ action: string; detail: string }>("SELECT action, detail FROM audit WHERE entity = 'times' ORDER BY id").map((x) => [x.action, JSON.parse(x.detail).minutes])).toEqual([['time_edit', [60, 70]], ['time_delete', 70], ['time_delete', 60]]); expect(app.db.verify().ok).toBe(true)
  })
  it('ergänzt einen vorhandenen Entwurf desselben Kunden', async () => {
    const app = newApp(), c = contact(app), other = contact(app, { name: 'Andere' }), a = time(app, c), o = time(app, other), base = app.saveDraft({ ...doc({ contactId: c, serviceDate: '2027-01-30', lines: [line({ name: 'Material' }), line({ name: '', unitPrice: '' })] }) })
    expect(openTimesFor(app, c, partner.name)).toEqual({ key: String(c), minutes: 90 }); expect(openTimesFor(app, undefined, partner.name)).toMatchObject({ minutes: 90 }); expect(openTimesFor(app, undefined, '')).toBeNull()
    expect(await code(() => bill(app, [o], { docId: base }))).toBe('time_mixed'); expect(await code(() => bill(app, [a, o]))).toBe('time_mixed')
    expect(bill(app, [a], { docId: base })).toBe(base); expect(app.getDoc(base).data).toMatchObject({ lines: [{ name: 'Material' }, { name: 'Montage' }], periodStart: '2027-01-30', periodEnd: '2027-02-01' })
    const blank = app.saveDraft({ ...app.newDraft('invoice'), contactId: c, partner }); expect(app.getDoc(bill(app, [time(app, c)], { docId: blank })).data).toMatchObject({ lines: [{ name: 'Montage' }], serviceDate: '2027-02-01' })
    expect(openTimesFor(app, c, partner.name)).toBeNull()
  })
  it('prüft Eingaben und kommt ohne angelegten Kontakt aus', async () => {
    const app = newApp()
    expect(await code(() => saveTime(app, { minutes: 60 }))).toBe('time_customer'); expect(await code(() => saveTime(app, { minutes: 0, customer: 'X' }))).toBe('time_minutes'); expect(await code(() => saveTime(app, { minutes: 1441, customer: 'X' }))).toBe('time_minutes'); expect(await code(() => saveTime(app, { minutes: 60, customer: 'X', start: '8:00', end: '9' }))).toBe('time_minutes')
    saveTime(app, { minutes: 60, billable: false, activity: 'Büro' })
    const a = saveTime(app, { customer: 'Laufkunde', minutes: 60, rate: '50,5' }), id = bill(app, [a])
    expect(app.getDoc(id).data).toMatchObject({ partner: { name: 'Laufkunde' }, lines: [{ name: 'Arbeitszeit', unitPrice: '50.5' }] })
    expect(timesState(app).openMinutes).toBe(0)
    app.saveCompany({ ...app.company(), smallBusiness: true }); expect(app.getDoc(bill(app, [saveTime(app, { customer: 'Y', minutes: 60, rate: '50' })])).data.lines[0].taxCase).toBe('KU')
  })
  it('druckt einen Stundenzettel zum Unterschreiben', async () => {
    const app = newApp(), c = contact(app); time(app, c); time(app, c, { date: '2027-03-01' })
    const t = await text((await timeSheet(app, { key: String(c), from: '2027-02-01', to: '2027-02-28' })).bytes)
    expect(t).toMatch(/Stundenzettel[\s\S]*Käufer <Test> AG[\s\S]*1:30[\s\S]*Unterschrift Auftraggeber/); expect(t).not.toContain('01.03.2027')
  })
})
describe('Laufende Zeit', () => {
  it('misst, übersteht einen Neustart und wechselt ohne Verlust', () => {
    const dir = tempDir(), app = newApp({ dataDir: dir }), c = contact(app), at = (h: number, m: number, s = 0) => new Date(2027, 1, 1, h, m, s)
    startTimer(app, { contactId: c, activity: 'Montage', rate: '60' }, at(8, 0, 20)); app.close()
    const again = newApp({ dataDir: dir, setup: false }); expect(again.state().timer).toMatchObject({ customer: partner.name, activity: 'Montage' })
    const { stopped } = startTimer(again, { contactId: c, activity: 'Fahrt', rate: '40' }, at(9, 30, 10)); expect(stopped).toMatchObject({ minutes: 90, long: false })
    expect(stopTimer(again, at(9, 30, 30))).toBeNull(); expect(timer(again)).toBeNull(); expect(stopTimer(again)).toBeNull()
    expect(timesState(again).rows).toMatchObject([{ date: '2027-02-01', start: '08:00', end: '09:30', minutes: 90, activity: 'Montage' }])
    startTimer(again, { contactId: c }, at(20, 0)); expect(stopTimer(again, new Date(2027, 1, 2, 7, 0))).toMatchObject({ minutes: 660, long: true })
    startTimer(again, { contactId: c }, at(20, 0)); expect(stopTimer(again, new Date(2027, 1, 5))).toMatchObject({ minutes: 1440, long: true })
  })
})
describe('Aufmaß abrechnen', () => {
  const order = async (app: A, o = {}) => app.finalize(app.saveDraft(doc({ kind: 'order', dueDate: undefined, serviceDate: undefined, eformat: 'pdf', projectRef: 'Neubau Müller', lines: [line({ id: 'w', name: 'Wände streichen', qty: '80', unit: 'MTK', unitPrice: '9', labor: '80' }), line({ id: 's', name: 'Kabelkanal', qty: '20', unit: 'MTR', unitPrice: '12' }), line({ id: 'a', name: 'Anfahrt', qty: '1', unit: 'LS', unitPrice: '50' })], ...o })))
  const fill = (d: MeasureData): MeasureData => ({ ...d, date: '2027-02-10', rooms: [{ id: 'r', name: 'Wohnzimmer', l: '5', b: '4', h: '2,5', openings: [{ id: 'o', kind: 'window', n: '2', w: '1', h: '1,5' }] }], positions: d.positions.map((p) => (p.unit === 'MTK' ? { ...p, take: ['walls', 'ceiling'] } : p)) })
  it('übernimmt den Auftrag, misst und rechnet mit Aufmaßblatt ab', async () => {
    const app = newApp(), o = await order(app), id = newMeasure(app, o); expect(newMeasure(app, o)).toBe(id)
    const m = getMeasure(app, id).data; expect(m).toMatchObject({ title: 'Neubau Müller', customer: partner.name, source: { id: o, kind: 'order' } }); expect(m.positions.map((p) => [p.planned, p.trace])).toEqual([['80', ['w']], ['20', ['s']], ['1', ['a']]])
    saveMeasure(app, id, fill(m))
    expect(measureBill(app, id)).toMatchObject({ kind: 'invoice', partials: [], positions: [{ qty: '62', how: 'measured', net: '558.00' }, { qty: '0', how: 'none' }, { qty: '1', how: 'planned' }] })
    const ids = m.positions.map((p) => p.id), inv = billMeasure(app, id, { positions: ids, kind: 'invoice', deduct: [], sheet: true }), d = app.getDoc(inv).data
    expect(d).toMatchObject({ kind: 'invoice', sourceIds: [o], projectRef: 'Neubau Müller', refs: [{ kind: 'order' }] }); expect(d.lines.map((l) => [l.name, l.qty, l.trace, l.measured])).toEqual([['Wände streichen', '62', ['w'], true], ['Anfahrt', '1', ['a'], undefined]])
    expect(await code(() => billMeasure(app, id, { positions: ids, kind: 'invoice', deduct: [], sheet: true }))).toBe('measure_draft')
    expect(app.check(d).issues.map((i) => i.code)).not.toContain('already_billed'); expect(app.check(d).sheets).toEqual(['measure'])
    // Wer das Aufmaß ändert, ändert den Entwurf mit.
    const now = getMeasure(app, id).data; saveMeasure(app, id, { ...now, rooms: [{ ...now.rooms[0], h: '3' }] }); expect(app.getDoc(inv).data.lines[0].qty).toBe('71')
    app.saveDraft({ ...app.getDoc(inv).data, eformat: 'xrechnung-ubl' }, inv); await app.finalize(inv)
    const x = app.getDoc(inv), t = await text(app.artifact(x.artifacts.find((k) => k.role === 'sheet')!.id).bytes)
    expect(x.report!.verdict).toBe('valid'); for (const w of ['Aufmaß', 'Neubau Müller', 'AB-2027-0001', 'Wohnzimmer: Wände', '2 × (5,00 + 4,00) × 3,00', 'abzüglich 2 Fenster', '−2 × 1,00 × 1,50', '−3,00', 'Beauftragt: 80 m²', '71,00 m²', 'unverändert berechnet']) expect(t).toContain(w)
    expect(measureBill(app, id).positions.map((p) => p.billed)).toEqual([x.number, undefined, x.number]); expect(t).not.toContain('Kabelkanal'); expect(listMeasures(app)).toMatchObject([{ state: 'billed', number: x.number }]); expect(await code(() => deleteMeasure(app, id))).toBe('measure_kept')
    // Weniger als beauftragt gilt trotzdem als erledigt, nicht gemessene Posten bleiben offen.
    expect(app.getDoc(o).payStatus).toBe('in_progress'); expect(app.getDoc(app.createFollowUp(o, 'invoice')).data.lines.map((l) => l.name)).toEqual(['Kabelkanal'])
    expect(Buffer.from(unzip(archiveExport(app, '2027-01-01', '2027-12-31').zip)['aufmasse.csv']).toString()).toContain('2 × (5,00 + 4,00) × 3,00')
  })
  it('rechnet Abschläge nach Stand und danach die Schlussrechnung ab', async () => {
    const app = newApp(), o = await order(app, { partner: { ...partner, isPrivate: true } }), id = newMeasure(app, o), m = getMeasure(app, id).data; saveMeasure(app, id, fill(m))
    const all = m.positions.map((p) => p.id), one = await app.finalize(billMeasure(app, id, { positions: [all[0]], kind: 'partial', deduct: [], sheet: true })); expect(app.getDoc(one).net).toBe('558.00')
    expect(listMeasures(app)[0].state).toBe('partial')
    const now = getMeasure(app, id).data; saveMeasure(app, id, { ...now, rooms: [...now.rooms, { id: 'k', name: 'Küche', l: '3', b: '2', h: '2,5', openings: [] }] })
    expect(measureBill(app, id)).toMatchObject({ kind: 'final', partials: [{ id: one, own: true }] })
    const two = await app.finalize(billMeasure(app, id, { positions: [all[0]], kind: 'partial', deduct: [one], sheet: true })); expect(app.getDoc(two).net).toBe('279.00')
    const end = billMeasure(app, id, { positions: all, kind: 'final', deduct: [one, two], sheet: true }), d = app.getDoc(end)
    expect(d.net).toBe('50.00'); expect(d.data.preceding?.map((r) => r.id)).toEqual([one, two]); expect(d.data.lines.map((l) => l.qty)).toEqual(['93', '1', '-1', '-1'])
    // 80 % von 837 Euro sind Arbeitskosten, beide Abschläge haben sie schon genannt.
    expect(d.data.lines.slice(2).map((l) => l.labor)).toEqual(['80', '80'])
    await app.finalize(end); expect(app.getDoc(o).payStatus).toBe('settled')
  })
  it('kommt ohne Auftrag aus und hält Fehler auf', async () => {
    const app = newApp(), c = contact(app, { isPrivate: true }), id = newMeasure(app), m = getMeasure(app, id).data, p = { id: 'p', name: 'Estrich', unit: 'MTQ', unitPrice: '200', taxCase: 'S19' as const, take: [], skip: [], rule: 'all' as const, rows: [{ id: '1', text: 'Keller', formula: '4*5*0,06' }] }
    expect(await code(() => billMeasure(app, id, { positions: ['p'], kind: 'invoice', deduct: [], sheet: true }))).toBe('measure_customer')
    saveMeasure(app, id, { ...m, contactId: c, title: 'Garage', positions: [p, { ...p, id: 'q', name: 'Leer', rows: [] }] }); expect(await code(() => billMeasure(app, id, { positions: ['q'], kind: 'invoice', deduct: [], sheet: true }))).toBe('measure_empty')
    const inv = billMeasure(app, id, { positions: ['p', 'q'], kind: 'invoice', deduct: [], sheet: true }); expect(app.getDoc(inv).data).toMatchObject({ projectRef: 'Garage', retentionNotice: true, partner: { name: partner.name }, lines: [{ qty: '1.2', unit: 'MTQ' }] })
    deleteMeasure(app, id); expect(app.getDoc(inv).data.lines).toHaveLength(1); expect(listMeasures(app)).toEqual([])
  })
  it('zeichnet ein leeres Blatt für die Baustelle', async () => {
    const app = newApp(), id = newMeasure(app, await order(app)); expect(await text((await measureSheet(app, id, true)).bytes)).toMatch(/Wände streichen[\s\S]*Unterschrift Auftraggeber/)
    expect((await measureSheet(app, newMeasure(app), true)).bytes.length).toBeGreaterThan(5000)
  })
})
