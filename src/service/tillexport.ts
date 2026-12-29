/** Ausgaben zur Kasse früherer Versionen: Tagesabschluss als PDF, DSFinV-K, Buchungen für DATEV und die Angaben für das Finanzamt. */
import type { Company } from '../core/types.ts'
import { dec, m2 } from '../core/calc.ts'
import { AppError } from '../core/errors.ts'
import { fmtDate } from '../core/format.ts'
import { clock, DSFINVK, VAT_KEYS, type BonKind, type GvType } from '../core/till.ts'
import type { Booking } from '../export/datev.ts'
import { dsfinvk, type ExportClosing } from '../export/dsfinvk.ts'
import { eur } from '../pdf/roll.ts'
import { GREY, L, R, sheet, type Col } from '../pdf/sheet.ts'
import type { App } from './app.ts'
import { TILL_ACCOUNTS, type AccountKey } from './defaults.ts'
import { closing, closings, outages, receipts, tillEnd, tseRows, type Closing } from './till.ts'
import type { TillNotice, TillOld } from './types.ts'
import { zip } from './zip.ts'

const KIND_DE: Record<BonKind, string> = { sale: 'Verkauf', cancel: 'Storno', return: 'Rückgabe', settle: 'Zahlung zu einer Rechnung', opening: 'Anfangsbestand', count: 'Kassendifferenz', bank_out: 'Zur Bank', bank_in: 'Einlage von der Bank', private_out: 'Privatentnahme', private_in: 'Privateinlage', expense: 'Barausgabe', income: 'Bareinnahme', undo: 'Gegenbeleg', abort: 'Abbruch' }
const GV_DE: Record<GvType, string> = { Umsatz: 'Umsatz', Pfand: 'Pfand', PfandRueckzahlung: 'Pfandrückzahlung', Forderungsentstehung: 'Verkauf auf Rechnung', Forderungsaufloesung: 'Rechnungen bar bezahlt', Anfangsbestand: 'Anfangsbestand', Privatentnahme: 'Privatentnahme', Privateinlage: 'Privateinlage', Geldtransit: 'Geldtransit (Bank)', Einzahlung: 'Bareinnahmen', Auszahlung: 'Barausgaben', DifferenzSollIst: 'Kassendifferenz' }

