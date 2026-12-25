import type { ParsedInvoice } from '../core/types.ts'
import { CASH, PRIVATE } from '../core/accounts.ts'
import { addDays, dec, localToday, m2 } from '../core/calc.ts'
import { bareName, category, fold, guessCategory, isCategory, type CategoryId } from '../core/categories.ts'
import { AppError } from '../core/errors.ts'
import { EU_RATES } from '../core/eu-rates.ts'
import { cleanIban, cleanVatId } from '../core/ids.ts'
import { isVatKind, type VatKind } from '../core/vat.ts'
import { sha256 } from '../db/db.ts'
import { accountNames, knownAccount } from './accounts.ts'
import type { App } from './app.ts'
import { cashForEntry, cashReverse } from './cashbook.ts'
import { MAX_FILE } from './extras.ts'
import type { EntryDetail, EntryGap, EntryInput, EntryRow, EntryTax, Supplier } from './types.ts'
import { safeName } from './zip.ts'

const MIME: Record<string, string> = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' }
const ISO = /^\d{4}-\d{2}-\d{2}$/
interface Raw { id: number; incoming_id: number | null; bank_tx: number | null; supplier: string; number: string; date: string; due_date: string | null; category: CategoryId; gross: string; taxes: string; years: number | null; tax_year: number | null; note: string; iban: string; vat: VatKind | '' }
export interface Pay { id: number; doc_id: number | null; entry_id: number | null; date: string; amount: string; type: string; bank_tx: number | null; bank_amount: string | null; bank_made: number; till_receipt: number | null; cash: number; /** Konto einer von Hand eingetragenen Zahlung */ account: string | null; /** Zeile im Kassenbuch */ cash_id: number | null }

/** Wirkung auf dem Konto: Ausgaben gehen ab, Einnahmen kommen dazu. */
export const entrySign = (c: CategoryId): 1 | -1 => (category(c).dir === 'out' ? -1 : 1)
export const livePays = (app: App, where: string, ...p: unknown[]): Pay[] => app.db.all<Pay>(`SELECT id, doc_id, entry_id, date, amount, type, bank_tx, bank_amount, bank_made, till_receipt, cash, account, cash_id FROM payments WHERE voided = 0 AND ${where} ORDER BY date, id`, ...p)
/** Schreibt eine Zahlung. Nur in einer Transaktion aufrufen. */
export function putPayment(app: App, p: { docId?: number; entryId?: number; date: string; amount: string; type: string; note?: string; bankTx?: number; bankAmount?: string; /** Kassenbeleg, zu dem die Zahlung gehört */ till?: number; cash?: boolean; /** Konto, auf das oder von dem gezahlt wurde */ account?: string; /** Zeile im Kassenbuch */ cashId?: number }): number {
  const id = app.db.run('INSERT INTO payments (doc_id, entry_id, date, amount, type, note, bank_tx, bank_amount, bank_made, till_receipt, cash, account, cash_id, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)', p.docId ?? null, p.entryId ?? null, p.date, p.amount, p.type, p.note ?? null, p.bankTx ?? null, p.bankAmount ?? null, p.bankTx === undefined ? 0 : 1, p.till ?? null, p.cash ? 1 : 0, p.account ?? null, p.cashId ?? null, new Date().toISOString())
  app.db.audit('payment', p.docId === undefined ? 'entry' : 'document', p.docId ?? p.entryId ?? null, { id, amount: p.amount, type: p.type, date: p.date, ...(p.bankTx === undefined ? {} : { bank: p.bankTx }), ...(p.till === undefined ? {} : { till: p.till }), ...(p.account === undefined ? {} : { account: p.account }), ...(p.cashId === undefined ? {} : { cash: p.cashId }) })
  return id
}
/** Hebt eine Zahlung auf. Stand sie im Kassenbuch, entsteht dort die Gegenbuchung. Nur in einer Transaktion aufrufen. */
export function dropPayment(app: App, id: number): void {
  const cash = app.db.get<{ cash_id: number | null }>('SELECT cash_id FROM payments WHERE id = ? AND voided = 0', id)?.cash_id
  app.db.run('UPDATE payments SET voided = 1, bank_tx = NULL, bank_amount = NULL WHERE id = ? AND voided = 0', id); app.db.audit('payment_void', 'payment', id)
  if (cash) cashReverse(app, cash)
}
/** Womit eine Zahlung lief, für Listen und Auswahlfelder */
const wayOf = (app: App) => { const name = accountNames(app), tx = new Map<number, string>(); return (p: Pay): { id: string; label: string } | null => { if (p.cash) return { id: CASH, label: '' }; if (p.account === PRIVATE) return { id: PRIVATE, label: '' }; if (p.bank_tx !== null && !tx.size) for (const t of app.db.all<{ id: number; account: string }>('SELECT id, account FROM bank_tx')) tx.set(t.id, t.account); return name({ account: p.account, tx: p.bank_tx === null ? null : tx.get(p.bank_tx) }) } }

