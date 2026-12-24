import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { AppError } from '../src/core/errors.ts'
import { addDays, localToday } from '../src/core/calc.ts'
import { bookingBatch, cp1252, COLUMNS } from '../src/export/datev.ts'
import { DOC_TYPES } from '../src/core/doctypes.ts'
import { TAX } from '../src/core/tax.ts'
import type { TaxCase } from '../src/core/types.ts'
import { datevExport, archiveExport, bookingsFor } from '../src/service/exports.ts'
import { ACCOUNTS } from '../src/service/defaults.ts'
import { createDunning, listDunnings } from '../src/service/dunning.ts'
import { getIncoming, importFiles, setIncomingStatus } from '../src/service/incoming.ts'
import { formatNumber, sequenceKey, validFormat } from '../src/service/numbering.ts'
import { nextDate, runRecurring, saveRecurring } from '../src/service/recurring.ts'
import { checkBatch } from './datev-rules.ts'
import { doc, forCase, kindSamples, line, partner } from './helpers.ts'
import { newApp, tempDir, unzip } from './service-helpers.ts'

const code = async (f: () => unknown): Promise<string> => { try { await f(); return 'ok' } catch (e) { return e instanceof AppError ? e.code : (e as Error).message } }
const mk = async (app: ReturnType<typeof newApp>, o = {}) => app.finalize(app.saveDraft(doc({ eformat: 'xrechnung-cii', ...o })))

describe('Nummern', () => {
  it('formatiert, prüft und beginnt im neuen Jahr neu', () => {
    expect(formatNumber('RE-{YYYY}-{NNNN}', '2027-01-15', 7)).toBe('RE-2027-0007')
    expect(formatNumber('{YY}{MM}-{NN}', '2027-01-15', 123)).toBe('2701-123')
    expect(sequenceKey('invoice', 'RE-{YYYY}-{NNNN}', '2027-01-15')).not.toBe(sequenceKey('invoice', 'RE-{YYYY}-{NNNN}', '2028-01-01'))
    expect([validFormat('RE-{YYYY}'), validFormat('RE {NNNN}'), validFormat('{NNNN}{NN}'), validFormat('R-{X}-{NNN}'), validFormat('R{NNN}')]).toEqual([false, false, false, false, true])
  })
  it('vergibt bei gleichzeitigem Festschreiben lückenlose Nummern und keine bei Fehlern', async () => {
    const app = newApp()
    const ids = Array.from({ length: 6 }, (_, i) => app.saveDraft(doc({ eformat: i === 2 ? 'zugferd' : 'xrechnung-ubl', partner: i === 3 ? { ...partner, city: '' } : partner })))
    const r = await Promise.allSettled(ids.map((id) => app.finalize(id)))
    expect(r.map((x) => x.status)).toEqual(['fulfilled', 'fulfilled', 'fulfilled', 'rejected', 'fulfilled', 'fulfilled'])
    expect(app.listDocs({ status: 'final' }).map((d) => d.number).sort()).toEqual([1, 2, 3, 4, 5].map((n) => `RE-2027-000${n}`))
  })
  it('lässt die Startnummer nur vorwärts ändern', async () => {
    const app = newApp()
    app.setNextNumber('invoice', 57)
    expect(app.peekNumber('invoice', localToday()).seq).toBe(57)
    expect(await code(() => app.setNextNumber('invoice', 3))).toBe('number_back')
  })
})

