import { afterEach, describe, expect, it } from 'vitest'
import { CASH } from '../src/core/accounts.ts'
import type { ModuleId } from '../src/core/modules.ts'
import { localToday } from '../src/core/calc.ts'
import { AppError } from '../src/core/errors.ts'
import { sha256 } from '../src/db/db.ts'
import type { App } from '../src/service/app.ts'
import { assignBank, bankState, importBank, releaseBank } from '../src/service/bank.ts'
import { cashMove, cashStart, cashState, cashUndo } from '../src/service/cashbook.ts'
import { closeMonth } from '../src/service/closing.ts'
import { bookWaiting, getEntry, listEntries, putPayment, saveEntry, waiting } from '../src/service/entries.ts'
import { setIncomingStatus } from '../src/service/incoming.ts'
import { profit } from '../src/service/profit.ts'
import type { EntryInput } from '../src/service/types.ts'
import { camt, type T } from './bank-samples.ts'
import { doc, line, partner } from './helpers.ts'
import { oldReceipt } from './old-till.ts'
import { newApp } from './service-helpers.ts'

/** Korrekturen, Nachträge und Belege zu Monaten, die schon abgeschlossen sind */
const stops: (() => unknown)[] = []
const Real = globalThis.Date
afterEach(async () => { globalThis.Date = Real; for (const f of stops.splice(0)) await f() })
/** Stellt die Uhr auf einen Tag. Sie läuft weiter, denn der Monatsabschluss wartet auf die nächste Millisekunde. */
const clock = (d: string) => {
  const off = Real.parse(`${d}T12:00:00Z`) - Real.now()
  globalThis.Date = class extends Real { constructor(...a: unknown[]) { super(...((a.length ? a : [Real.now() + off]) as [])) } static override now() { return Real.now() + off } } as DateConstructor
}
const code = async (f: () => unknown): Promise<string> => { try { await f(); return 'ok' } catch (e) { return e instanceof AppError ? e.code : (e as Error).message } }
const use = (app: App, ...m: ModuleId[]) => app.savePrefs({ modules: [...new Set([...app.prefs().modules, 'expenses' as const, ...m])] })
/** Eine Ausgabe, die Version 0.8 bar aus der Kasse mit TSE bezahlt hat */
const spent = (app: App, supplier: string, gross: string, tax: string): number => {
  const date = localToday(), id = saveEntry(app, { supplier, date, category: 'office', gross, taxes: [{ rate: '19', tax }], note: 'Bar über die Kasse' }), till = oldReceipt(app, { kind: 'expense', amount: `-${gross}`, cash: true, entryId: id })
  app.db.tx(() => putPayment(app, { entryId: id, date, amount: gross, type: 'payment', till, cash: true })); return id
}
const pdf = (s: string) => ({ name: `${s}.pdf`, bytes: new TextEncoder().encode(`%PDF-1.4 ${s}`) })
const load = async (app: App, l: T[]) => { await importBank(app, [{ name: 'auszug.xml', bytes: camt(l) }]); return bankState(app).rows[0] }
const cost = (o: Partial<EntryInput> = {}): EntryInput => ({ supplier: 'Papier Krause', number: 'K-1', date: '2026-10-08', category: 'office', gross: '119.00', taxes: [{ rate: '19', tax: '19.00' }], ...o })
const n = (app: App, table: string) => app.db.get<{ n: number }>(`SELECT count(*) n FROM ${table}`)!.n
const sound = (app: App) => expect(app.db.verify()).toMatchObject({ ok: true, problems: [] })
/** So speichert der Dialog einen Eintrag, an dem niemand Jahr, Betrag oder Zahlungsweg geändert hat. */
const again = (app: App, id: number, more: Partial<EntryInput>): EntryInput => {
  const e = getEntry(app, id), when = e.paidDate ?? '', turn = when.slice(5) <= '01-10' || when.slice(5) >= '12-22'
  return { id, supplier: e.supplier, number: e.number, date: e.date, dueDate: e.dueDate, category: e.category, gross: e.gross, taxes: e.taxes, vat: e.vat, years: e.years, taxYear: turn ? e.taxYear ?? Number(when.slice(0, 4)) : null, note: e.note, iban: e.iban, ...(e.bank ? {} : { paidDate: when, ...(e.till ? {} : { paidWith: e.way?.id ?? app.state().accounts.find((a) => !a.off)!.id }) }), ...more }
}
const invoice = (app: App, k: number, supplier: string, date: string, gross: string, tax: string) => app.db.run("INSERT INTO incoming (name, sha256, bytes, status, source, report, received_at, number, supplier, date, gross, currency, parsed) VALUES (?, ?, ?, 'new', 'file', '{}', '2026-12-02', ?, ?, ?, ?, 'EUR', ?)", `r${k}.xml`, sha256(Uint8Array.of(k)), Uint8Array.of(k), `R-${k}`, supplier, date, gross,
  JSON.stringify({ number: `R-${k}`, date, currency: 'EUR', typeCode: '380', seller: { name: supplier, country: 'DE' }, buyer: { name: 'Wir', country: 'DE' }, lines: [], groups: [{ category: 'S', rate: '19', net: '0', tax }], net: '0', tax, gross, prepaid: '0', payable: gross }))

