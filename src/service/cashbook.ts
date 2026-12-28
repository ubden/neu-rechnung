import type Big from 'big.js'
import { dec, localToday, m2, r2, taxIn } from '../core/calc.ts'
import { CASH } from '../core/accounts.ts'
import { fold, guessCategory } from '../core/categories.ts'
import { AppError } from '../core/errors.ts'
import { fmtDate, fmtEur } from '../core/format.ts'
import { corporate } from '../core/legal-rules.ts'
import type { MoveKind } from '../core/till.ts'
import type { Booking } from '../export/datev.ts'
import { cashPdf } from '../pdf/cashbook.ts'
import type { App } from './app.ts'
import type { AccountKey } from './defaults.ts'
import { cancelEntry, dropPayment, putPayment, writeEntry } from './entries.ts'
import { tillReady } from './till.ts'
import type { CashInput, CashKind, CashRow, CashState } from './types.ts'

/**
 * Kassenbuch zu einer offenen Kasse, also einer Geldkassette ohne elektronische Aufzeichnung.
 * Es übernimmt, was vorher auf Papier festgehalten wurde (Quittung, Kassenbericht), wie es Nr. 1.5.3 des AEAO zu § 146a AO für Buchhaltungsprogramme beschreibt.
 * Deshalb verlangt jede Zahlung zu einer Rechnung die Nummer der Quittung, und das Programm druckt hier selbst keine. Wer am Tresen verkauft, braucht die Kasse mit TSE (till.ts).
 */
interface Raw { id: number; date: string; kind: CashKind; amount: string; text: string; receipt: string; doc_id: number | null; entry_id: number | null; ref_id: number | null; bank_tx: number | null; bank_made: number; created_at: string }
const ISO = /^\d{4}-\d{2}-\d{2}$/
const TEXT: Record<Exclude<CashKind, 'settle' | 'expense' | 'income' | 'count'>, string> = { opening: 'Anfangsbestand', bank_out: 'Zur Bank gebracht', bank_in: 'Von der Bank geholt', private_out: 'Privatentnahme', private_in: 'Privateinlage' }
const OUT = new Set<CashKind>(['bank_out', 'private_out', 'expense'])
const all = (app: App): Raw[] => app.db.all<Raw>('SELECT * FROM cash_book ORDER BY date, id')
const sum = (l: Pick<Raw, 'amount'>[]): Big => l.reduce((s, r) => s.plus(r.amount), dec(0))
/** Kassenbuch eingeschaltet und zuständig. Ist die Kasse mit TSE eingerichtet, läuft alles Bargeld dort. */
export const cashOn = (app: App): boolean => app.prefs().modules.includes('cashbook') && !tillReady(app)

/** Schreibt eine Zeile. Zeilen sind sofort fest, Fehler werden mit einer Gegenbuchung aufgehoben. Nur in einer Transaktion aufrufen. */
function add(app: App, x: { date: string; kind: CashKind; amount: Big; text: string; receipt?: string; docId?: number; entryId?: number; ref?: number; tx?: number; made?: boolean }): number {
  if (!ISO.test(x.date)) throw new AppError('required', 'date')
  if (x.date > localToday()) throw new AppError('cash_future')
  if (!x.ref && x.kind !== 'opening' && !cashOn(app)) throw new AppError(tillReady(app) ? 'cash_till' : 'cash_off')
  let rows = all(app)
  if (!rows.length && x.kind !== 'opening') { add(app, { date: x.date, kind: 'opening', amount: dec(0), text: TEXT.opening }); rows = all(app) }
  if (rows.length && x.date < rows[0].date) throw new AppError('cash_before', fmtDate(rows[0].date))
  // Eine Kasse kann nie weniger als nichts enthalten, an keinem Tag. Das ist auch das Erste, was bei einer Prüfung auffällt.
  if (x.amount.lt(0)) {
    const days = [x.date, ...new Set(rows.filter((r) => r.date > x.date).map((r) => r.date))], low = days.map((d) => sum(rows.filter((r) => r.date <= d))).reduce((a, b) => (a.lt(b) ? a : b))
    if (low.plus(x.amount).lt(0)) throw new AppError('cash_short', fmtEur(m2(low)))
  }
  const id = app.db.run('INSERT INTO cash_book (id, date, kind, amount, text, receipt, doc_id, entry_id, ref_id, bank_tx, bank_made, created_at) VALUES ((SELECT coalesce(max(id), 0) + 1 FROM cash_book),?,?,?,?,?,?,?,?,?,?,?)', x.date, x.kind, m2(x.amount), x.text.trim().slice(0, 200), (x.receipt ?? '').trim().slice(0, 60), x.docId ?? null, x.entryId ?? null, x.ref ?? null, x.tx ?? null, x.made ? 1 : 0, new Date().toISOString())
  app.db.audit('book', 'cash_book', id, { date: x.date, kind: x.kind, amount: m2(x.amount), ...(x.ref ? { undoes: x.ref } : {}), hash: app.db.cashHash(id) })
  return id
}
/** Zahlung einer Ausgabe oder Einnahme aus dem Kassenbuch. Nur in einer Transaktion aufrufen. */
export const cashForEntry = (app: App, x: { entryId: number; date: string; amount: string; text: string; receipt: string }): number => add(app, { date: x.date, kind: x.amount.startsWith('-') ? 'expense' : 'income', amount: dec(x.amount), text: x.text, receipt: x.receipt, entryId: x.entryId })
/** Gegenbuchung am selben Tag, damit der Bestand jedes Tages stimmt. Wann sie entstand, steht im Protokoll. Nur in einer Transaktion aufrufen. */
export function cashReverse(app: App, id: number): number {
  const r = app.db.get<Raw & Record<string, never>>('SELECT * FROM cash_book WHERE id = ?', id)
  if (!r || r.ref_id !== null || app.db.get('SELECT 1 FROM cash_book WHERE ref_id = ?', id)) throw new AppError('cash_undone')
  return add(app, { date: r.date, kind: r.kind, amount: dec(r.amount).neg(), text: `Storno zu Nr. ${id}: ${r.text}`, receipt: r.receipt, docId: r.doc_id ?? undefined, entryId: r.entry_id ?? undefined, ref: id })
}