function row(app: App, id: number): Raw { const r = app.db.get<Raw & Record<string, never>>('SELECT * FROM entries WHERE id = ? AND voided = 0', id); if (!r) throw new AppError('not_found'); return r }
export function listEntries(app: App, f: { q?: string | null; year?: number | null } = {}): EntryRow[] {
  const pays = new Map<number, Pay[]>(), way = wayOf(app), today = localToday(), q = fold(f.q?.trim() ?? '')
  for (const p of livePays(app, 'entry_id IS NOT NULL')) { const l = pays.get(p.entry_id!); if (l) l.push(p); else pays.set(p.entry_id!, [p]) }
  const files = new Set(app.db.all<{ entry_id: number }>('SELECT DISTINCT entry_id FROM entry_files WHERE voided = 0').map((r) => r.entry_id))
  return app.db.all<Raw>('SELECT * FROM entries WHERE voided = 0 ORDER BY date DESC, id DESC').filter((r) => (!f.year || r.date.startsWith(String(f.year)) || (pays.get(r.id) ?? []).some((p) => p.date.startsWith(String(f.year)))) && (!q || fold(`${r.supplier} ${r.number} ${r.note} ${r.gross.replace('.', ',')} ${category(r.category).label.de}`).includes(q))).map((r) => {
    const mine = pays.get(r.id) ?? [], open = dec(r.gross).minus(mine.reduce((s, p) => s.plus(p.amount), dec(0))), done = dec(r.gross).gte(0) ? open.lte(0) : open.gte(0), taxes = JSON.parse(r.taxes) as EntryTax[]
    return {
      id: r.id, supplier: r.supplier, number: r.number, date: r.date, dueDate: r.due_date, category: r.category, gross: r.gross, tax: m2(taxes.reduce((s, t) => s.plus(t.tax), dec(0))), taxes, open: done ? '0.00' : m2(open), status: done ? 'paid' : r.due_date && r.due_date < today ? 'overdue' : mine.length ? 'partial' : 'open',
      hasFile: files.has(r.id) || r.incoming_id !== null, incomingId: r.incoming_id, bank: mine.some((p) => p.bank_tx !== null), till: mine.find((p) => p.till_receipt !== null)?.till_receipt ?? null, paidDate: mine.filter((p) => p.type === 'payment').at(-1)?.date ?? null, years: r.years, taxYear: r.tax_year, note: r.note, iban: r.iban, vat: r.vat, way: mine.length ? way(mine.at(-1)!) : null, cashNo: mine.find((p) => p.cash_id !== null)?.cash_id ?? null,
    } satisfies EntryRow
  })
}
export function getEntry(app: App, id: number): EntryDetail {
  row(app, id); const way = wayOf(app)
  return {
    ...listEntries(app).find((e) => e.id === id)!,
    files: app.db.all('SELECT id, name, mime, length(bytes) size FROM entry_files WHERE entry_id = ? AND voided = 0 ORDER BY id', id),
    payments: livePays(app, 'entry_id = ?', id).map((p) => ({ id: p.id, date: p.date, amount: p.amount, type: p.type, bank: p.bank_tx !== null, way: way(p), cashNo: p.cash_id })),
  }
}
export function entryFile(app: App, id: number): { name: string; mime: string; bytes: Uint8Array } {
  const f = app.db.get<{ name: string; mime: string; bytes: Uint8Array }>('SELECT name, mime, bytes FROM entry_files WHERE id = ?', id)
  if (!f) throw new AppError('not_found')
  return f
}
function check(x: EntryInput): Omit<Raw, 'id' | 'incoming_id' | 'bank_tx' | 'taxes'> & { taxes: EntryTax[] } {
  if (!isCategory(x.category)) throw new AppError('required', 'category')
  const c = category(x.category), gross = dec(x.gross).round(2, 1)
  if (!x.supplier?.trim()) throw new AppError('required', 'supplier')
  if (!ISO.test(x.date ?? '')) throw new AppError('required', 'date')
  if (gross.eq(0)) throw new AppError('amount_zero')
  const taxes = c.tax === undefined ? [] : (x.taxes ?? []).map((t) => ({ rate: t.rate === 'import' ? t.rate : String(Number(t.rate)), tax: m2(dec(t.tax)) })).filter((t) => !dec(t.tax).eq(0)), sum = taxes.filter((t) => t.rate !== 'import').reduce((s, t) => s.plus(t.tax), dec(0))
  // Mehr Steuer als der Höchstsatz hergibt, ist immer ein Tippfehler. Eine Rechnung über Einfuhrumsatzsteuer kann ganz aus Steuer bestehen.
  if (taxes.some((t) => dec(t.tax).gt(0) !== gross.gt(0) || (t.rate === 'import' && (c.dir === 'in' || dec(t.tax).abs().gt(gross.abs())))) || sum.abs().gt(gross.abs().times('0.21'))) throw new AppError('entry_tax')
  const years = x.category === 'asset' ? Number(x.years) : null
  if (years !== null && (!Number.isInteger(years) || years < 1 || years > 50)) throw new AppError('entry_years')
  return { supplier: x.supplier.trim().slice(0, 200), number: (x.number ?? '').trim().slice(0, 60), date: x.date, due_date: x.dueDate && ISO.test(x.dueDate) ? x.dueDate : null, category: x.category, gross: m2(gross), taxes, years, tax_year: x.taxYear ?? null, note: (x.note ?? '').trim().slice(0, 2000), iban: cleanIban(x.iban ?? ''), vat: c.dir === 'out' && c.tax !== undefined && !taxes.length && isVatKind(x.vat) ? x.vat : '' }
}
function addFile(app: App, id: number, f: { name: string; bytes: Uint8Array }): void {
  const name = safeName(f.name), mime = MIME[name.split('.').pop()!.toLowerCase()], sum = sha256(f.bytes)
  if (!mime) throw new AppError('entry_file', name)
  if (!f.bytes.length || f.bytes.length > MAX_FILE) throw new AppError(f.bytes.length ? 'file_too_big' : 'file_empty', name)
  if (app.db.get('SELECT 1 FROM entry_files WHERE entry_id = ? AND sha256 = ? AND voided = 0', id, sum)) return
  app.db.run('INSERT INTO entry_files (entry_id, name, mime, sha256, bytes, created_at) VALUES (?,?,?,?,?,?)', id, name, mime, sum, f.bytes, new Date().toISOString())
  app.db.audit('file', 'entry', id, { name, sha256: sum })
}
/** Beleg mit gleichem Inhalt, der schon erfasst ist. */
export const knownFile = (app: App, bytes: Uint8Array): number | null => app.db.get<{ entry_id: number }>('SELECT f.entry_id FROM entry_files f JOIN entries e ON e.id = f.entry_id WHERE f.sha256 = ? AND f.voided = 0 AND e.voided = 0', sha256(bytes))?.entry_id ?? null