describe('Unveränderbarkeit', () => {
  it('sperrt festgeschriebene Belege, Dateien, Zahlungen und Protokoll in der Datenbank', async () => {
    const app = newApp(), id = await mk(app)
    app.addPayment({ docId: id, date: '2027-01-20', amount: '10', type: 'payment' })
    expect(await code(() => app.saveDraft(doc(), id))).toBe('locked')
    expect(await code(() => app.deleteDraft(id))).toBe('locked')
    expect(await code(() => app.finalize(id))).toBe('locked')
    for (const sql of [`UPDATE documents SET gross = '1' WHERE id = ${id}`, `DELETE FROM documents WHERE id = ${id}`, 'UPDATE artifacts SET bytes = x\'00\'', 'DELETE FROM artifacts', 'UPDATE audit SET detail = \'{}\'', 'DELETE FROM audit', 'DELETE FROM payments', 'UPDATE payments SET amount = \'1\'', 'UPDATE sequences SET next = 1']) {
      expect(await code(() => app.db.raw.exec(sql)), sql).toBe('LOCKED')
    }
    expect(app.db.verify()).toMatchObject({ ok: true, documents: 1 })
  })
  it('erkennt Manipulation, selbst wenn jemand die Sperren entfernt', async () => {
    const app = newApp(), id = await mk(app)
    app.db.raw.exec('DROP TRIGGER documents_locked_u')
    app.db.raw.exec(`UPDATE documents SET gross = '1.00' WHERE id = ${id}`)
    expect(app.db.verify().problems).toEqual(['document:RE-2027-0001'])
    app.db.raw.exec('DROP TRIGGER audit_locked_d'); app.db.raw.exec('DELETE FROM audit WHERE id = 1')
    expect(app.db.verify().problems.some((p) => p.startsWith('audit:'))).toBe(true)
  })
  it('behält das PDF, wenn sich Vorlage oder Firma später ändern', async () => {
    const app = newApp(), id = await mk(app, { eformat: 'zugferd' }), before = app.getDoc(id).artifacts[0].sha256
    app.saveCompany({ ...app.company(), name: 'Neuer Name' })
    expect(app.getDoc(id).artifacts[0].sha256).toBe(before)
    expect(app.db.verify().ok).toBe(true)
  })
})

describe('Belegketten', () => {
  it('storniert mit Bezug, kehrt Beträge um und verhindert ein zweites Storno', async () => {
    const app = newApp(), id = await mk(app, { docDiscountPct: '3', shipping: '6.90', lines: [line(), line({ taxCase: 'S7', discountPct: '10' })] })
    const st = app.createFollowUp(id, 'cancellation'), second = app.createFollowUp(id, 'cancellation')
    await app.finalize(st)
    const a = app.getDoc(id), b = app.getDoc(st)
    expect(Number(a.gross) + Number(b.gross)).toBe(0)
    expect([a.payStatus, a.open, b.payStatus]).toEqual(['cancelled', '0.00', 'settled'])
    expect(b.links[0]).toMatchObject({ id, direction: 'from' })
    expect(await code(() => app.finalize(second))).toBe('check_failed')
    expect(await code(() => app.createFollowUp(id, 'correction'))).toBe('already_cancelled')
  })
  it('gibt nie mehr zurück, als berechnet wurde', async () => {
    const app = newApp(), id = await mk(app, { lines: [line({ qty: '4', unitPrice: '100' })] }), part = (qty: string) => { const x = app.createFollowUp(id, 'credit_note'), d = app.getDoc(x).data; return app.saveDraft({ ...d, lines: d.lines.map((l) => ({ ...l, qty })) }, x) }
    const storno = app.createFollowUp(id, 'cancellation'), sd = app.getDoc(storno).data, codes = (x: number) => app.check(app.getDoc(x).data).issues.filter((i) => i.severity === 'error').map((i) => i.code)
    app.saveDraft({ ...sd, lines: sd.lines.map((l) => ({ ...l, qty: '-1' })) }, storno)
    expect(codes(storno)).toEqual(['cancel_differs'])
    await app.finalize(part('3'))
    expect(app.getDoc(id).open).toBe('119.00')
    app.saveDraft(sd, storno)
    expect(codes(storno)).toEqual(['already_credited'])
    expect(await code(() => app.createFollowUp(id, 'cancellation'))).toBe('already_credited')
    const over = part('2')
    expect(codes(over)).toEqual(['credit_exceeds'])
    expect(await code(() => app.finalize(over))).toBe('check_failed')
    await app.finalize(part('1'))
    expect([app.getDoc(id).open, app.getDoc(id).payStatus]).toEqual(['0.00', 'paid'])
  })
  it('übernimmt Zahlungen in die Rechnungskorrektur und mindert durch Erstattung', async () => {
    const app = newApp(), id = await mk(app, { lines: [line({ qty: '1', unitPrice: '1000' })] })
    app.addPayment({ docId: id, date: '2027-01-20', amount: '500', type: 'payment' })
    const k = app.createFollowUp(id, 'correction'), kd = app.getDoc(k).data
    app.saveDraft({ ...kd, reason: 'Menge falsch', lines: [{ ...kd.lines[0], unitPrice: '900' }] }, k)
    await app.finalize(k)
    expect([app.getDoc(id).payStatus, app.getDoc(k).open]).toEqual(['corrected', '571.00'])
    const g = app.createFollowUp(k, 'credit_note'), gd = app.getDoc(g).data
    app.saveDraft({ ...gd, reason: 'Nachlass', lines: [{ ...gd.lines[0], unitPrice: '100' }] }, g)
    await app.finalize(g)
    expect(app.getDoc(k).open).toBe('452.00')
  })
  it('macht aus Angebot eine Rechnung und aus Abschlägen eine Schlussrechnung', async () => {
    const app = newApp()
    const q = await app.finalize(app.saveDraft(doc({ kind: 'quote', eformat: 'pdf', validUntil: '2027-02-15', lines: [line({ qty: '1', unitPrice: '10000' })] })))
    expect(app.getDoc(q).number).toBe('AN-2027-0001')
    const p1 = await app.finalize(app.createFollowUp(q, 'partial').valueOf())
    void p1
    const inv = app.createFollowUp(q, 'invoice')
    expect(app.getDoc(inv).data).toMatchObject({ kind: 'invoice', eformat: 'zugferd', sourceIds: [q] })
    const a = await mk(app, { kind: 'partial', lines: [line({ qty: '1', unitPrice: '3000' })] })
    const base = await mk(app, { kind: 'quote', eformat: 'pdf', lines: [line({ qty: '1', unitPrice: '10000' })] })
    const f = app.createFollowUp(base, 'final', [a])
    const fd = app.getDoc(f)
    expect(fd.net).toBe('7000.00')
    expect(fd.data.lines[1]).toMatchObject({ deductionOf: app.getDoc(a).number, qty: '-1' })
    app.saveDraft({ ...fd.data, eformat: 'xrechnung-cii' }, f)
    await app.finalize(f)
    expect(app.getDoc(f).report?.verdict).toMatch(/valid|warnings/)
    expect(app.partialsFor(undefined, partner.name).some((x) => x.id === a)).toBe(false)
  })
  it('verlangt eine E-Rechnung, sobald sie Pflicht ist', async () => {
    const app = newApp()
    app.saveCompany({ ...app.company(), turnoverAbove800k: true })
    expect(app.check(doc({ eformat: 'pdf' })).issues.map((i) => i.code)).toContain('einvoice_required')
    expect(app.check(doc({ eformat: 'pdf', partner: { ...partner, isPrivate: true } })).issues).toEqual([])
  })
})