/** Tagesabschluss (Z-Bon) mit allen Summen und jedem einzelnen Kassenbeleg */
export async function closingPdf(app: App, nr: number): Promise<{ name: string; bytes: Uint8Array }> {
  const z = closing(app, nr), { data: d } = z, c = d.company, list = receipts(app, z.first, z.last), test = d.tses.some((t) => t.info.test), down = outages(app, z.day, z.created.slice(0, 10))
  const sum: Col[] = [{ t: '', x: L, w: 330 }, { t: 'Betrag', x: R - 120, w: 120, right: true }], vat: Col[] = [{ t: 'Steuersatz', x: L, w: 230 }, { t: 'Netto', x: L + 240, w: 80, right: true }, { t: 'Steuer', x: L + 330, w: 75, right: true }, { t: 'Brutto', x: R - 90, w: 90, right: true }]
  const rows: Col[] = [{ t: 'Nr.', x: L, w: 30 }, { t: 'Zeit', x: L + 32, w: 78 }, { t: 'Vorgang', x: L + 114, w: 96 }, { t: 'Beleg oder Text', x: L + 214, w: 125 }, { t: 'Betrag', x: L + 342, w: 60, right: true }, { t: 'davon bar', x: L + 405, w: 60, right: true }, { t: 'TSE', x: L + 472, w: 27, right: true }]
  const bytes = await sheet({ title: `Tagesabschluss ${nr}`, author: c.name, footer: `${c.name}, Tagesabschluss ${nr}, Kasse ${d.register}`, fontsDir: app.opt.fontsDir }, (s) => {
    s.y += s.text(`Tagesabschluss ${nr}`, L, { f: 'B', size: 17 }) + 3
    s.y += s.text([c.name, `${c.street}, ${c.zip} ${c.city}`, c.taxNumber && `Steuernummer ${c.taxNumber}`, c.vatId && `USt-IdNr. ${c.vatId}`].filter(Boolean).join(', '), L, { color: GREY }) + 2
    s.y += s.text(`Geschäftstag ${fmtDate(z.day)}, abgeschlossen am ${clock(z.created)}${z.auto ? ' (automatisch)' : ''}. Kassenbelege ${z.first} bis ${z.last}, Kasse ${d.register}.`, L, { color: GREY }) + (test ? 4 : 14)
    if (test) s.y += s.text('TESTBETRIEB: Die TSE ist ein Testzugang. Diese Belege sind keine gültigen Kassenbelege.', L, { f: 'B' }) + 14
    const part = (title: string) => { s.need(60); s.y += 4; s.y += s.text(title, L, { f: 'B', size: 11.5 }) + 5; s.rule('#1a1d21'); s.y += 5 }, row = (a: string, v: string, bold = false) => { s.need(20); s.y += s.row(sum, [a, eur(v)], { f: bold ? 'S' : 'R' }) + 4 }
    part('Umsatz nach Steuersatz')
    s.y += s.row(vat, vat.map((k) => k.t), { f: 'S', color: GREY, size: 8 }) + 3
    for (const v of d.sums.vat) { s.need(18); s.y += s.row(vat, [VAT_KEYS[v.key].text, eur(v.net), eur(v.tax), eur(v.gross)]) + 4 }
    s.y += s.row(vat, ['Summe', eur(m2(d.sums.vat.reduce((a, v) => a.plus(v.net), dec(0)))), eur(m2(d.sums.vat.reduce((a, v) => a.plus(v.tax), dec(0)))), eur(d.sums.turnover)], { f: 'S' }) + 8
    part('Geldbewegungen und Forderungen')
    const other = d.sums.cases.filter((x) => !['Umsatz', 'Pfand', 'PfandRueckzahlung'].includes(x.gv))
    if (!other.length) row('Keine', '0.00')
    for (const x of other) row(x.name || GV_DE[x.gv], x.gross)
    s.y += 4; part('Zahlungsarten')
    for (const p of d.sums.pays) row(p.type === 'Bar' ? 'Bar (Bestand in der Kasse)' : p.name, p.amount, p.type === 'Bar')
    if (d.counted !== null) row(`Gezählter Bestand${dec(d.difference).eq(0) ? ', keine Differenz' : `, Differenz ${eur(d.difference)} gebucht`}`, d.counted)
    s.need(30); s.y += s.text(`${d.sums.receipts} Belege, davon ${d.sums.sales} Verkäufe, ${d.sums.returns} Rückgaben, ${d.sums.cancels} Stornos und Gegenbelege. ${d.sums.aborted} abgebrochene Vorgänge. ${d.sums.unsigned ? `${d.sums.unsigned} ohne Signatur der TSE.` : 'Alle Vorgänge sind von der TSE signiert.'}`, L, { color: GREY }) + 6
    for (const o of down) { s.need(16); s.y += s.text(`TSE ausgefallen von ${clock(o.from)} bis ${o.to ? clock(o.to) : 'zuletzt noch andauernd'} (${o.reason})`, L, { color: GREY }) + 3 }
    s.need(80); s.y += 10; s.y += s.text('Einzelne Kassenbelege', L, { f: 'B', size: 11.5 }) + 5; s.head(rows)
    for (const { nr: n, bon: b, tse } of list) { const cash = b.pays.filter((p) => p.type === 'Bar').reduce((a, p) => a.plus(p.amount), dec(0)); s.need(16); s.y += s.row(rows, [String(n), clock(b.end, false).slice(0, 16), KIND_DE[b.kind], b.number ?? b.lines[0]?.text ?? '', eur(b.gross), eur(m2(cash)), tse.error ? 'nein' : 'ja'], { size: 8 }) + 3 }
    s.head(null)
  })
  return { name: `Tagesabschluss_${String(nr).padStart(4, '0')}_${z.day}.pdf`, bytes }
}