/** Legt eine Ausgabe oder Einnahme an oder ändert sie. Nur in einer Transaktion aufrufen. */
export function writeEntry(app: App, x: EntryInput, bankTx?: number): number {
  const v = check({ ...x, vat: x.vat ?? (x.id ? row(app, x.id).vat : '') }), now = new Date().toISOString(), store = { ...v, taxes: JSON.stringify(v.taxes) }
  let id = x.id ?? undefined
  // Aus dem Kassenbuch bezahlt heißt: Dort steht dieselbe Zeile. Sonst zählt das gewählte Konto oder die private Auslage.
  const pay = (date: string, amount: string, was?: Pay) => {
    const on = x.paidWith ?? (was ? (was.cash ? CASH : was.account) : undefined), ref = { entryId: id!, date, amount, type: 'payment' }
    if (on === CASH) putPayment(app, { ...ref, cash: true, cashId: cashForEntry(app, { entryId: id!, date, amount: m2(dec(amount).times(entrySign(v.category))), text: v.supplier, receipt: v.number }) })
    else putPayment(app, { ...ref, account: on === PRIVATE ? PRIVATE : knownAccount(app, on) })
  }
  if (id === undefined) {
    // Umsatzsteuer, die bis zum 10. Januar gezahlt oder erstattet wird, gehört noch zum alten Jahr (§ 11 EStG).
    const day = x.paidDate || v.date
    if (store.tax_year === null && (v.category === 'vat_paid' || v.category === 'vat_refund') && day.slice(5) <= '01-10') store.tax_year = Number(day.slice(0, 4)) - 1
    id = app.db.run('INSERT INTO entries (incoming_id, bank_tx, supplier, number, date, due_date, category, gross, taxes, years, tax_year, note, iban, vat, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)', x.incomingId ?? null, bankTx ?? null, store.supplier, store.number, store.date, store.due_date, store.category, store.gross, store.taxes, store.years, store.tax_year, store.note, store.iban, store.vat, now, now)
    app.db.audit('create', 'entry', id, { ...v, ...(x.incomingId ? { incoming: x.incomingId } : {}) })
  } else {
    const old = row(app, id), keys = Object.keys(store) as (keyof typeof store)[], changed = keys.filter((k) => store[k] !== old[k])
    const pays = livePays(app, 'entry_id = ?', id), linked = pays.filter((p) => p.bank_tx !== null)
    if ((linked.length || pays.some((p) => p.cash_id !== null)) && (entrySign(old.category) !== entrySign(v.category) || dec(old.gross).gt(0) !== dec(v.gross).gt(0))) throw new AppError('entry_linked')
    // Was bar aus der Kasse bezahlt wurde, steht dort mit Betrag, Steuer und Tag fest.
    if (pays.some((p) => p.till_receipt !== null) && (old.gross !== v.gross || old.taxes !== store.taxes || entrySign(old.category) !== entrySign(v.category) || (typeof x.paidDate === 'string' && x.paidDate !== pays[0].date))) throw new AppError('till_only')
    if (changed.length) {
      app.db.run('UPDATE entries SET supplier=?, number=?, date=?, due_date=?, category=?, gross=?, taxes=?, years=?, tax_year=?, note=?, iban=?, vat=?, updated_at=? WHERE id=?', store.supplier, store.number, store.date, store.due_date, store.category, store.gross, store.taxes, store.years, store.tax_year, store.note, store.iban, store.vat, now, id)
      app.db.audit('update', 'entry', id, Object.fromEntries(changed.map((k) => [k, { from: old[k], to: store[k] }])))
    }
    if (x.incomingId && old.incoming_id === null) { app.db.run('UPDATE entries SET incoming_id = ? WHERE id = ?', x.incomingId, id); app.db.audit('link', 'entry', id, { incoming: x.incomingId }) }
    // Eine von Hand eingetragene Vollzahlung folgt dem geänderten Betrag.
    if (pays.length === 1 && !linked.length && pays[0].amount === old.gross && old.gross !== v.gross) { dropPayment(app, pays[0].id); pay(pays[0].date, v.gross, pays[0]) }
  }
  for (const f of x.files ?? []) addFile(app, id, f)
  if (typeof x.paidDate === 'string') {
    const pays = livePays(app, 'entry_id = ?', id), hand = pays.filter((p) => p.bank_tx === null)
    if (!x.paidDate) for (const p of hand) dropPayment(app, p.id)
    else {
      if (!ISO.test(x.paidDate)) throw new AppError('required', 'date')
      const old = hand[0], moved = old && (old.date !== x.paidDate || (!!x.paidWith && x.paidWith !== (old.cash ? CASH : old.account)))
      if (hand.length === 1 && pays.length === 1 && moved) { dropPayment(app, old.id); pay(x.paidDate, old.amount, old) }
      else if (!pays.length) pay(x.paidDate, v.gross)
    }
  }
  return id
}
export const saveEntry = (app: App, x: EntryInput): number => app.db.tx(() => writeEntry(app, x))
/** Entfernt einen Eintrag aus allen Auswertungen. Er selbst, sein Beleg und das Protokoll bleiben erhalten. */
export function removeEntry(app: App, id: number): void {
  const r = row(app, id), pays = livePays(app, 'entry_id = ?', id)
  if (pays.some((p) => p.till_receipt !== null)) throw new AppError('till_only')
  for (const p of pays) dropPayment(app, p.id)
  app.db.run('UPDATE entries SET voided = 1 WHERE id = ?', id); app.db.audit('void', 'entry', id, { supplier: r.supplier, gross: r.gross })
}
export const voidEntry = (app: App, id: number): void => app.db.tx(() => removeEntry(app, id))
export const dropFile = (app: App, id: number): void => app.db.tx(() => { app.db.run('UPDATE entry_files SET voided = 1 WHERE id = ?', id); app.db.audit('file_void', 'entry_file', id) })