export function cashStart(app: App, amount: string, date = localToday()): void {
  if (all(app).length) throw new AppError('changed_meanwhile')
  const a = r2(dec(amount || '0')); if (a.lt(0)) throw new AppError('amount_zero')
  app.db.tx(() => { add(app, { date, kind: 'opening', amount: a, text: TEXT.opening }) })
}
/** Eine Rechnung wurde bar bezahlt oder erstattet. Der Betrag trägt das Vorzeichen der Zahlung, wie bei einer Überweisung. */
export function cashPay(app: App, x: { docId: number; amount: string; date: string; receipt: string }): number {
  const src = app.source(x.docId), a = r2(dec(x.amount)), own = src.data.kind === 'self_billing'
  if (a.eq(0)) throw new AppError('amount_zero')
  if (!x.receipt?.trim()) throw new AppError('required', 'receipt')
  return app.db.tx(() => {
    const id = add(app, { date: x.date, kind: 'settle', amount: own ? a.neg() : a, text: [src.number, src.data.partner.name].filter(Boolean).join(', '), receipt: x.receipt, docId: x.docId })
    putPayment(app, { docId: x.docId, date: x.date, amount: m2(a), type: 'payment', cash: true, cashId: id, note: x.receipt.trim().slice(0, 60) })
    return id
  })
}
/** Bargeld bewegt sich ohne Rechnung: Bank, privat, Ausgabe oder Einnahme. */
export function cashMove(app: App, x: CashInput): number {
  const a = r2(dec(x.amount)), c = app.company(), text = x.text?.trim() ?? '', kind: MoveKind = x.kind
  if (a.lte(0)) throw new AppError('amount_zero')
  if (kind.startsWith('private') && corporate(c)) throw new AppError('till_private')
  if (kind !== 'expense' && kind !== 'income') return app.db.tx(() => add(app, { date: x.date, kind, amount: OUT.has(kind) ? a.neg() : a, text: text || TEXT[kind], receipt: x.receipt }))
  if (!text) throw new AppError('required', 'supplier')
  const rate = c.smallBusiness ? '0' : x.rate ?? '19', guess = guessCategory(text, kind === 'income')
  return app.db.tx(() => {
    const e = writeEntry(app, { supplier: text, number: x.receipt, date: x.date, category: x.category ?? guess?.category ?? (kind === 'income' ? 'income' : 'other'), gross: m2(a), taxes: rate === '0' ? [] : [{ rate, tax: taxIn(a, rate) }], files: x.files, paidDate: x.date, paidWith: CASH })
    return app.db.get<{ id: number }>('SELECT max(id) id FROM cash_book WHERE entry_id = ?', e)!.id
  })
}
/** Hebt eine Zeile auf, die für sich steht. Zahlungen zu Rechnungen und Ausgaben werden dort aufgehoben, damit beides zusammenpasst. */
export function cashUndo(app: App, id: number): void {
  const r = app.db.get<Raw & Record<string, never>>('SELECT * FROM cash_book WHERE id = ?', id)
  if (!r || r.kind === 'opening') throw new AppError('cash_undone')
  if (r.bank_tx !== null) throw new AppError('cash_linked')
  app.db.tx(() => {
    const p = app.db.get<{ id: number; entry_id: number | null }>('SELECT id, entry_id FROM live_payments WHERE cash_id = ?', id)
    if (p) dropPayment(app, p.id); else cashReverse(app, id)
    // Eine reine Kassenausgabe ohne Beleg verschwindet mit. Hängt ein Beleg daran, bleibt sie offen stehen.
    if (p?.entry_id && !app.db.get('SELECT 1 FROM entry_files WHERE entry_id = ?1 AND voided = 0 UNION ALL SELECT 1 FROM entries WHERE id = ?1 AND incoming_id IS NOT NULL', p.entry_id)) cancelEntry(app, p.entry_id, { cash: id })
  })
}
/** Vergleicht das gezählte Geld mit dem Kassenbuch. Eine Differenz wird offen ausgewiesen, nie stillschweigend angepasst. */
export function cashCount(app: App, counted: string): { diff: string } {
  const rows = all(app), c = r2(dec(counted)), diff = c.minus(sum(rows))
  if (!rows.length || c.lt(0)) throw new AppError('amount_zero')
  app.db.tx(() => add(app, { date: localToday(), kind: 'count', amount: diff, text: `Gezählt: ${fmtEur(m2(c))}${diff.eq(0) ? '' : diff.gt(0) ? ', Überschuss' : ', Fehlbetrag'}` }))
  return { diff: m2(diff) }
}

