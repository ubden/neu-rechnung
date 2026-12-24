/** Ausgaben der Kasse: Tagesabschluss als PDF, Belege ohne Rechnung, DSFinV-K, Buchungen für DATEV und die Angaben für das Finanzamt. */
import type { Company } from '../core/types.ts'
import { dec, localToday, m2 } from '../core/calc.ts'
import { AppError } from '../core/errors.ts'
import { fmtDate } from '../core/format.ts'
import { clock, DSFINVK, VAT_KEYS, type BonKind, type GvType } from '../core/till.ts'
import type { Booking } from '../export/datev.ts'
import { dsfinvk, type ExportClosing } from '../export/dsfinvk.ts'
import { eur, roll, rollCard, rollPays, rollTill } from '../pdf/roll.ts'
import { GREY, L, R, sheet, type Col } from '../pdf/sheet.ts'
import type { App } from './app.ts'
import { TILL_ACCOUNTS, type AccountKey } from './defaults.ts'
import { closing, closings, outages, receipt, receipts, slipMark, tillPins, tseExport, tseRows, type Closing } from './till.ts'
import type { TillNotice } from './types.ts'
import { zip } from './zip.ts'

export const KIND_DE: Record<BonKind, string> = { sale: 'Verkauf', cancel: 'Storno', return: 'Rückgabe', settle: 'Zahlung zu einer Rechnung', opening: 'Anfangsbestand', count: 'Kassendifferenz', bank_out: 'Zur Bank', bank_in: 'Einlage von der Bank', private_out: 'Privatentnahme', private_in: 'Privateinlage', expense: 'Barausgabe', income: 'Bareinnahme', undo: 'Gegenbeleg', abort: 'Abbruch' }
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

/** Beleg über eine Barzahlung oder Geldbewegung ohne eigene Rechnung */
export async function slipPdf(app: App, nr: number): Promise<{ name: string; bytes: Uint8Array }> {
  const r = receipt(app, nr), m = slipMark(app, r), c = app.company(), b = r.bon, title = `${KIND_DE[b.kind]}${b.storno && r.ref ? ` zu Kassenbeleg ${r.ref}` : ''}`
  const bytes = await roll({ paper: app.prefs().receiptPaper, title: `Kassenbeleg ${nr}`, author: c.name, fontsDir: app.opt.fontsDir }, (x) => {
    x.head(c); x.rule(5); x.line(title, { f: 'B', size: x.fs + 1 }); x.y += 1; x.line(clock(b.end)); x.rule()
    for (const l of b.lines) x.pair(l.text, eur(m2(l.vat.reduce((s, v) => s.plus(v.gross), dec(0)))), { f: 'S' })
    for (const v of b.vat) if (dec(v.tax).abs().gt(0)) x.pair(`enthaltene USt. ${VAT_KEYS[v.key].rate} % auf ${eur(v.net)}`, eur(v.tax), { size: x.fs - 0.5 })
    x.rule(); rollPays(x, m); if (b.card) rollCard(x, b.card); rollTill(x, m)
  })
  return { name: `Kassenbeleg_${nr}.pdf`, bytes }
}

/** PUK und PINs einer TSE auf Papier. Danach löscht das Programm sie. */
export async function pinPdf(app: App): Promise<{ name: string; bytes: Uint8Array }> {
  const p = await tillPins(app), c = app.company()
  if (!p) throw new AppError('not_found')
  const cols: Col[] = [{ t: '', x: L, w: 190 }, { t: '', x: L + 200, w: 300 }]
  const bytes = await sheet({ title: 'PIN-Blatt zur TSE', author: c.name, footer: `${c.name}, PIN-Blatt zur TSE, Kasse ${p.register}`, fontsDir: app.opt.fontsDir }, (s) => {
    s.y += s.text('PIN-Blatt zur TSE', L, { f: 'B', size: 17 }) + 4
    s.y += s.text('Bitte sicher aufbewahren, am besten bei den Geschäftsunterlagen und nicht neben der Kasse. Neu-Rechnung speichert PUK und Admin-PIN danach nicht mehr.', L, { size: 10, color: GREY, width: 440 }) + 16
    for (const [k, v] of [['Admin-PIN', p.admin], ['PUK', p.puk ?? ''], ['TimeAdmin-PIN', p.pin]].filter(([, v]) => v)) { s.rule(); s.y += 8; s.y += Math.max(s.text(k, L, { size: 11 }), s.text(v, L + 200, { f: 'B', size: 16 })) + 8 }
    s.rule(); s.y += 18
    for (const [k, v] of [['Kasse', p.register], ['Seriennummer der TSE', p.serial], ['BSI-Zertifizierung', p.certId], ['Ausgestellt am', fmtDate(localToday())]]) if (v) s.y += s.row(cols, [k, v]) + 5
    s.y += 14; s.y += s.text('Wozu Sie das Blatt brauchen', L, { f: 'B', size: 11.5 }) + 5
    for (const t of ['Admin-PIN: für den Export der TSE-Daten bei einer Prüfung oder Kassennachschau und wenn die TSE an einen anderen Computer oder Drucker umzieht.', 'PUK: wenn die Admin-PIN dreimal falsch eingegeben wurde. Auch der PUK hat nur drei Versuche, danach ist die TSE nicht mehr zu retten.', 'TimeAdmin-PIN: wenn Sie Neu-Rechnung auf einem anderen Computer mit dieser TSE weiterführen.']) s.y += s.text(t, L, { size: 9.5, width: 470 }) + 5
  })
  return { name: 'PIN-Blatt_TSE.pdf', bytes }
}