// ---- Vorschläge ----
/** Lieferanten mit ihrer letzten Einordnung. Beim nächsten Beleg ist damit alles ausgefüllt. */
export function suppliers(app: App): Supplier[] {
  const seen = new Map<string, Supplier>()
  for (const r of app.db.all<Raw>('SELECT * FROM entries WHERE voided = 0 ORDER BY id DESC')) {
    const k = bareName(r.supplier) || r.supplier, s = seen.get(k), taxes = JSON.parse(r.taxes) as EntryTax[], plain = taxes.length === 1 && (taxes[0].rate === '19' || taxes[0].rate === '7')
    if (!s) seen.set(k, { name: r.supplier, category: r.category, taxRate: plain ? (taxes[0].rate as '19' | '7') : taxes.length ? 'mix' : '0', vat: r.vat, years: r.years, iban: r.iban, count: 1 })
    else { s.count++; s.iban ||= r.iban }
  }
  return [...seen.values()]
}
export function learned(list: Supplier[], name: string, iban = '', inflow = false): Supplier | undefined {
  const n = bareName(name), fits = (s: Supplier) => (category(s.category).dir === 'in') === inflow || category(s.category).group === 'neutral'
  return (iban ? list.find((s) => s.iban === iban && fits(s)) : undefined) ?? (n ? list.find((s) => bareName(s.name) === n && fits(s)) : undefined)
}