// ---- Verbindung zum Konto ----
const AT_BANK = /bareinzahlung|bargeldeinzahlung|einzahlungsautomat|sb.?einzahlung|barauszahlung|bargeldauszahlung|bargeldabhebung|geldautomat|\bga.?nr|\bcash (deposit|withdrawal)|\batm\b/
/** Bargeld, das am Schalter oder Automaten bewegt wurde */
export const isCashTx = (t: { name: string; purpose: string }): boolean => AT_BANK.test(fold(`${t.name} ${t.purpose}`))
/** Dieselbe Bewegung steht auch im Kassenbuch: eine schon eingetragene wird verbunden, sonst entsteht sie hier. Nur in einer Transaktion aufrufen. */
export function cashFromBank(app: App, t: { id: number; date: string; name: string; purpose: string }, amount: Big): void {
  if (!cashOn(app) || !isCashTx(t)) return
  const kind: CashKind = amount.gt(0) ? 'bank_out' : 'bank_in', want = m2(amount.neg())
  const hand = app.db.all<Raw>('SELECT * FROM cash_book c WHERE kind = ? AND amount = ? AND bank_tx IS NULL AND ref_id IS NULL AND NOT EXISTS (SELECT 1 FROM cash_book x WHERE x.ref_id = c.id)', kind, want).map((r) => ({ r, gap: Math.abs(Date.parse(r.date) - Date.parse(t.date)) / 864e5 })).filter((x) => x.gap <= 10).sort((a, b) => a.gap - b.gap)[0]?.r
  if (hand) { app.db.run('UPDATE cash_book SET bank_tx = ? WHERE id = ?', t.id, hand.id); app.db.audit('bank_link', 'cash_book', hand.id, { bank: t.id }); return }
  // Aus der Zeit vor dem Kassenbuch gibt es dort nichts nachzutragen.
  const first = all(app)[0]; if (first && t.date < first.date) return
  add(app, { date: t.date, kind, amount: dec(want), text: TEXT[kind], tx: t.id, made: true })
}
export function cashUnbank(app: App, tx: number): void {
  for (const r of app.db.all<Raw>('SELECT * FROM cash_book c WHERE bank_tx = ? AND ref_id IS NULL AND NOT EXISTS (SELECT 1 FROM cash_book x WHERE x.ref_id = c.id)', tx)) {
    app.db.run('UPDATE cash_book SET bank_tx = NULL WHERE id = ?', r.id)
    if (r.bank_made) cashReverse(app, r.id); else app.db.audit('bank_unlink', 'cash_book', r.id, { bank: tx })
  }
}

