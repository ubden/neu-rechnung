import { renameSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { describe, expect, it } from 'vitest'
import { AppError } from '../src/core/errors.ts'
import { localToday } from '../src/core/calc.ts'
import { fillName, validNamePattern } from '../src/core/filename.ts'
import { kindOn, MODULES, TRADES, toggled, tradeModules, tradeOf } from '../src/core/modules.ts'
import type { DocKind } from '../src/core/types.ts'
import { MIGRATIONS } from '../src/db/db.ts'
import { listEntries } from '../src/service/entries.ts'
import { archiveExport } from '../src/service/exports.ts'
import { addFiles, deleteFile, getExtras, saveNote, setFileSend } from '../src/service/extras.ts'
import { mailDraft } from '../src/service/mailer.ts'
import { saveRecurring, runRecurring } from '../src/service/recurring.ts'
import { doc, line, newValidator } from './helpers.ts'
import { newApp, tempDir, unzip, dbFile } from './service-helpers.ts'

// Folgebelege tragen das heutige Datum.
const Y = localToday().slice(0, 4)
type A = ReturnType<typeof newApp>
const code = async (f: () => unknown): Promise<string> => { try { await f(); return 'ok' } catch (e) { return e instanceof AppError ? e.code : (e as Error).message } }
const status = (app: A, id: number) => app.getDoc(id).payStatus
const next = (app: A, id: number, k: DocKind, more?: number[], pick?: string[]) => app.createFollowUp(id, k, more, pick)
const qty = (app: A, id: number) => app.getDoc(id).data.lines.map((l) => l.qty)
const text = async (b: Uint8Array) => { const d = await getDocument({ data: new Uint8Array(b), verbosity: 0 }).promise, out: string[] = []; for (let i = 1; i <= d.numPages; i++) out.push(...(await (await d.getPage(i)).getTextContent()).items.map((x) => ('str' in x ? x.str : ''))); return out.join(' ') }
const order = async (app: A, o = {}) => app.finalize(app.saveDraft(doc({ kind: 'order', dueDate: undefined, serviceDate: undefined, eformat: 'pdf', lines: [line({ id: 'a', name: 'Tisch', qty: '10', unit: 'C62', unitPrice: '100' }), line({ id: 'b', name: 'Stuhl', qty: '4', unit: 'C62', unitPrice: '50' })], ...o })))

describe('Angebot, Auftrag, Lieferschein, Rechnung', () => {
  it('nimmt nur gewählte Wahlpositionen mit und rechnet sie im Angebot nicht ein', async () => {
    const app = newApp(), q = await app.finalize(app.saveDraft(doc({ kind: 'quote', eformat: 'pdf', lines: [line({ id: 'f', qty: '1', unitPrice: '100' }), line({ id: 'w', name: 'Wartung', qty: '1', unitPrice: '40', optional: 'optional' }), line({ id: 'x', name: 'Eiche', qty: '1', unitPrice: '70', optional: 'alternative' })] })))
    expect(app.getDoc(q).net).toBe('100.00')
    expect(await text(app.artifact(app.getDoc(q).artifacts[0].id).bytes)).toMatch(/Wahlposition, nicht in der Summe enthalten[\s\S]*Alternativposition/)
    const o = next(app, q, 'order', undefined, ['w']), d = app.getDoc(o)
    expect(d.data.lines.map((l) => [l.trace, l.optional])).toEqual([[['f'], undefined], [['w'], undefined]])
    expect(d.net).toBe('140.00')
    expect(app.getDoc(next(app, q, 'invoice')).net).toBe('100.00')
    expect(app.check(doc({ lines: [line({ optional: 'optional' })] })).issues.map((i) => i.code)).toContain('optional_quote_only')
    expect(app.check(doc({ kind: 'quote', lines: [line({ optional: 'optional' })] })).issues.map((i) => i.code)).toContain('all_optional')
  })
  it('liefert in Teilen, bündelt offene Lieferscheine und schließt den Auftrag ab', async () => {
    const app = newApp(), o = await order(app)
    expect(app.getDoc(o)).toMatchObject({ number: 'AB-2027-0001', payStatus: 'pending', dueDate: null })
    const first = next(app, o, 'delivery'), d1 = app.getDoc(first).data
    app.saveDraft({ ...d1, serviceDate: '2027-02-03', lines: [{ ...d1.lines[0], qty: '6' }] }, first)
    expect(status(app, o)).toBe('pending')
    await app.finalize(first)
    expect(status(app, o)).toBe('in_progress')
    const second = next(app, o, 'delivery')
    expect(qty(app, second)).toEqual(['4', '4'])
    app.saveDraft({ ...app.getDoc(second).data, serviceDate: '2027-02-10' }, second); await app.finalize(second)
    expect([status(app, o), status(app, first), status(app, second)]).toEqual(['delivered', 'unbilled', 'unbilled'])
    expect(await code(() => next(app, o, 'delivery'))).toBe('all_delivered')
    expect(app.openDeliveries(first).map((x) => x.id)).toEqual([second])
    const inv = next(app, second, 'invoice', [first]), d = app.getDoc(inv).data
    expect(d).toMatchObject({ kind: 'collective', periodStart: '2027-02-03', periodEnd: '2027-02-10', eformat: 'zugferd' })
    expect(d.serviceDate).toBeUndefined()
    expect(d.lines.map((l) => [l.qty, l.deliveryNote, l.periodStart])).toEqual([['6', `LS-${Y}-0001`, '2027-02-03'], ['4', `LS-${Y}-0002`, '2027-02-10'], ['4', `LS-${Y}-0002`, '2027-02-10']])
    expect(d.refs?.map((r) => r.number)).toEqual(['AB-2027-0001', `LS-${Y}-0001`, `LS-${Y}-0002`])
    expect(app.check(d).issues).toEqual([])
    await app.finalize(inv)
    expect([o, first, second].map((x) => status(app, x))).toEqual(['settled', 'settled', 'settled'])
    expect(await code(() => next(app, first, 'invoice'))).toBe('all_billed')
    // Nach dem Storno der Rechnung ist wieder alles zu berechnen.
    await app.finalize(next(app, inv, 'cancellation'))
    expect([o, first, second].map((x) => status(app, x))).toEqual(['delivered', 'unbilled', 'unbilled'])
    expect(qty(app, next(app, o, 'invoice'))).toEqual(['10', '4'])
  })
  it('erkennt Lieferungen als berechnet, wenn die Rechnung aus dem Auftrag kam, und warnt vor Doppeltem', async () => {
    const app = newApp(), o = await order(app), ls = await app.finalize(next(app, o, 'delivery')), twice = next(app, ls, 'invoice'), over = next(app, o, 'invoice')
    await app.finalize(over)
    expect([status(app, o), status(app, ls)]).toEqual(['settled', 'settled'])
    expect(app.check(app.getDoc(twice).data).issues.map((i) => [i.field, i.code])).toEqual([['lines.0.qty', 'already_billed'], ['lines.1.qty', 'already_billed']])
    expect(await code(() => next(app, ls, 'invoice'))).toBe('all_billed')
    const app2 = newApp(), o2 = await order(app2), ls2 = app2.getDoc(next(app2, o2, 'delivery')).data
    expect(app2.check({ ...ls2, lines: [{ ...ls2.lines[0], qty: '11' }, ls2.lines[1]] }).issues.map((i) => i.code)).toEqual(['over_delivery'])
    // Eine Korrektur ersetzt ihre Rechnung und zählt nicht doppelt.
    const inv = await app2.finalize(next(app2, o2, 'invoice')), corr = next(app2, inv, 'correction')
    expect(app2.check(app2.getDoc(corr).data).issues.filter((i) => i.code === 'already_billed')).toEqual([])
    await app2.finalize(corr)
    expect(status(app2, o2)).toBe('settled')
  })
  it('storniert Auftrag und Lieferschein ohne Löschen und nur, solange nichts darauf aufbaut', async () => {
    const app = newApp(), o = await order(app), ls = await app.finalize(next(app, o, 'delivery'))
    expect(await code(() => app.voidDoc(o, true))).toBe('void_linked')
    app.voidDoc(ls, true)
    expect([status(app, ls), status(app, o)]).toEqual(['cancelled', 'pending'])
    expect(await code(() => next(app, ls, 'invoice'))).toBe('doc_void')
    app.voidDoc(o, true); expect(status(app, o)).toBe('cancelled')
    app.voidDoc(o, false); app.voidDoc(ls, false)
    expect([status(app, ls), status(app, o)]).toEqual(['unbilled', 'delivered'])
    const inv = await app.finalize(app.saveDraft(doc())); expect(await code(() => app.voidDoc(inv, true))).toBe('locked')
    expect(app.db.verify().ok).toBe(true)
  })
  it('stellt Abschläge und Schlussrechnung aus einem Auftrag', async () => {
    const app = newApp(), o = await order(app), p = next(app, o, 'partial')
    expect(app.getDoc(p).data.lines.every((l) => !l.trace)).toBe(true)
    await app.finalize(p); app.addPayment({ docId: p, date: '2027-02-01', amount: app.getDoc(p).gross, type: 'payment' })
    expect(status(app, o)).toBe('in_progress')
    const f = next(app, o, 'final', [p]); await app.finalize(f)
    expect(status(app, o)).toBe('settled')
  })
  it('wiederholt eine Rechnung aus einem Auftrag ohne alten Bezug', async () => {
    const app = newApp(), inv = await app.finalize(next(app, await order(app), 'invoice'))
    saveRecurring(app, { name: 'x', interval: 'monthly', next_date: '2027-02-01', end_date: null, active: 1, data: app.getDoc(inv).data })
    runRecurring(app, '2027-02-01')
    const d = app.getDoc(app.listDocs({ status: 'draft' })[0].id).data
    expect([d.refs, d.sourceIds, d.lines.some((l) => l.trace)]).toEqual([undefined, undefined, false])
    expect(app.check(d).issues.filter((i) => i.code === 'already_billed')).toEqual([])
  })
})

describe('Belege', () => {
  it('druckt den Lieferschein ohne Preise und an die Lieferadresse', async () => {
    const app = newApp(), o = await order(app, { deliverTo: { name: 'Lager Nord', street: 'Kai 3', zip: '20457', city: 'Hamburg', country: 'DE' } }), ls = await app.finalize(next(app, o, 'delivery'))
    const a = await text(app.artifact(app.getDoc(o).artifacts[0].id).bytes), l = await text(app.artifact(app.getDoc(ls).artifacts[0].id).bytes)
    expect(a).toContain('Auftragsbestätigung'); expect(a).toContain('Auftragssumme'); expect(a).toContain('Lieferadresse: Lager Nord'); expect(a).not.toMatch(/IBAN.*scannen|Zahlbar/)
    expect(l).toContain('Lieferschein'); expect(l).toContain('Lager Nord'); expect(l).toContain('AB-2027-0001'); expect(l).toContain('Ware vollständig erhalten'); expect(l).not.toMatch(/100,00|1\.000,00|Netto|USt\. 19|€/)
  })
  it.each(['xrechnung-cii', 'xrechnung-ubl', 'zugferd'] as const)('nennt Auftrag und Lieferschein in %s und besteht die amtliche Prüfung', async (eformat) => {
    const app = newApp(), ls = await app.finalize(next(app, await order(app, { orderRef: 'B-77' }), 'delivery')), inv = next(app, ls, 'invoice')
    app.saveDraft({ ...app.getDoc(inv).data, eformat }, inv); await app.finalize(inv)
    const file = app.artifact(app.getDoc(inv).artifacts[0].id), { report } = await newValidator().validate(file.bytes, file.name)
    expect(report).toMatchObject({ isEInvoice: true }); expect(report.messages.filter((m) => m.severity === 'error')).toEqual([])
    if (eformat !== 'zugferd') { const x = Buffer.from(file.bytes).toString(); expect(x).toMatch(eformat.endsWith('cii') ? /SellerOrderReferencedDocument><ram:IssuerAssignedID>AB-2027-0001/ : /SalesOrderID>AB-2027-0001/); expect(x).toContain(eformat.endsWith('cii') ? `DespatchAdviceReferencedDocument><ram:IssuerAssignedID>LS-${Y}-0001` : `DespatchDocumentReference><cbc:ID>LS-${Y}-0001`) }
  })
  it('benennt Dateien nach dem gewählten Muster', async () => {
    const v = { BELEGART: 'Rechnung', NUMMER: 'RE-1', DATUM: '2027-01-15', JAHR: '2027', MONAT: '01', KUNDE: 'A/B: "GmbH"', KUNDENNUMMER: '' }
    expect(fillName('{NUMMER}_{KUNDENNUMMER}_{DATUM}', v)).toBe('RE-1_2027-01-15')
    expect(['{NUMMER}', '{DATUM}', 'a/{NUMMER}', '{NUMMER}{FALSCH}', '{NUMMER'].map(validNamePattern)).toEqual([true, false, false, false, false])
    const app = newApp()
    expect(await code(() => app.savePrefs({ fileName: '{KUNDE}' }))).toBe('file_name')
    app.savePrefs({ fileName: '{NUMMER} {KUNDE}' })
    const name = app.getDoc(await app.finalize(app.saveDraft(doc({ eformat: 'zugferd' })))).artifacts[0].name
    expect(name).toMatch(/^RE-2027-0001 Käufer.*AG\.pdf$/); expect(name).not.toMatch(/[<>:"/\\|?*]/)
  })
})

describe('Module', () => {
  it('blendet nur aus und kennt für jede Betriebsart eine Auswahl', () => {
    // Kasse und Kassenbuch bringen Pflichten mit sich, ein Onlineshop braucht eine Verbindung. Sie bleiben aus, bis sie jemand einschaltet.
    expect(newApp().prefs().modules).toEqual(MODULES.filter((m) => !['till', 'cashbook', 'shops'].includes(m)))
    expect((Object.keys(TRADES) as (keyof typeof TRADES)[]).some((t) => tradeModules(t, []).some((m) => m === 'till' || m === 'cashbook' || m === 'shops'))).toBe(false)
    expect([tradeModules('trade', ['till']).includes('till'), toggled(['quotes'], 'till', true), toggled(['quotes', 'quick_sale', 'till'], 'quick_sale', false)]).toEqual([true, ['quotes', 'quick_sale', 'till'], ['quotes']])
    expect((Object.keys(TRADES) as (keyof typeof TRADES)[]).map((t) => tradeOf([...TRADES[t], 'till', 'shops']))).toEqual(['service', 'craft', 'trade', 'all'])
    expect([kindOn('invoice', []), kindOn('cancellation', []), kindOn('order', []), kindOn('order', ['orders'])]).toEqual([true, true, false, true])
    const app = newApp(); app.savePrefs({ modules: ['orders', 'gibt-es-nicht' as never] }); expect(app.prefs().modules).toEqual(['orders'])
  })
})

describe('Interne Notiz und Dateien', () => {
  it('bleibt nach dem Festschreiben änderbar, schützt aber verschickte Dateien', async () => {
    const app = newApp(), id = await app.finalize(app.saveDraft(doc())), b = (s: string) => new TextEncoder().encode(s)
    saveNote(app, id, 'Kunde ruft zurück'); addFiles(app, id, [{ name: 'Foto.png', bytes: b('x') }, { name: 'AGB.pdf', bytes: b('y') }]); addFiles(app, id, [{ name: 'Foto.png', bytes: b('x') }])
    const [foto, agb] = getExtras(app, id).files
    expect(getExtras(app, id)).toMatchObject({ note: 'Kunde ruft zurück', files: [{ name: 'Foto.png', mime: 'image/png', size: 1 }, { name: 'AGB.pdf' }] })
    setFileSend(app, agb.id, true)
    expect(mailDraft(app, { docId: id }).extras.map((f) => [f.name, f.send])).toEqual([['Foto.png', false], ['AGB.pdf', true]])
    app.db.run('UPDATE doc_files SET sent_at = ? WHERE id = ?', '2027-01-16T10:00:00Z', agb.id)
    expect(await code(() => deleteFile(app, agb.id))).toBe('LOCKED'); deleteFile(app, foto.id)
    expect(getExtras(app, id).files).toHaveLength(1)
    const z = Object.keys(unzip((await archiveExport(app, '2027-01-01', '2027-12-31')).zip))
    expect(z.filter((n) => n.startsWith('Anlagen/'))).toEqual([`Anlagen/RE-2027-0001/${agb.id}_AGB.pdf`])
    expect(await code(() => addFiles(app, id, [{ name: 'leer.txt', bytes: new Uint8Array() }]))).toBe('file_empty')
    expect(app.db.verify().ok).toBe(true)
  })
  it('verschwindet mit einem gelöschten Entwurf', () => {
    const app = newApp(), id = app.saveDraft(doc()); saveNote(app, id, 'x'); addFiles(app, id, [{ name: 'a.txt', bytes: new Uint8Array([1]) }])
    app.deleteDraft(id); expect(app.db.all('SELECT 1 FROM doc_files UNION ALL SELECT 1 FROM doc_notes')).toEqual([])
  })
})

it.each(MIGRATIONS.slice(1).map((_, i) => i + 1))('übernimmt eine Datenbank mit Stand %i unverändert', async (v) => {
  const dir = tempDir(), app = newApp({ dataDir: dir }), id = await app.finalize(app.saveDraft(doc())), sum = app.getDoc(id).artifacts[0].sha256
  app.addPayment({ docId: id, date: '2026-01-05', amount: '10', type: 'payment' }); dbFile(app); app.db.raw.close()
  // Eine Datei mit dem alten Aufbau anlegen und die Daten in die damals vorhandenen Spalten übertragen.
  const now = join(dir, 'neu-rechnung.db'), next = join(dir, 'neu.db'); renameSync(now, next)
  const raw = new DatabaseSync(now); raw.exec('PRAGMA foreign_keys = OFF'); for (const m of MIGRATIONS.slice(0, v)) raw.exec(m)
  raw.exec(`ATTACH '${next.replaceAll("'", "''")}' AS n`)
  for (const { name } of raw.prepare("SELECT name FROM main.sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as { name: string }[]) {
    const cols = (raw.prepare(`PRAGMA main.table_info(${name})`).all() as { name: string }[]).map((c) => c.name).join(', ')
    raw.exec(`INSERT OR REPLACE INTO main.${name} (${cols}) SELECT ${cols} FROM n.${name}`)
  }
  raw.exec(`DETACH n; PRAGMA user_version = ${v}`); raw.close()
  const again = newApp({ dataDir: dir, setup: false })
  expect(again.getDoc(id).artifacts[0].sha256).toBe(sum); expect(again.getDoc(id).payments).toHaveLength(1); expect(again.db.verify().ok).toBe(true)
  expect(again.db.get('PRAGMA user_version')!.user_version).toBe(MIGRATIONS.length); expect(again.db.all('PRAGMA foreign_key_check')).toEqual([])
  saveNote(again, id, 'geht'); expect(getExtras(again, id).note).toBe('geht'); expect(listEntries(again)).toEqual([])
})