// ---- Eingegangene E-Rechnungen ----
/** Weist der Verkäufer keine Steuer aus, weil wir sie schulden? Das sagen Steuerkategorie und Land. */
function owedVat(p: ParsedInvoice, seller: ParsedInvoice['seller']): VatKind | '' {
  const has = (c: string) => p.groups.some((g) => g.category === c), eu = !!seller.country && seller.country !== 'DE' && Object.hasOwn(EU_RATES, seller.country)
  if (has('K')) return p.lines.length > 0 && p.lines.every((l) => l.unit === 'HUR') ? 'eu_service' : 'eu_goods'
  return has('AE') ? (eu ? 'eu_service' : 'rc') : eu && has('O') ? 'eu_service' : ''
}
const isOwn = (app: App, p: ParsedInvoice['seller']): boolean => { const c = app.company(); return (!!c.vatId && !!p.vatId && cleanVatId(c.vatId) === cleanVatId(p.vatId)) || (!p.vatId && bareName(p.name) === bareName(c.name)) }
/** Füllt eine Ausgabe aus einer E-Rechnung. Stellt ein Kunde uns eine Gutschrift nach § 14 Abs. 2 aus, ist es eine Einnahme. */
export function fromInvoice(app: App, p: ParsedInvoice, incomingId: number): EntryInput {
  const own = isOwn(app, p.seller), other = own ? p.buyer : p.seller, credit = p.typeCode === '381' || p.typeCode === '261', prepaid = dec(p.prepaid), done = !prepaid.eq(0) && dec(p.payable).eq(0)
  // Bereits verrechnete Abschläge sind eigene Ausgaben gewesen, hier zählt nur der Rest.
  const gross = done || prepaid.eq(0) ? dec(p.gross) : dec(p.payable), share = dec(p.gross).eq(0) ? dec(1) : gross.div(p.gross), sign = credit && gross.gt(0) ? -1 : 1
  const small = app.company().smallBusiness, past = learned(suppliers(app), other.name, p.iban ? cleanIban(p.iban) : '', own), g = own ? null : guessCategory([other.name, ...p.lines.map((l) => l.name)].join(' '))
  const rates = new Map<string, ReturnType<typeof dec>>()
  // Ausländische Umsatzsteuer ist hier keine Vorsteuer.
  if ((other.country || 'DE') === 'DE') for (const x of p.groups) if (x.rate && !dec(x.tax).eq(0)) rates.set(String(Number(x.rate)), (rates.get(String(Number(x.rate))) ?? dec(0)).plus(x.tax))
  const cat: CategoryId = past?.category ?? (own ? 'income' : g?.category ?? 'other'), taxed = category(cat).tax !== undefined && (own || !small), vat = own || rates.size ? '' : owedVat(p, other) || past?.vat || ''
  return {
    incomingId, vat, supplier: other.name || p.number || '?', number: p.number, date: ISO.test(p.date) ? p.date : localToday(), dueDate: p.dueDate ?? null, category: cat, years: cat === 'asset' ? past?.years ?? 3 : null, gross: m2(gross.times(sign)), iban: own ? '' : p.iban ?? '',
    taxes: taxed ? [...rates].map(([rate, tax]) => ({ rate, tax: m2(tax.times(share).times(sign)) })) : [], ...(done ? { paidDate: p.date } : {}),
  }
}
export function draftFromIncoming(app: App, id: number): EntryInput | null {
  const r = app.db.get<{ parsed: string | null; currency: string | null }>('SELECT parsed, currency FROM incoming WHERE id = ?', id)
  if (!r) throw new AppError('not_found')
  if (!r.parsed) return null
  const x = fromInvoice(app, JSON.parse(r.parsed) as ParsedInvoice, id)
  return r.currency === 'EUR' ? x : { ...x, gross: '', taxes: [] }
}
export const entryOf = (app: App, incomingId: number): number | null => app.db.get<{ id: number }>('SELECT id FROM entries WHERE incoming_id = ? AND voided = 0', incomingId)?.id ?? null
const near = (a: string, b: string) => { const x = bareName(a), y = bareName(b); return !!x && !!y && (x === y || (x.length > 3 && `${y} `.startsWith(`${x} `)) || (y.length > 3 && `${x} `.startsWith(`${y} `))) }
/** Einträge ohne Beleg, meist aus dem Kontoauszug entstanden, der wahrscheinlichste zuerst. So wird aus Zahlung und später nachgereichtem Beleg nur eine Ausgabe. */
export function gaps(app: App, x: { supplier?: string | null; gross?: string | null; date?: string | null; iban?: string | null }): EntryGap[] {
  const iban = cleanIban(x.iban ?? ''), days = (d: string) => (x.date ? Math.abs(Date.parse(d) - Date.parse(x.date)) / 864e5 : 0)
  const list = listEntries(app).filter((e) => !e.hasFile && !category(e.category).free).map((e) => {
    const sum = !!x.gross && dec(e.gross).eq(x.gross), who = (!!iban && e.iban === iban) || near(e.supplier, x.supplier ?? '')
    return { e, rank: (sum ? 0 : 4) + (who ? 0 : 2), days: days(e.date), sure: sum && who && days(e.date) <= 60 }
  }).sort((a, b) => a.rank - b.rank || a.days - b.days || b.e.id - a.e.id)
  return list.map((y, i) => ({ ...y.e, sure: y.sure && i === 0 }))
}
/** Eine geprüfte E-Rechnung in Euro wird ohne weitere Eingabe zur Ausgabe. Nur in einer Transaktion aufrufen. */
export function bookIncoming(app: App, id: number): number | null {
  const known = entryOf(app, id); if (known) return known
  const x = draftFromIncoming(app, id)
  if (!x || dec(x.gross).eq(0)) return null
  const paid = gaps(app, x).find((e) => e.sure)
  return writeEntry(app, paid ? { ...x, id: paid.id, category: paid.category, years: paid.years, taxYear: paid.taxYear, note: paid.note, paidDate: undefined } : x)
}
export const waiting = (app: App): number[] => app.db.all<{ id: number }>("SELECT i.id FROM incoming i WHERE i.status = 'checked' AND i.parsed IS NOT NULL AND i.currency = 'EUR' AND i.duplicate_of IS NULL AND NOT EXISTS (SELECT 1 FROM entries e WHERE e.incoming_id = i.id)").map((r) => r.id)
export const bookWaiting = (app: App): number => app.db.tx(() => waiting(app).filter((id) => bookIncoming(app, id) !== null).length)

export const lately = (date: string, other: string, days: number): boolean => other >= addDays(date, -days) && other <= addDays(date, days)
