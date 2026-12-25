import type { DocData, TaxCase } from '../core/types.ts'
import { computeTotals, dec, m2 } from '../core/calc.ts'
import { DOC_TYPES } from '../core/doctypes.ts'
import { category, type CategoryId } from '../core/categories.ts'
import { AppError } from '../core/errors.ts'
import { bookingBatch, belegfeld, type Booking } from '../export/datev.ts'
import { ossOf, taxOf } from '../core/tax.ts'
import { cleanVatId } from '../core/ids.ts'
import { KIND_LABEL, type VatKind } from '../core/vat.ts'
import type { App } from './app.ts'
import { accountNames } from './accounts.ts'
import { cashBookBookings, cashRows } from './cashbook.ts'
import { ACCOUNTS, accountKey, type AccountKey } from './defaults.ts'
import { measureRows } from './measures.ts'
import { cashBookings, dsfinvkFiles } from './tillexport.ts'
import { timesCsv } from './times.ts'
import { safeName, zip } from './zip.ts'

const ADVANCE = new Set(['partial', 'prepayment', 'part_invoice'])
const advKey = (t: TaxCase): AccountKey => (t === 'S19' ? 'ADV19' : t === 'S7' ? 'ADV7' : 'ADV0')
interface Src { number: string; date: string; data: DocData }

/** Buchungssätze eines Belegs: Debitor an Erlös, brutto je Steuersatz. */
export function bookingsFor(s: Src, account: (k: AccountKey) => string, debtor: string, sign: 1 | -1 = 1, on = s.date, label = ''): Booking[] {
  const d = s.data, tot = computeTotals(d), credit = d.kind === 'credit_note' ? -1 : 1
  const out: Booking[] = []
  const eu = d.lines.some((l) => ['IC', 'RC_EU', 'TRIANGLE'].includes(l.taxCase)) ? cleanVatId(d.partner.vatId) : undefined
  const push = (amount: string, key: AccountKey, far?: { land: string; rate: string }) => {
    const a = dec(amount).times(sign * credit)
    if (!a.eq(0)) out.push({ amount: m2(a), account: debtor, contra: account(key), date: on, ref: s.number, text: `${label}${DOC_TYPES[d.kind].titleDe.replace(/ \(.*\)/, '')} ${d.partner.name}`, euVatId: eu || undefined, ...(far ? { key: '240', euVatId: far.land === 'GR' ? 'EL' : far.land, euRate: far.rate } : {}), dueDate: sign * credit > 0 && dec(tot.gross).gt(0) ? d.dueDate : undefined })
  }
  for (const g of tot.groups) {
    let rest = dec(g.basis).plus(dec(g.tax))
    const same = d.lines.filter((l) => taxOf(l.taxCase).category === g.category && taxOf(l.taxCase).rate === g.rate)
    if (d.kind === 'final' || d.kind === 'partial_final') {
      // Abzüge lösen die zuvor gebuchten erhaltenen Anzahlungen wieder auf.
      for (const l of same.filter((x) => x.deductionOf)) {
        const net = dec(tot.lines.find((x) => x.id === l.id)!.net), gross = net.plus(net.times(g.rate).div(100)).round(2, 1)
        push(m2(gross), advKey(l.taxCase)); rest = rest.minus(gross)
      }
    }
    push(m2(rest), ADVANCE.has(d.kind) ? advKey(g.taxCase) : accountKey(g.taxCase), ADVANCE.has(d.kind) ? undefined : ossOf(g.taxCase))
  }
  return out
}

