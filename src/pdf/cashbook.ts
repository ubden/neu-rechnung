import { dec, localToday } from '../core/calc.ts'
import { fmtDate, fmtEur } from '../core/format.ts'
import type { Company } from '../core/types.ts'
import type { CashState } from '../service/types.ts'
import { GREY, L, R, sheet, type Col } from './sheet.ts'

const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember']
const eur = (v: string): string => fmtEur(v).replace('-', '\u2212')
/** Kassenbuch eines Monats mit laufendem Bestand */
export async function cashPdf(s: CashState, c: Company, fontsDir: string): Promise<Uint8Array> {
  const title = `Kassenbuch ${MONTHS[Number(s.month.slice(5)) - 1]} ${s.month.slice(0, 4)}`
  const cols: Col[] = [{ t: 'Nr.', x: L, w: 28 }, { t: 'Datum', x: L + 32, w: 54 }, { t: 'Beleg', x: L + 90, w: 62 }, { t: 'Vorgang', x: L + 156, w: R - L - 156 - 216 }, { t: 'Einnahme', x: R - 210, w: 66, right: true }, { t: 'Ausgabe', x: R - 140, w: 66, right: true }, { t: 'Bestand', x: R - 70, w: 70, right: true }]
  return sheet({ title, author: c.name, footer: `${c.name}, ${title}`, fontsDir }, (p) => {
    p.y += p.text(title, L, { f: 'B', size: 17 }) + 4
    p.y += p.text([c.name, c.taxNumber && `Steuernummer ${c.taxNumber}`].filter(Boolean).join(', '), L, { color: GREY }) + 2
    p.y += p.text(`Offene Kasse. Erstellt am ${fmtDate(localToday())}. Einträge sind nicht änderbar, Fehler werden mit einer Gegenbuchung aufgehoben.`, L, { color: GREY }) + 14
    p.head(cols)
    p.y += p.row(cols, ['', '', '', 'Übertrag', '', '', eur(s.carried)], { f: 'S' }) + 5
    for (const r of s.rows) {
      p.need(30); const inn = dec(r.amount).gt(0)
      p.y += p.row(cols, [String(r.id), fmtDate(r.date), r.receipt || r.number || '', r.late ? `${r.text} (erfasst am ${fmtDate(r.late)})` : r.text, inn ? eur(r.amount) : '', dec(r.amount).lt(0) ? eur(r.amount.slice(1)) : '', eur(r.balance)]) + 4
    }
    p.need(30); p.rule(); p.y += 5
    p.y += p.row(cols, ['', '', '', 'Bestand am Monatsende', '', '', eur(s.closing)], { f: 'B' }) + 6
    p.head(null); p.sign(['Datum', 'Unterschrift'])
  })
}