describe('Zahlung, Mahnung, Wiederkehr', () => {
  it('führt offene Beträge und Status', async () => {
    const app = newApp(), t = localToday(), id = await mk(app, { date: addDays(t, -40), serviceDate: addDays(t, -40), dueDate: addDays(t, -20), lines: [line({ qty: '1', unitPrice: '100' })] })
    expect(app.getDoc(id).payStatus).toBe('overdue')
    const p = app.addPayment({ docId: id, date: t, amount: '116.62', type: 'payment' }); app.addPayment({ docId: id, date: t, amount: '2.38', type: 'skonto' })
    expect(app.getDoc(id).payStatus).toBe('paid')
    app.voidPayment(p)
    expect(app.getDoc(id).open).toBe('116.62')
    expect(app.dashboard()).toMatchObject({ open: '116.62', overdueCount: 1 })
  })
  it('mahnt mit Zinsen nach § 288 BGB nur bei gepflegtem Basiszinssatz', async () => {
    const app = newApp(), t = localToday(), due = addDays(t, -73)
    const id = await mk(app, { date: addDays(t, -90), serviceDate: addDays(t, -90), dueDate: due, lines: [line({ qty: '1', unitPrice: '1000' })] })
    const inp = { docIds: [id], level: 2 as const, date: t, newDue: addDays(t, 10), withInterest: true, fee: '40' }
    expect(await code(() => createDunning(app, inp))).toBe('base_rate_missing')
    app.savePrefs({ baseRate: '1' })
    await createDunning(app, inp)
    // 1190 € × 10 % × 73/365 = 23,80 €
    expect(listDunnings(app)[0]).toMatchObject({ total: '1253.80', level: 2 })
    expect(app.getDoc(id).dunningLevel).toBe(2)
  })
  it('hält den 31. als Wunschtag und erstellt nur Entwürfe', () => {
    expect(nextDate('2027-01-31', 'monthly', 31)).toBe('2027-02-28')
    expect(nextDate('2027-02-28', 'monthly', 31)).toBe('2027-03-31')
    expect(nextDate('2028-02-29', 'yearly', 29)).toBe('2029-02-28')
    const app = newApp()
    saveRecurring(app, { name: 'Miete', interval: 'monthly', next_date: '2027-01-01', end_date: '2027-03-15', active: 1, data: doc({ kind: 'invoice', lines: [line({ name: 'Miete {MONAT} {JAHR}' })] }) })
    const made = runRecurring(app, '2027-04-10')
    expect(made.map((i) => app.getDoc(i).data.lines[0].name)).toEqual(['Miete Januar 2027', 'Miete Februar 2027', 'Miete März 2027'])
    expect(app.getDoc(made[1]).data).toMatchObject({ periodStart: '2027-02-01', periodEnd: '2027-02-28' })
    expect(app.listDocs({ status: 'final' })).toEqual([])
    expect(runRecurring(app, '2027-05-10')).toEqual([])
  })
})