// ---- Finanzamt ----
const forExport = (app: App, z: Closing): ExportClosing => ({ nr: z.nr, created: z.created, day: z.day, first: z.first, last: z.last, register: z.data.register, sw: z.data.sw, company: z.data.company, tses: z.data.tses, sums: z.data.sums, receipts: receipts(app, z.first, z.last) })
export function dsfinvkFiles(app: App, from: string, to: string): { files: { name: string; data: string }[]; count: number } {
  const list = closings(app, from, to).reverse()
  return { count: list.length, files: list.length ? dsfinvk(list.map((z) => forExport(app, z)), (bon) => { const r = app.db.get<{ id: number }>('SELECT id FROM till_closings WHERE ? BETWEEN first_id AND last_id', bon); if (!r) return undefined; const z = closing(app, r.id); return { nr: z.nr, created: z.created, register: z.data.register } }) : [] }
}
/** Kassendaten für die Kassennachschau oder Betriebsprüfung: DSFinV-K, dazu auf Wunsch die Daten aus der TSE (TAR). */
export async function tillExport(app: App, from: string, to: string, withTse: boolean, pin?: string): Promise<{ zip: Uint8Array; name: string; count: number; tse: boolean }> {
  if (from > to) throw new AppError('period_order')
  const { files, count } = dsfinvkFiles(app, from, to)
  if (!count) throw new AppError('till_no_closing')
  let tse = false, tar: Uint8Array | undefined
  // Ohne Verbindung zur TSE soll der übrige Export nicht scheitern. Eine falsche PIN lässt sich dagegen gleich verbessern.
  if (withTse) try { tar = await tseExport(app, pin); tse = true } catch (e) { if (!(e instanceof AppError) || ['tse_pin', 'tse_pin_left', 'tse_blocked', 'tse_need_pin'].includes(e.code)) throw e }
  const all: { name: string; data: Uint8Array | string }[] = files.map((f) => ({ name: `DSFinV-K/${f.name}`, data: f.data }))
  for (const z of closings(app, from, to)) { const p = await closingPdf(app, z.nr); all.push({ name: `Tagesabschluesse/${p.name}`, data: p.bytes }) }
  if (tar) all.push({ name: `TSE/tse-export-${localToday()}.tar`, data: tar })
  app.db.audit('export', 'till', null, { from, to, count, format: `DSFinV-K ${DSFINVK}`, tse })
  return { zip: zip(all), name: `Kasse_${from}_${to}.zip`, count, tse }
}
/** Angaben für die Mitteilung nach § 146a Abs. 4 AO über Mein ELSTER */
export function tillNotice(app: App): TillNotice[] {
  const c: Company = app.company()
  return tseRows(app).map((t) => ({
    register: t.register, test: t.info.test, since: t.since.slice(0, 10), until: t.retired?.slice(0, 10) ?? null,
    rows: [['tn_tax', c.taxNumber ?? ''], ['tn_place', `${c.name}, ${c.street}, ${c.zip} ${c.city}`], ['tn_kind', 'Computergestütztes Kassensystem'], ['tn_register', t.register], ['tn_start', fmtDate(t.since.slice(0, 10))], ['tn_tse', t.info.serial], ['tn_cert', t.info.certId], ['tn_tsekind', t.info.form === 'usb' ? 'USB-Stick' : t.info.form === 'sd' ? 'microSD-Karte' : 'Cloud-TSE'], ...(t.retired ? [['tn_end', fmtDate(t.retired.slice(0, 10))]] : [])].filter(([, v]) => v) as TillNotice['rows'],
  })).reverse()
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
