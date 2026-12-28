import type { Company, DocData, TaxCase } from '../core/types.ts'
import { computeTotals, dec, m2 } from '../core/calc.ts'
import { DOC_TYPES } from '../core/doctypes.ts'
import { AppError } from '../core/errors.ts'
import { bookingBatch, belegfeld, type Booking } from '../export/datev.ts'
import { describe, DTD, DTD_NAME, indexXml, listCsv } from '../export/gdpdu.ts'
import { ossOf, taxOf } from '../core/tax.ts'
import { cleanVatId } from '../core/ids.ts'
import { VERSION, type App } from './app.ts'
import { cashBookBookings } from './cashbook.ts'
import { ACCOUNTS, accountKey, type AccountKey } from './defaults.ts'
import { elsterFiles } from './elster.ts'
import { archiveLists, readme } from './lists.ts'
import { procedureFile } from './procedure.ts'
import { cashBookings, dsfinvkFiles } from './tillexport.ts'
import { safeName, zip, type Entry } from './zip.ts'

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

/** Ein fertig zusammengestelltes Paket. Gepackt wird es danach, im Speicher oder gleich in eine Datei. */
interface Pack { name: string; count: number; files: Entry[]; /** Für das Protokoll */ log: Record<string, unknown> }
export interface DatevPack extends Pack { /** Buchungen aus der Kasse */ cash: number; skipped: { number: string; reason: string }[] }
export interface DatevResult { zip: Uint8Array; name: string; count: number; cash: number; files: string[]; skipped: DatevPack['skipped'] }
export function datevExport(app: App, from: string, to: string, withDocuments: boolean): DatevResult {
  const { log, files, ...p } = datevPack(app, from, to, withDocuments); app.db.audit('export', 'datev', null, log)
  return { ...p, zip: zip(files), files: files.map((f) => f.name) }
}
export function datevPack(app: App, from: string, to: string, withDocuments: boolean): DatevPack {
  const p = app.prefs().datev
  if (!/^\d{4,7}$/.test(p.consultant) || Number(p.consultant) < 1001 || !/^\d{1,5}$/.test(p.client)) throw new AppError('datev_numbers')
  if (from > to) throw new AppError('period_order')
  // Längere Sachkonten entstehen in DATEV durch angehängte Nullen: aus 8400 wird bei sechs Stellen 840000. Personenkonten haben eine Stelle mehr.
  const len = p.accountLength, account = (k: AccountKey) => (p.accounts[k] || ACCOUNTS[p.chart][k]).padEnd(len, '0'), collective = p.debtor.padEnd(len + 1, '0')
  if (Object.values(p.accounts).some((a) => a.length > len) || !new RegExp(`^[1-6]\\d{${len}}$`).test(collective)) throw new AppError('datev_accounts')
  const debtorOf = (no?: string) => (no && new RegExp(`^[1-6]\\d{${p.accountLength}}$`).test(no) ? no : collective)
  const docs = app.listDocs({ status: 'final', from, to }).filter((d) => DOC_TYPES[d.kind].isInvoice).sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id)
  const months = new Map<string, Booking[]>(), skipped: DatevPack['skipped'] = [], files: Entry[] = []
  let count = 0
  for (const x of docs) {
    // Eine Gutschrift nach § 14 Abs. 2 ist beim Empfänger der Leistung Aufwand, das Aufwandskonto ist hier nicht bekannt.
    if (x.kind === 'self_billing') { skipped.push({ number: x.number!, reason: 'self_billing' }); continue }
    const s = app.source(x.id), debtor = debtorOf(s.data.partner.customerNo), list = months.get(x.date.slice(0, 7)) ?? []
    if (x.kind === 'correction') for (const r of s.data.preceding ?? []) if (r.id !== undefined) list.push(...bookingsFor(app.source(r.id), account, debtorOf(app.source(r.id).data.partner.customerNo), -1, x.date, 'Storno '))
    list.push(...bookingsFor(s, account, debtor))
    months.set(x.date.slice(0, 7), list); count++
    if (withDocuments) for (const a of app.getDoc(x.id).artifacts) files.push({ name: `Belege/${belegfeld(x.number!).replaceAll('/', '-')}/${a.name}`, data: () => app.artifact(a.id).bytes })
  }
  const now = new Date(), till = new Map<string, Booking[]>(), cash = [...cashBookings(app, from, to, account, debtorOf), ...cashBookBookings(app, from, to, account, debtorOf)]
  for (const b of cash) { const m = b.date.slice(0, 7), l = till.get(m); if (l) l.push(b); else till.set(m, [b]) }
  for (const [kind, stacks] of [['Kasse', till], ['', months]] as const) for (const [m, list] of stacks) {
    const [y, mo] = m.split('-').map(Number), last = `${m}-${String(new Date(Date.UTC(y, mo, 0)).getUTCDate()).padStart(2, '0')}`
    let fy = `${y}-${p.fiscalYearStart}`
    if (fy > `${m}-01`) fy = `${y - 1}-${p.fiscalYearStart}`
    files.unshift({ name: `EXTF_Buchungsstapel_${kind && 'Kasse_'}${m}.csv`, data: bookingBatch({ consultant: p.consultant, client: p.client, fiscalYearStart: fy, accountLength: p.accountLength, from: `${m}-01`, to: last, chart: p.chart, label: `${kind || 'Ausgangsrechnungen'} ${mo.toString().padStart(2, '0')}/${y}`, createdAt: now }, list) })
  }
  return { name: `DATEV_${from}_${to}.zip`, count, cash: cash.length, files, skipped, log: { from, to, count, cash: cash.length } }
}