describe('Eingang', () => {
  it('archiviert bytegenau, erkennt Doppelte und zerlegt E-Mails', async () => {
    const app = newApp(), id = await mk(app, { eformat: 'zugferd' }), pdf = app.artifact(app.getDoc(id).artifacts[0].id)
    const other = newApp()
    const [r] = await importFiles(other, [{ name: pdf.name, bytes: pdf.bytes }])
    expect(r).toMatchObject({ status: 'imported' })
    expect(getIncoming(other, r.id!)).toMatchObject({ number: 'RE-2027-0001', isPdf: true, supplier: 'Yıldız & Söhne GmbH' })
    expect((await importFiles(other, [{ name: 'kopie.pdf', bytes: pdf.bytes }]))[0].status).toBe('duplicate')
    const xml = await mk(app), x = app.artifact(app.getDoc(xml).artifacts[0].id)
    const eml = `From: a@b.de\r\nTo: c@d.de\r\nSubject: R\r\nMessage-ID: <1@b>\r\nMIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary=X\r\n\r\n--X\r\nContent-Type: text/plain\r\n\r\nHallo\r\n--X\r\nContent-Type: application/xml; name=r.xml\r\nContent-Disposition: attachment; filename=r.xml\r\nContent-Transfer-Encoding: base64\r\n\r\n${Buffer.from(x.bytes).toString('base64')}\r\n--X--\r\n`
    const [m] = await importFiles(other, [{ name: 'mail.eml', bytes: new TextEncoder().encode(eml) }])
    expect(getIncoming(other, m.id!)).toMatchObject({ source: 'eml', sender: 'a@b.de', number: 'RE-2027-0002' })
    setIncomingStatus(other, m.id!, 'checked', 'ok')
    expect(getIncoming(other, m.id!).status).toBe('checked')
    expect((await importFiles(other, [{ name: 'x.xml', bytes: new TextEncoder().encode('<a/>') }]))[0].error).toBe('not_invoice_file')
    expect(other.db.verify().ok).toBe(true)
  })
})