// ---- Ansicht und Ausgabe ----
/** Die nächste Quittungsnummer: letzte Zahl plus eins, führende Nullen bleiben */
export function nextReceipt(app: App): string {
  const last = app.db.get<{ receipt: string }>("SELECT receipt FROM cash_book WHERE kind = 'settle' AND ref_id IS NULL AND receipt <> '' ORDER BY id DESC LIMIT 1")?.receipt
  return last && /\d+$/.test(last) ? last.replace(/\d+$/, (n) => String(Number(n) + 1).padStart(n.length, '0')) : ''
}
export const cashBalance = (app: App): string => m2(sum(all(app)))
export function cashState(app: App, month?: string | null): CashState {
  const list = all(app), months = [...new Set(list.map((r) => r.date.slice(0, 7)))].sort().reverse(), shown = month && /^\d{4}-\d{2}$/.test(month) ? month : months[0] ?? localToday().slice(0, 7)
  const undone = new Set(list.map((r) => r.ref_id)), numbers = new Map(app.db.all<{ id: number; number: string }>("SELECT id, number FROM documents WHERE id IN (SELECT doc_id FROM cash_book WHERE doc_id IS NOT NULL)").map((d) => [d.id, d.number])), entries = new Map(app.db.all<{ cash_id: number; entry_id: number }>('SELECT cash_id, entry_id FROM live_payments WHERE cash_id IS NOT NULL AND entry_id IS NOT NULL').map((p) => [p.cash_id, p.entry_id]))
  let balance = sum(list.filter((r) => r.date.slice(0, 7) < shown)); const carried = m2(balance)
  const rows = list.filter((r) => r.date.startsWith(shown)).map((r): CashRow => { balance = balance.plus(r.amount); return { id: r.id, date: r.date, kind: r.kind, amount: r.amount, text: r.text, plain: r.text === TEXT[r.kind as keyof typeof TEXT], receipt: r.receipt, balance: m2(balance), docId: r.doc_id, number: r.doc_id === null ? null : numbers.get(r.doc_id) ?? null, entryId: entries.get(r.id) ?? r.entry_id, storno: r.ref_id !== null, undone: undone.has(r.id), bank: r.bank_tx !== null, late: r.created_at.slice(0, 10) > r.date ? r.created_at.slice(0, 10) : null } })
  const c = app.company()
  return { on: cashOn(app), started: list.length > 0, since: list[0]?.date ?? null, balance: m2(sum(list)), month: shown, months, carried, rows, closing: m2(balance), personal: !corporate(c), vatFree: c.smallBusiness, expenses: app.prefs().modules.includes('expenses'), receipt: nextReceipt(app), counted: list.filter((r) => r.kind === 'count' && r.ref_id === null && !undone.has(r.id)).at(-1)?.date ?? null }
}
export async function cashSheet(app: App, month: string): Promise<{ name: string; bytes: Uint8Array }> { return { name: `Kassenbuch_${month}.pdf`, bytes: await cashPdf(cashState(app, month), app.company(), app.opt.fontsDir) } }
/** Zeilen für den vollständigen Datenexport */
export const cashRows = (app: App, from: string, to: string): (string | number | null)[][] => { let b = dec(0); return all(app).flatMap((r) => { b = b.plus(r.amount); return r.date < from || r.date > to ? [] : [[r.id, r.date, r.receipt, r.text, dec(r.amount).gt(0) ? r.amount : '', dec(r.amount).lt(0) ? m2(dec(r.amount).neg()) : '', m2(b), r.ref_id, r.created_at]] }) }

const BOOK: Record<Exclude<CashKind, 'opening' | 'settle'>, AccountKey> = { bank_out: 'TRANSIT', bank_in: 'TRANSIT', private_out: 'PRIV_OUT', private_in: 'PRIV_IN', expense: 'CASH_OTHER', income: 'CASH_OTHER', count: 'CASH_DIFF' }
/** Kassenbuch als Buchungssätze, genau wie bei der Kasse mit TSE: Die Erlöse stehen schon bei den Rechnungen. */
export function cashBookBookings(app: App, from: string, to: string, account: (k: AccountKey) => string, debtorOf: (no?: string) => string): Booking[] {
  return all(app).filter((r) => r.date >= from && r.date <= to && r.kind !== 'opening' && !dec(r.amount).eq(0)).map((r): Booking => {
    const src = r.kind === 'settle' && r.doc_id !== null ? app.source(r.doc_id) : undefined
    return { amount: r.amount, account: account('CASH'), contra: src ? debtorOf(src.data.partner.customerNo) : account(BOOK[r.kind as keyof typeof BOOK] ?? 'CASH_OTHER'), date: r.date, ref: src?.number ?? (r.receipt || String(r.id)), ref2: String(r.id), text: src ? `${r.ref_id === null ? '' : 'Storno '}Bar ${src.data.partner.name}` : r.text }
  })
}