export const csv = (rows: (string | number | null)[][]) => '\ufeff' + rows.map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(';')).join('\r\n') + '\r\n'
/** Vollständiger Datenexport eines Zeitraums für Betriebsprüfung oder Archiv: Belege im Original, alle Listen mit Beschreibung in der index.xml, Protokoll. */
export function archiveExport(app: App, from: string, to: string): { zip: Uint8Array; name: string; count: number } {
  const p = archivePack(app, from, to); app.db.audit('export', 'archive', null, p.log)
  return { zip: zip(p.files), name: p.name, count: p.count }
}
export function archivePack(app: App, from: string, to: string): Pack {
  if (from > to) throw new AppError('period_order')
  const bytes = (table: string, id: number) => () => app.db.get<{ bytes: Uint8Array }>(`SELECT bytes FROM ${table} WHERE id = ?`, id)!.bytes
  const files: Entry[] = [], docs = app.listDocs({ status: 'final', from, to })
  for (const d of docs) for (const a of app.getDoc(d.id).artifacts) files.push({ name: `Ausgang/${a.name}`, data: () => app.artifact(a.id).bytes })
  // Verschickte Anlagen gehören zum Schriftwechsel und werden mit aufbewahrt. Interne Dateien bleiben draußen.
  for (const d of docs) for (const f of app.db.all<{ id: number; name: string }>('SELECT id, name FROM doc_files WHERE doc_id = ? AND sent_at IS NOT NULL', d.id)) files.push({ name: `Anlagen/${safeName(d.number!)}/${f.id}_${f.name}`, data: bytes('doc_files', f.id) })
  for (const m of app.db.all<{ id: number; number: string }>('SELECT id, number FROM dunnings WHERE date BETWEEN ? AND ? ORDER BY id', from, to)) files.push({ name: `Mahnungen/${safeName(m.number)}.pdf`, data: bytes('dunnings', m.id) })
  const inc = app.db.all<{ id: number; name: string }>('SELECT id, name FROM incoming WHERE coalesce(date, substr(received_at, 1, 10)) BETWEEN ? AND ?', from, to)
  for (const i of inc) files.push({ name: `Eingang/${i.id}_${i.name}`, data: bytes('incoming', i.id) })
  const papers = new Map<number, string>(), ent = app.db.all<{ id: number }>('SELECT id FROM entries e WHERE e.date BETWEEN ?1 AND ?2 OR EXISTS (SELECT 1 FROM payments p WHERE p.entry_id = e.id AND p.voided = 0 AND p.date BETWEEN ?1 AND ?2) ORDER BY id', from, to)
  for (const e of ent) for (const f of app.db.all<{ id: number; name: string }>('SELECT id, name FROM entry_files WHERE entry_id = ?', e.id)) { files.push({ name: `Ausgaben/${e.id}_${f.id}_${f.name}`, data: bytes('entry_files', f.id) }); papers.set(e.id, [papers.get(e.id), `${e.id}_${f.id}_${f.name}`].filter(Boolean).join(' | ')) }
  for (const p of app.db.all<{ id: number }>('SELECT id FROM procedures ORDER BY id')) { const f = procedureFile(app, p.id); files.push({ name: `Verfahrensdokumentation/${f.name}`, data: f.bytes }) }
  for (const o of app.db.all<{ id: number }>("SELECT id FROM elster_ops WHERE state = 'sent' AND substr(sent_at, 1, 10) BETWEEN ? AND ? ORDER BY id", from, to)) for (const f of elsterFiles(app, o.id)) files.push({ name: `ELSTER/${f.name}`, data: f.bytes })
  const lists = archiveLists(app, from, to, papers)
  for (const l of lists) files.push({ name: l.file, data: listCsv(l) })
  files.push({ name: 'index.xml', data: indexXml({ company: app.setting<Company>('company'), comment: `Zeitraum ${from} bis ${to}, erstellt mit Neu-Rechnung ${VERSION}`, media: 'Archiv', tables: lists.map(describe) }) }, { name: DTD_NAME, data: DTD }, { name: 'LIESMICH.txt', data: `\ufeff${readme(from, to, VERSION)}` })
  for (const f of dsfinvkFiles(app, from, to).files) files.push({ name: `Kasse/DSFinV-K/${f.name}`, data: f.data })
  files.push({ name: 'pruefung.json', data: JSON.stringify(app.db.verify(), null, 2) })
  const count = docs.length + inc.length + ent.length
  return { files, name: `Neu-Rechnung_Archiv_${from}_${to}.zip`, count, log: { from, to, count } }
}