describe('Export und Sicherung', () => {
  it('schreibt DATEV-Buchungen mit ausgeglichenen Anzahlungen', async () => {
    const acc = (k: keyof typeof ACCOUNTS.SKR03) => ACCOUNTS.SKR03[k]
    const f = doc({ kind: 'final', lines: [line({ qty: '1', unitPrice: '10000' }), line({ qty: '-1', unitPrice: '3000', deductionOf: 'RE-1' })] })
    expect(bookingsFor({ number: 'RE-2', date: '2027-02-01', data: f }, acc, '10001').map((b) => [b.amount, b.contra])).toEqual([['-3570.00', '1718'], ['11900.00', '8400']])
    expect(bookingsFor({ number: 'GU-1', date: '2027-02-01', data: doc({ kind: 'credit_note', lines: [line({ qty: '1', unitPrice: '100', taxCase: 'S7' })] }) }, acc, '10001').map((b) => [b.amount, b.contra])).toEqual([['-107.00', '8300']])
    const app = newApp()
    await mk(app); await mk(app, { date: '2027-02-03', dueDate: '2027-02-20', partner: { ...partner, customerNo: '10007' } })
    expect(await code(() => datevExport(app, '2027-01-01', '2027-03-31', true))).toBe('datev_numbers')
    app.savePrefs({ datev: { ...app.prefs().datev, consultant: '1001', client: '1' } })
    const r = datevExport(app, '2027-01-01', '2027-03-31', true)
    expect(r.files.filter((n) => n.startsWith('EXTF_'))).toEqual(['EXTF_Buchungsstapel_2027-02.csv', 'EXTF_Buchungsstapel_2027-01.csv'])
    expect(COLUMNS.length).toBe(125)
    expect([...cp1252('ü€ş–')]).toEqual([0xfc, 0x80, 0x73, 0x96])
  })
  it('hält jede Feldregel des DATEV-Formats ein, für alle Belegarten, Steuerfälle, Kontenrahmen und Kontenlängen', async () => {
    const samples = [...Object.values(kindSamples).filter((d) => DOC_TYPES[d.kind].isInvoice), ...(Object.keys(TAX) as TaxCase[]).map(forCase), doc({ partner: { ...partner, name: 'Şahin & Çelik "Gıda"; Großhandel – Łódź €\n' + 'ü'.repeat(80) } })]
    const h = { consultant: '29098', client: '55003', from: '2027-01-01', to: '2027-01-31', label: 'Ausgangsrechnungen 01/2027', createdAt: new Date(2027, 1, 1, 9, 5, 3, 7) }
    for (const chart of ['SKR03', 'SKR04'] as const) for (const accountLength of [4, 6, 8]) {
      const list = samples.flatMap((d, i) => bookingsFor({ number: `RE-2027/${i} ä.`, date: d.date, data: d }, (k) => ACCOUNTS[chart][k].padEnd(accountLength, '0'), '10000'.padEnd(accountLength + 1, '0')))
      expect(list.length).toBeGreaterThan(30)
      const r = checkBatch(bookingBatch({ ...h, chart, accountLength, fiscalYearStart: '2026-07-01' }, list))
      expect(r.problems, `${chart}, ${accountLength} Stellen`).toEqual([]); expect(r.rows.length).toBe(list.length)
    }
    // Der Prüfer selbst muss Fehler finden.
    const wrong = new TextDecoder('windows-1252').decode(bookingBatch({ ...h, chart: 'SKR03', accountLength: 6, fiscalYearStart: '2027-01-01' }, [{ amount: '0.00', account: '10000', contra: '8400', date: '2027-02-01', ref: '', text: 'x' }]))
    expect(checkBatch(cp1252(wrong)).problems).toEqual(['Satz 1 Feld 1: 0,00', 'Satz 1 Feld 11: ""', 'Satz 1: Personenkonto 10000', 'Satz 1: Sachkonto 8400', 'Satz 1: Belegdatum 0102 außerhalb des Zeitraums'])
  })
  it('füllt DATEV-Konten auf die Sachkontenlänge auf und weist unpassende ab', async () => {
    const app = newApp(); await mk(app); await mk(app, { partner: { ...partner, customerNo: '1000700' } })
    const set = (o: object) => app.savePrefs({ datev: { ...app.prefs().datev, consultant: '29098', client: '55003', accountLength: 6, ...o } }), run = () => datevExport(app, '2027-01-01', '2027-01-31', false)
    set({ accounts: { S19: '840010' } })
    const r = checkBatch(unzip(run().zip)['EXTF_Buchungsstapel_2027-01.csv'])
    expect(r.problems).toEqual([]); expect(r.rows.map((x) => [x[6], x[7]])).toEqual([['1000000', '840010'], ['1000700', '840010']])
    set({ accounts: { S19: '8400100' } }); expect(await code(run)).toBe('datev_accounts')
    set({ accounts: {}, debtor: '70000' }); expect(await code(run)).toBe('datev_accounts')
    set({ debtor: '10000000' }); expect(await code(run)).toBe('datev_accounts')
  })
  it('sichert, prüft und stellt wieder her', async () => {
    const app = newApp(), id = await mk(app), dir = tempDir(), file = join(dir, 'a.nrbackup')
    app.backup(file)
    await mk(app)
    expect(app.listDocs({ status: 'final' }).length).toBe(2)
    const safety = app.restore(file)
    expect(app.listDocs({ status: 'final' }).map((d) => d.id)).toEqual([id])
    expect(existsSync(safety) && app.db.verify().ok).toBe(true)
    expect(await code(() => app.restore('package.json'))).toBe('backup_invalid')
    expect(app.listDocs({ status: 'final' }).length).toBe(1)
    app.savePrefs({ backupDir: dir })
    expect([app.autoBackup() !== null, app.autoBackup()]).toEqual([true, null])
    expect(archiveExport(app, '2027-01-01', '2027-12-31').count).toBe(1)
  })
})