export interface DatevResult { zip: Uint8Array; name: string; count: number; /** Buchungen aus der Kasse */ cash: number; files: string[]; skipped: { number: string; reason: string }[] }
export function datevExport(app: App, from: string, to: string, withDocuments: boolean): DatevResult {
  const p = app.prefs().datev
  if (!/^\d{4,7}$/.test(p.consultant) || Number(p.consultant) < 1001 || !/^\d{1,5}$/.test(p.client)) throw new AppError('datev_numbers')
  if (from > to) throw new AppError('period_order')
  // Längere Sachkonten entstehen in DATEV durch angehängte Nullen: aus 8400 wird bei sechs Stellen 840000. Personenkonten haben eine Stelle mehr.
  const len = p.accountLength, account = (k: AccountKey) => (p.accounts[k] || ACCOUNTS[p.chart][k]).padEnd(len, '0'), collective = p.debtor.padEnd(len + 1, '0')
  if (Object.values(p.accounts).some((a) => a.length > len) || !new RegExp(`^[1-6]\\d{${len}}$`).test(collective)) throw new AppError('datev_accounts')
  const debtorOf = (no?: string) => (no && new RegExp(`^[1-6]\\d{${p.accountLength}}$`).test(no) ? no : collective)
  const docs = app.listDocs({ status: 'final', from, to }).filter((d) => DOC_TYPES[d.kind].isInvoice).sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id)
  const months = new Map<string, Booking[]>(), skipped: DatevResult['skipped'] = [], files: { name: string; data: Uint8Array | string }[] = []
  let count = 0
  for (const x of docs) {
    // Eine Gutschrift nach § 14 Abs. 2 ist beim Empfänger der Leistung Aufwand, das Aufwandskonto ist hier nicht bekannt.
    if (x.kind === 'self_billing') { skipped.push({ number: x.number!, reason: 'self_billing' }); continue }
    const s = app.source(x.id), debtor = debtorOf(s.data.partner.customerNo), list = months.get(x.date.slice(0, 7)) ?? []
    if (x.kind === 'correction') for (const r of s.data.preceding ?? []) if (r.id !== undefined) list.push(...bookingsFor(app.source(r.id), account, debtorOf(app.source(r.id).data.partner.customerNo), -1, x.date, 'Storno '))
    list.push(...bookingsFor(s, account, debtor))
    months.set(x.date.slice(0, 7), list); count++
    if (withDocuments) for (const a of app.getDoc(x.id).artifacts) files.push({ name: `Belege/${belegfeld(x.number!).replaceAll('/', '-')}/${a.name}`, data: app.artifact(a.id).bytes })
  }
  const now = new Date(), till = new Map<string, Booking[]>(), cash = [...cashBookings(app, from, to, account, debtorOf), ...cashBookBookings(app, from, to, account, debtorOf)]
  for (const b of cash) { const m = b.date.slice(0, 7), l = till.get(m); if (l) l.push(b); else till.set(m, [b]) }
  for (const [kind, stacks] of [['Kasse', till], ['', months]] as const) for (const [m, list] of stacks) {
    const [y, mo] = m.split('-').map(Number), last = `${m}-${String(new Date(Date.UTC(y, mo, 0)).getUTCDate()).padStart(2, '0')}`
    let fy = `${y}-${p.fiscalYearStart}`
    if (fy > `${m}-01`) fy = `${y - 1}-${p.fiscalYearStart}`
    files.unshift({ name: `EXTF_Buchungsstapel_${kind && 'Kasse_'}${m}.csv`, data: bookingBatch({ consultant: p.consultant, client: p.client, fiscalYearStart: fy, accountLength: p.accountLength, from: `${m}-01`, to: last, chart: p.chart, label: `${kind || 'Ausgangsrechnungen'} ${mo.toString().padStart(2, '0')}/${y}`, createdAt: now }, list) })
  }
  app.db.audit('export', 'datev', null, { from, to, count, cash: cash.length })
  return { zip: zip(files), name: `DATEV_${from}_${to}.zip`, count, cash: cash.length, files: files.map((f) => f.name), skipped }
}

