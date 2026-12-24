import QRCode from 'qrcode'
import type { DocData, DocLine, Party, TaxCase } from '../core/types.ts'
import { addDays, computeTotals, dec, localToday, m2, plain } from '../core/calc.ts'
import { AppError } from '../core/errors.ts'
import { netOf, shelf } from '../core/goods.ts'
import { LEGAL } from '../core/legal-rules.ts'
import { giroForDocument } from '../einvoice/girocode.ts'
import type { App } from './app.ts'
import { putPayment } from './entries.ts'
import type { SaleDay, SaleLine, SaleLines, SaleResult } from './types.ts'

const uid = () => Math.random().toString(36).slice(2, 10)
export interface SaleInput {
  lines: SaleLine[]; contactId?: number | null; discountPct?: string
  /** Bewusst ohne Barzahlung, siehe DocData.payment. `card`: das Kartengerät hat bestätigt, `giro`: Überweisung sofort, `invoice`: Überweisung mit Zahlungsziel. */
  pay: 'card' | 'giro' | 'invoice'
}
/** Baut aus dem Warenkorb eine Rechnung mit Endpreisen. */
export function saleDoc(app: App, x: SaleInput): DocData {
  const c = app.company(), prefs = app.prefs(), today = localToday(), base = app.newDraft('small'), contact = x.contactId ? app.listContacts().find((k) => k.id === x.contactId) : undefined
  const std: TaxCase = c.smallBusiness ? 'KU' : 'S19'
  const lines = x.lines.flatMap((l): DocLine[] => {
    if (dec(l.qty).eq(0)) return []
    const p = l.productId ? app.product(l.productId) : undefined, taxCase = c.smallBusiness ? 'KU' : p?.taxCase ?? l.taxCase ?? std, gross = m2(dec(l.gross ?? (p ? shelf(p) : '0'))), qty = plain(dec(l.qty)), cut = dec(l.discountPct ?? '0').gt(0) ? l.discountPct : x.discountPct && dec(x.discountPct).gt(0) ? x.discountPct : undefined
    const row: DocLine = { id: uid(), name: (l.name || p?.name || '').trim(), articleNo: p?.articleNo, qty, unit: p?.unit ?? 'C62', unitPrice: netOf(gross, taxCase), gross, taxCase, ...(p ? { productId: p.id } : {}), ...(cut ? { discountPct: cut } : {}) }
    // Pfand steht nach § 7 PAngV für sich und bekommt keinen Rabatt.
    return p?.deposit && dec(p.deposit).gt(0) ? [row, { id: uid(), name: `Pfand ${p.name}`, qty, unit: 'C62', unitPrice: netOf(p.deposit, taxCase), gross: m2(dec(p.deposit)), taxCase }] : [row]
  })
  const { id: _id, eformat, note: _note, cc: _cc, ...partner } = contact ?? { id: 0, name: '', country: 'DE' } as Party & { id: number; eformat?: DocData['eformat']; note?: string; cc?: string }
  const d: DocData = { ...base, partner, contactId: contact?.id, lines, prices: 'gross', sale: true, payment: x.pay === 'card' ? 'card' : 'transfer', paidOn: x.pay === 'card' ? today : undefined, dueDate: x.pay === 'invoice' ? addDays(today, prefs.paymentDays) : today, eformat: 'pdf' }
  const small = dec(computeTotals(d).gross).lte(LEGAL.smallInvoiceLimit) && !lines.some((l) => ['RC13B', 'IC', 'RC_EU'].includes(l.taxCase))
  if (!small) { d.kind = 'invoice'; d.templateId = app.templateFor('invoice'); d.eformat = eformat ?? (partner.isPrivate ? 'pdf' : prefs.defaultEFormat) }
  // Ein Bon bleibt reines PDF. E-Rechnungen brauchen das A4-Blatt.
  if (d.eformat === 'pdf' && prefs.receiptPaper !== 'a4') d.paper = prefs.receiptPaper
  return d
}
export function saleQr(app: App, id: number): { size: number; path: string } | null {
  const s = app.source(id), text = giroForDocument(s.data, app.company(), s.number, computeTotals(s.data).payable)
  if (!text) return null
  const m = QRCode.create(text, { errorCorrectionLevel: 'M' }).modules
  let path = ''
  for (let r = 0; r < m.size; r++) for (let c = 0; c < m.size; c++) if (m.get(r, c)) path += `M${c} ${r}h1v1h-1z`
  return { size: m.size, path }
}
const pdfOf = (app: App, id: number) => app.db.get<{ id: number }>("SELECT id FROM artifacts WHERE doc_id = ? AND role = 'pdf'", id)!.id
const result = (app: App, id: number, paid: boolean): SaleResult => { const s = app.source(id); return { id, number: s.number, gross: computeTotals(s.data).gross, paid, artifactId: pdfOf(app, id), qr: paid ? null : saleQr(app, id), kind: s.data.kind, paper: s.data.paper ?? 'a4', email: s.data.partner.email ?? '' } }
/** Verkauft den Warenkorb: Rechnung festschreiben und bei Karte die Zahlung gleich eintragen. */
export async function sell(app: App, x: SaleInput): Promise<SaleResult> {
  const d = saleDoc(app, x), total = dec(computeTotals(d).gross)
  if (!d.lines.length) throw new AppError('sale_empty')
  if (total.lte(0)) throw new AppError('sale_total')
  if (d.lines.some((l) => !l.name)) throw new AppError('required', 'name')
  if (d.kind !== 'small' && !d.partner.name) throw new AppError('sale_customer')
  const draft = app.saveDraft(d)
  let id: number
  // Ein Verkauf, der sich nicht festschreiben lässt, soll keinen Entwurf zurücklassen.
  try { id = await app.finalize(draft) } catch (e) { app.deleteDraft(draft); throw e }
  if (x.pay === 'card') app.db.tx(() => putPayment(app, { docId: id, date: d.date, amount: m2(total), type: 'payment' }))
  return result(app, id, x.pay === 'card')
}
/** Die Überweisung ist angekommen, etwa als Echtzeitüberweisung am Tresen gezeigt. */
export function salePaid(app: App, id: number): SaleResult {
  const doc = app.listDocs({ status: 'final' }).find((d) => d.id === id)
  if (!doc) throw new AppError('not_found')
  if (dec(doc.open).gt(0)) app.addPayment({ docId: id, date: localToday(), amount: doc.open, type: 'payment' })
  return result(app, id, true)
}
/** Der Kunde bezahlt doch nicht. Die Nummer ist vergeben, also gehört ein Storno dazu. */
export async function saleCancel(app: App, id: number): Promise<number> {
  const doc = app.listDocs({ status: 'final' }).find((d) => d.id === id)
  if (!doc) throw new AppError('not_found')
  if (dec(doc.gross).minus(dec(doc.open)).gt(0)) throw new AppError('sale_paid')
  const draft = app.createFollowUp(id, 'cancellation')
  try { return await app.finalize(draft) } catch (e) { app.deleteDraft(draft); throw e }
}
/** Was von einem Verkauf noch zurückgegeben werden kann. Bereits erstattete Mengen sind abgezogen. */
export function saleLines(app: App, id: number): SaleLines {
  const doc = app.getDoc(id), back = new Map<string, ReturnType<typeof dec>>()
  for (const l of doc.links) if (l.direction === 'to' && l.kind === 'credit_note') for (const x of app.source(l.id).data.lines) if (x.returns) back.set(x.returns, (back.get(x.returns) ?? dec(0)).plus(dec(x.qty)))
  return { id, number: doc.number!, date: doc.date, paid: dec(doc.gross).minus(dec(doc.open)).gt(0), card: doc.data.payment === 'card', lines: doc.data.lines.map((l, i) => ({ id: l.id, name: l.name, unit: l.unit, qty: plain(dec(l.qty).minus(back.get(l.id) ?? 0)), sold: l.qty, gross: doc.totals.lines[i].gross ?? doc.totals.lines[i].net })) }
}
/** Nimmt Ware zurück: Rechnungskorrektur über die gewählten Mengen und Erstattung auf dem Weg der Zahlung. */
export async function saleReturn(app: App, id: number, items: { line: string; qty: string }[], o: { restock: boolean; refund: boolean }): Promise<SaleResult> {
  const src = app.source(id), left = new Map(saleLines(app, id).lines.map((l) => [l.id, dec(l.qty)])), want = new Map(items.map((i) => [i.line, dec(i.qty).gt(left.get(i.line) ?? 0) ? left.get(i.line) ?? dec(0) : dec(i.qty)] as const).filter(([, q]) => q.gt(0)))
  if (!want.size) throw new AppError('sale_empty')
  const draft = app.createFollowUp(id, 'credit_note'), row = app.getDoc(draft).data
  // Der Entwurf übernimmt die Zeilen in derselben Reihenfolge.
  row.lines = row.lines.flatMap((l, i) => { const q = want.get(src.data.lines[i].id); return q ? [{ ...l, qty: plain(q), returns: src.data.lines[i].id }] : [] })
  row.restock = o.restock; row.reason = `Rückgabe zu ${src.number}`; row.shipping = undefined; row.paidOn = undefined
  let done: number
  try { app.saveDraft(row, draft); done = await app.finalize(draft) } catch (e) { app.deleteDraft(draft); throw e }
  const back = app.listDocs({ status: 'final' }).find((d) => d.id === id)!
  if (o.refund && dec(back.refund).gt(0)) app.addPayment({ docId: id, date: localToday(), amount: m2(dec(back.refund).neg()), type: 'payment' })
  return result(app, done, true)
}
/** Verkäufe eines Tages mit Summen je Zahlungsart, zum Abgleich mit dem Kassenschnitt des Kartengeräts */
export function saleDay(app: App, date: string): SaleDay {
  const ids = new Map(app.db.all<{ id: number; pay: string; paper: number | null }>("SELECT id, json_extract(data, '$.payment') pay, json_extract(data, '$.paper') paper FROM documents WHERE status = 'final' AND date = ? AND json_extract(data, '$.sale') = 1", date).map((r) => [r.id, r.pay]))
  const docs = app.listDocs({ status: 'final', from: date, to: date }).filter((d) => ids.has(d.id)), sum = (f: (d: (typeof docs)[number]) => string) => m2(docs.reduce((s, d) => s.plus(dec(f(d))), dec(0)))
  const signed = (d: (typeof docs)[number]) => (d.kind === 'credit_note' ? m2(dec(d.gross).neg()) : d.gross)
  const cards = app.db.all<{ amount: string }>("SELECT p.amount FROM payments p JOIN documents d ON d.id = p.doc_id WHERE p.voided = 0 AND p.type = 'payment' AND p.date = ? AND json_extract(d.data, '$.payment') = 'card'", date)
  return { date, sales: docs.map((d) => ({ id: d.id, number: d.number!, kind: d.kind, partner: d.partner, gross: signed(d), payment: ids.get(d.id) as 'card' | 'transfer', payStatus: d.payStatus })), total: sum(signed), card: m2(cards.reduce((s, p) => s.plus(dec(p.amount)), dec(0))), open: sum((d) => d.open) }
}
/** Was am häufigsten verkauft wird, steht in den Kacheln vorn. So muss niemand Favoriten pflegen. */
export function bestSellers(app: App): number[] {
  return app.db.all<{ p: number }>("SELECT json_extract(l.value, '$.productId') p, count(*) n FROM documents d, json_each(d.data, '$.lines') l WHERE d.status = 'final' AND d.kind IN ('small','invoice') AND d.date >= ? AND json_extract(l.value, '$.productId') IS NOT NULL GROUP BY p ORDER BY n DESC, p LIMIT 60", addDays(localToday(), -90)).map((r) => r.p)
}