describe('Zahlungen aus der früheren Kasse', () => {
  it('behält den Kassenbeleg, wenn eine Kartenzahlung vom Konto gelöst wird', async () => {
    clock('2026-11-10'); const app = newApp(), id = await app.finalize(app.saveDraft(doc({ eformat: 'pdf', date: '2026-11-05', serviceDate: '2026-11-05', dueDate: '2026-11-19', partner: { ...partner, isPrivate: true }, lines: [line({ qty: '1', unitPrice: '100' })] })))
    const nr = oldReceipt(app, { kind: 'settle', amount: '119.00', cash: false, docId: id }); app.db.tx(() => putPayment(app, { docId: id, date: localToday(), amount: '119.00', type: 'payment', till: nr, note: 'girocard' })); const p = app.getDoc(id).payments[0], tx = await load(app, [{ date: '2026-11-12', amount: '119.00', name: 'Kartenanbieter', text: 'Auszahlung' }])
    assignBank(app, tx.id, [{ paymentId: p.id, amount: '119.00' } as never]); clock('2026-12-28'); closeMonth(app, '2026-11'); releaseBank(app, tx.id)
    const now = app.getDoc(id).payments.filter((x) => !x.voided); expect(now).toHaveLength(1); expect(now[0]).toMatchObject({ till: nr, note: p.note, bank: 0 }); expect(await code(() => app.voidPayment(now[0].id))).toBe('till_only')
    expect(app.getDoc(id)).toMatchObject({ open: '0.00' }); sound(app)
  })
  it('hängt eine E-Rechnung an die Kassenausgabe und lässt andere nicht darauf warten', async () => {
    clock('2026-11-30'); const app = newApp(); use(app); spent(app, 'Schreibwaren Schmidt', '23.80', '3.80'); spent(app, 'Blumen Weiß', '10.70', '1.71')
    clock('2026-12-28'); closeMonth(app, '2026-11'); const a = invoice(app, 1, 'Schreibwaren Schmidt', '2026-12-01', '23.80', '3.80'); setIncomingStatus(app, a, 'checked')
    expect(listEntries(app).find((e) => e.supplier === 'Schreibwaren Schmidt')).toMatchObject({ incomingId: a, date: '2026-11-30', gross: '23.80', hasFile: true })
    // Die Steuer auf dem Kassenbeleg bleibt stehen, auch wenn die Rechnung eine andere nennt.
    invoice(app, 2, 'Blumen Weiß', '2026-12-01', '10.70', '0.70'); invoice(app, 3, 'Anderer', '2026-12-05', '119.00', '19.00'); app.db.run("UPDATE incoming SET status = 'checked'"); expect(bookWaiting(app)).toBe(2); expect(waiting(app)).toEqual([]); expect(listEntries(app)).toHaveLength(3); expect(listEntries(app).find((e) => e.supplier === 'Blumen Weiß')).toMatchObject({ tax: '1.71', hasFile: true }); sound(app)
  })
  it('nimmt einen Beleg zu einer Ausgabe vom Jahresende an', async () => {
    clock('2026-12-28'); const app = newApp(); use(app); const id = spent(app, 'Schreibwaren Schmidt', '23.80', '3.80')
    clock('2027-02-05'); expect(saveEntry(app, again(app, id, { note: 'x' }))).toBe(id); closeMonth(app, '2026-12'); expect(saveEntry(app, again(app, id, { files: [pdf('bon')] }))).toBe(id); expect(getEntry(app, id)).toMatchObject({ note: 'x', taxYear: null, hasFile: true }); sound(app)
  })
})
describe('Ausgaben', () => {
  it('ändert nichts, wenn nur Notiz oder Beleg dazukommt', async () => {
    clock('2027-02-05'); const app = newApp(); use(app); const tx = await load(app, [{ date: '2026-12-28', amount: '-49.95', name: 'Telekom', text: 'Festnetz' }]); assignBank(app, tx.id, [], { category: 'telecom', taxRate: '19' } as never); const bank = listEntries(app)[0].id
    // Zahlungen aus älteren Versionen nennen kein Konto.
    const hand = saveEntry(app, cost({ date: '2026-12-20', paidDate: '2026-12-29' })); expect(app.db.get('SELECT account FROM payments WHERE entry_id = ?', hand)).toMatchObject({ account: null })
    closeMonth(app, '2027-01'); const before = [n(app, 'entries'), n(app, 'payments')]
    for (const id of [bank, hand]) { expect(saveEntry(app, again(app, id, { files: [pdf(`b${id}`)], note: 'geprüft' }))).toBe(id); expect(getEntry(app, id)).toMatchObject({ late: false, note: 'geprüft', taxYear: null }) }
    expect([n(app, 'entries'), n(app, 'payments')]).toEqual(before)
    // Ein anderes Jahr ist dagegen eine echte Änderung.
    const moved = saveEntry(app, again(app, hand, { taxYear: 2027 })); expect(moved).not.toBe(hand); expect(getEntry(app, moved)).toMatchObject({ taxYear: 2027, late: true }); sound(app)
  })
  it('lässt das Kassenbuch in Ruhe, solange sich kein Geld bewegt', async () => {
    clock('2026-10-20'); const app = newApp(); use(app, 'cashbook'); cashStart(app, '0', '2026-10-01')
    const income = saveEntry(app, cost({ supplier: 'Schrott', number: 'S1', category: 'income', date: '2026-10-02', paidDate: '2026-10-02', paidWith: CASH })); cashMove(app, { kind: 'bank_out', date: '2026-10-05', amount: '100' }); const spent = saveEntry(app, cost({ gross: '11.90', taxes: [{ rate: '19', tax: '1.90' }], paidDate: '2026-10-09', paidWith: CASH }))
    clock('2026-12-28'); closeMonth(app, '2026-10'); const rows = n(app, 'cash_book'), year = profit(app, 2026).profit
    // Das Geld aus der Einnahme ist längst ausgegeben, und das Modul ist aus.
    const a = saveEntry(app, again(app, income, { supplier: 'Schrotthandel' })); app.savePrefs({ modules: app.prefs().modules.filter((m) => m !== 'cashbook') }); const b = saveEntry(app, again(app, spent, { category: 'goods' })); const c = saveEntry(app, again(app, b, { number: 'K-9' }))
    expect(n(app, 'cash_book')).toBe(rows); expect(getEntry(app, a)).toMatchObject({ status: 'paid', supplier: 'Schrotthandel', late: true }); expect(getEntry(app, c)).toMatchObject({ status: 'paid', category: 'goods', number: 'K-9', way: { id: CASH } }); expect(profit(app, 2026).profit).toBe(year)
    const book = cashState(app, '2026-10'), row = book.rows.find((r) => r.entryId === c)!; expect(row).toMatchObject({ undone: false, amount: '-11.90' }); expect(book.rows.find((r) => r.entryId === a)).toMatchObject({ undone: false }); expect(book.balance).toBe('7.10')
    cashUndo(app, row.id); expect(cashState(app, '2026-10').balance).toBe('19.00'); expect(listEntries(app).map((e) => e.id)).toEqual([a]); sound(app)
  })
})