// ---- Finanzamt ----
const forExport = (app: App, z: Closing): ExportClosing => ({ nr: z.nr, created: z.created, day: z.day, first: z.first, last: z.last, register: z.data.register, sw: z.data.sw, company: z.data.company, tses: z.data.tses, sums: z.data.sums, receipts: receipts(app, z.first, z.last) })
export function dsfinvkFiles(app: App, from: string, to: string): { files: { name: string; data: string }[]; count: number } {
  const list = closings(app, from, to).reverse()
  return { count: list.length, files: list.length ? dsfinvk(list.map((z) => forExport(app, z)), (bon) => { const r = app.db.get<{ id: number }>('SELECT id FROM till_closings WHERE ? BETWEEN first_id AND last_id', bon); if (!r) return undefined; const z = closing(app, r.id); return { nr: z.nr, created: z.created, register: z.data.register } }) : [] }
}
/** Kassendaten für die Betriebsprüfung: DSFinV-K und die Tagesabschlüsse. Die Daten der TSE selbst liegen beim Anbieter oder im Gerät. */
export async function tillExport(app: App, from: string, to: string): Promise<{ zip: Uint8Array; name: string; count: number }> {
  if (from > to) throw new AppError('period_order')
  const { files, count } = dsfinvkFiles(app, from, to)
  if (!count) throw new AppError('till_no_closing')
  const all: { name: string; data: Uint8Array | string }[] = files.map((f) => ({ name: `DSFinV-K/${f.name}`, data: f.data }))
  for (const z of closings(app, from, to)) { const p = await closingPdf(app, z.nr); all.push({ name: `Tagesabschluesse/${p.name}`, data: p.bytes }) }
  app.db.audit('export', 'till', null, { from, to, count, format: `DSFinV-K ${DSFINVK}` })
  return { zip: zip(all), name: `Kasse_${from}_${to}.zip`, count }
}
/** Angaben für die Mitteilung nach § 146a Abs. 4 AO über Mein ELSTER. Auch das Ende einer Kasse wird gemeldet, es zählt der Tag der Stilllegung oder der letzte Beleg. */
export function tillNotice(app: App): TillNotice[] {
  const c: Company = app.company(), last = tillEnd(app)
  return tseRows(app).map((t) => ({ ...t, end: t.retired?.slice(0, 10) ?? last })).map((t) => ({
    register: t.register, test: t.info.test, since: t.since.slice(0, 10), until: t.end,
    rows: [['tn_tax', c.taxNumber ?? ''], ['tn_place', `${c.name}, ${c.street}, ${c.zip} ${c.city}`], ['tn_kind', 'Computergestütztes Kassensystem'], ['tn_register', t.register], ['tn_start', fmtDate(t.since.slice(0, 10))], ['tn_tse', t.info.serial], ['tn_cert', t.info.certId], ['tn_tsekind', t.info.form === 'usb' ? 'USB-Stick' : t.info.form === 'sd' ? 'microSD-Karte' : 'Cloud-TSE'], ...(t.end ? [['tn_end', fmtDate(t.end)]] : [])].filter(([, v]) => v) as TillNotice['rows'],
  })).reverse()
}
/** Alles, was die Oberfläche zur früheren Kasse zeigt. Wer nie eine hatte, bekommt nichts. */
export function tillOld(app: App): TillOld | null {
  const notices = app.setting('company') ? tillNotice(app) : []
  return notices.length ? { notices, closings: closings(app).map(({ data: _d, created: _c, ...x }) => x) } : null
}

// ---- DATEV ----
const BOOK: Partial<Record<GvType, (typeof TILL_ACCOUNTS)[number]>> = { Geldtransit: 'TRANSIT', Privatentnahme: 'PRIV_OUT', Privateinlage: 'PRIV_IN', Einzahlung: 'CASH_OTHER', Auszahlung: 'CASH_OTHER', DifferenzSollIst: 'CASH_DIFF' }
/** Kassenbuch als Buchungssätze: Kasse an Debitor, Geldtransit, Privat. Die Erlöse stehen schon bei den Rechnungen und werden hier nicht wiederholt. */
export function cashBookings(app: App, from: string, to: string, account: (k: AccountKey) => string, debtorOf: (no?: string) => string): Booking[] {
  const out: Booking[] = [], docOf = (nr: number) => app.db.get<{ doc_id: number }>('SELECT doc_id FROM payments WHERE till_receipt = ? AND doc_id IS NOT NULL', nr)?.doc_id
  for (const { nr, docId, ref, bon: b } of receipts(app, 1)) {
    const day = b.end.slice(0, 10), cash = b.pays.filter((p) => p.type === 'Bar').reduce((s, p) => s.plus(p.amount), dec(0))
    if (day < from || day > to || b.type !== 'Beleg' || cash.eq(0) || b.kind === 'opening') continue
    const line = b.lines[0], key = BOOK[line.gv], add = (contra: string, refNo: string, text: string) => out.push({ amount: m2(cash), account: account('CASH'), contra, date: day, ref: refNo, ref2: String(nr), text })
    if (key) { add(account(key), String(nr), b.storno ? `Storno ${line.text}` : line.text); continue }
    const id = docId ?? docOf(nr) ?? (ref === null ? undefined : docOf(ref)), src = id === undefined ? undefined : app.source(id)
    add(debtorOf(src?.data.partner.customerNo), src?.number ?? String(nr), `${KIND_DE[b.kind]} bar ${src?.data.partner.name ?? ''}`.trim())
  }
  return out
}