export const csv = (rows: (string | number | null)[][]) => '\ufeff' + rows.map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(';')).join('\r\n') + '\r\n'
/** Vollständiger Datenexport eines Zeitraums für Betriebsprüfung oder Archiv (Belege im Original, Listen als CSV, Protokoll). */
export function archiveExport(app: App, from: string, to: string): { zip: Uint8Array; name: string; count: number } {
  const files: { name: string; data: Uint8Array | string }[] = [], docs = app.listDocs({ status: 'final', from, to })
  for (const d of docs) for (const a of app.getDoc(d.id).artifacts) files.push({ name: `Ausgang/${a.name}`, data: app.artifact(a.id).bytes })
  // Verschickte Anlagen gehören zum Schriftwechsel und werden mit aufbewahrt. Interne Dateien bleiben draußen.
  for (const d of docs) for (const f of app.db.all<{ id: number; name: string; bytes: Uint8Array }>('SELECT id, name, bytes FROM doc_files WHERE doc_id = ? AND sent_at IS NOT NULL', d.id)) files.push({ name: `Anlagen/${safeName(d.number!)}/${f.id}_${f.name}`, data: f.bytes })
  const inc = app.db.all<{ id: number; name: string; supplier: string | null; number: string | null; date: string | null; gross: string | null; status: string; sha256: string; received_at: string; bytes: Uint8Array }>("SELECT id, name, supplier, number, date, gross, status, sha256, received_at, bytes FROM incoming WHERE coalesce(date, substr(received_at, 1, 10)) BETWEEN ? AND ?", from, to)
  for (const i of inc) files.push({ name: `Eingang/${i.id}_${i.name}`, data: i.bytes })
  const names = accountNames(app), book = cashRows(app, from, to)
  const pays = app.db.all<{ number: string; date: string; amount: string; type: string; note: string | null; voided: number; cash: number; account: string | null; tx: string | null }>('SELECT d.number, p.date, p.amount, p.type, p.note, p.voided, p.cash, p.account, t.account tx FROM payments p JOIN documents d ON d.id = p.doc_id LEFT JOIN bank_tx t ON t.id = p.bank_tx WHERE p.date BETWEEN ? AND ? ORDER BY p.date', from, to)
  files.push({ name: 'ausgangsbelege.csv', data: csv([['Nummer', 'Belegart', 'Datum', 'Faellig', 'Partner', 'Netto', 'Brutto', 'Offen', 'Status'], ...docs.map((d) => [d.number, DOC_TYPES[d.kind].titleDe, d.date, d.dueDate, d.partner, d.net, d.gross, d.open, d.payStatus])]) })
  files.push({ name: 'eingangsbelege.csv', data: csv([['Lieferant', 'Nummer', 'Datum', 'Brutto', 'Status', 'Empfangen', 'SHA-256', 'Datei'], ...inc.map((i) => [i.supplier, i.number, i.date, i.gross, i.status, i.received_at, i.sha256, `${i.id}_${i.name}`])]) })
  files.push({ name: 'zahlungen.csv', data: csv([['Rechnung', 'Datum', 'Betrag', 'Art', 'Notiz', 'Storniert', 'Konto'], ...pays.map((p) => [p.number, p.date, p.amount, p.type, p.note, p.voided, p.cash ? 'Kasse' : names(p)?.label ?? ''])]) })
  if (book.length) files.push({ name: 'kassenbuch.csv', data: csv([['Nr', 'Datum', 'Beleg', 'Vorgang', 'Einnahme', 'Ausgabe', 'Bestand', 'Storno zu', 'Erfasst'], ...book]) })
  // Ausgaben mit Belegen und Kontoumsätzen. Eine Ausgabe zählt mit, wenn der Beleg oder seine Zahlung in den Zeitraum fällt.
  const ent = app.db.all<{ id: number; supplier: string; number: string; date: string; category: CategoryId; gross: string; taxes: string; vat: VatKind | ''; paid: string | null; note: string; voided: number; incoming_id: number | null }>("SELECT e.id, e.supplier, e.number, e.date, e.category, e.gross, e.taxes, e.vat, e.note, e.voided, e.incoming_id, (SELECT group_concat(p.date, ' ') FROM payments p WHERE p.entry_id = e.id AND p.voided = 0) paid FROM entries e WHERE e.date BETWEEN ?1 AND ?2 OR EXISTS (SELECT 1 FROM payments p WHERE p.entry_id = e.id AND p.voided = 0 AND p.date BETWEEN ?1 AND ?2) ORDER BY e.date, e.id", from, to)
  const papers = new Map<number, string>()
  for (const e of ent) for (const f of app.db.all<{ id: number; name: string; bytes: Uint8Array }>('SELECT id, name, bytes FROM entry_files WHERE entry_id = ?', e.id)) { files.push({ name: `Ausgaben/${e.id}_${f.id}_${f.name}`, data: f.bytes }); papers.set(e.id, [papers.get(e.id), `${e.id}_${f.id}_${f.name}`].filter(Boolean).join(' | ')) }
  if (ent.length) files.push({ name: 'ausgaben.csv', data: csv([['ID', 'Lieferant', 'Nummer', 'Datum', 'Kategorie', 'Brutto', 'Steuer', 'Bezahlt am', 'Notiz', 'Entfernt', 'Datei'], ...ent.map((e) => [e.id, e.supplier, e.number, e.date, category(e.category).label.de, e.gross, e.vat ? KIND_LABEL[e.vat].de : (JSON.parse(e.taxes) as { rate: string; tax: string }[]).map((t) => `${t.rate === 'import' ? 'Einfuhr' : `${t.rate} %`}: ${t.tax}`).join(', '), e.paid, e.note, e.voided, papers.get(e.id) ?? (e.incoming_id === null ? '' : `Eingang/${e.incoming_id}`)])]) })
  const bank = app.db.all<Record<string, string | number | null>>("SELECT t.id, t.account, t.date, t.amount, t.name, t.iban, t.purpose, t.ref, i.name AS file, i.sha256, (SELECT group_concat(coalesce(d.number, 'Ausgabe ' || p.entry_id), ' ') FROM payments p LEFT JOIN documents d ON d.id = p.doc_id WHERE p.bank_tx = t.id AND p.voided = 0) AS used FROM bank_tx t JOIN bank_imports i ON i.id = t.import_id WHERE t.date BETWEEN ? AND ? ORDER BY t.date, t.id", from, to)
  if (bank.length) files.push({ name: 'kontoumsaetze.csv', data: csv([['ID', 'Konto', 'Datum', 'Betrag', 'Name', 'IBAN', 'Verwendungszweck', 'Referenz', 'Importdatei', 'SHA-256', 'Zugeordnet'], ...bank.map((r) => Object.values(r))]) })
  const moves = app.db.all<Record<string, string | number | null>>(`SELECT m.id, m.date, p.name, json_extract(p.data, '$.gtin') gtin, m.kind, m.qty, m.counted, m.cost, d.number, i.number incoming, m.undo_of, m.note, m.created_at FROM stock_moves m JOIN products p ON p.id = m.product_id LEFT JOIN documents d ON d.id = m.doc_id LEFT JOIN incoming i ON i.id = m.incoming_id WHERE m.date BETWEEN ? AND ? ORDER BY m.id`, from, to)
  if (moves.length) files.push({ name: 'lagerbuchungen.csv', data: csv([['ID', 'Datum', 'Artikel', 'GTIN', 'Art', 'Menge', 'Gezaehlt', 'Einkaufspreis', 'Beleg', 'Lieferantenrechnung', 'Hebt auf', 'Notiz', 'Erfasst'], ...moves.map((r) => Object.values(r))]) })
  const times = timesCsv(app, from, to), sized = measureRows(app, from, to)
  if (times) files.push({ name: 'arbeitszeiten.csv', data: times })
  if (sized.length) files.push({ name: 'aufmasse.csv', data: csv([['ID', 'Datum', 'Kunde', 'Baustelle', 'Auftrag', 'Position', 'Raum oder Bauteil', 'Flaeche', 'Formel', 'Ergebnis', 'Einheit'], ...sized]) })
  for (const f of dsfinvkFiles(app, from, to).files) files.push({ name: `Kasse/DSFinV-K/${f.name}`, data: f.data })
  files.push({ name: 'protokoll.csv', data: csv([['Nr', 'Zeit', 'Aktion', 'Objekt', 'ID', 'Details', 'Vorherige Pruefsumme', 'Pruefsumme'], ...app.db.all<Record<string, string | number | null>>('SELECT id, at, action, entity, entity_id, detail, prev, hash FROM audit ORDER BY id').map((r) => Object.values(r))]) })
  files.push({ name: 'pruefung.json', data: JSON.stringify(app.db.verify(), null, 2) })
  app.db.audit('export', 'archive', null, { from, to, count: docs.length + inc.length + ent.length })
  return { zip: zip(files), name: `Neu-Rechnung_Archiv_${from}_${to}.zip`, count: docs.length + inc.length + ent.length }
}
