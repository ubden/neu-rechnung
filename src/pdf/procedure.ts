import { fmtDate } from '../core/format.ts'
import type { ProcedureDoc } from '../service/procedure.ts'
import type { ProcedureArea } from '../service/types.ts'
import { GREY, L, R, sheet, type Col } from './sheet.ts'

const AREA: Record<ProcedureArea, string> = { company: 'Firmendaten', place: 'Rechner oder Ordner', people: 'Benutzer und Rollen', modules: 'Teile des Programms', numbers: 'Rechnungsnummern', accounts: 'Konten', mail: 'E-Mail', backup: 'Sicherung', vat: 'Umsatzsteuer', datev: 'DATEV', till: 'Frühere Kasse', shops: 'Onlineshops', oss: 'One-Stop-Shop', fetch: 'Abruf bei der Bank', elster: 'Direktes Senden an ELSTER' }
/** Verfahrensdokumentation mit Deckangaben, Abschnitten und Liste der Fassungen */
export async function procedurePdf(d: ProcedureDoc, fontsDir: string): Promise<Uint8Array> {
  const c = d.facts.company, day = fmtDate(d.at.slice(0, 10)), title = 'Verfahrensdokumentation'
  return sheet({ title: `${title} ${c.name}`, author: c.name, footer: `${c.name}, ${title}, Fassung ${d.id} vom ${day}`, fontsDir }, (s) => {
    s.y += s.text(title, L, { f: 'B', size: 20 }) + 4
    s.y += s.text('Rechnungen und Aufzeichnungen mit Neu-Rechnung', L, { size: 11, color: GREY }) + 16
    const info: Col[] = [{ t: '', x: L, w: 130 }, { t: '', x: L + 138, w: R - L - 138 }]
    for (const [k, v] of [
      ['Unternehmen', [c.name, c.street, [c.zip, c.city].filter(Boolean).join(' ')].filter(Boolean).join(', ')], ['Steuernummer', c.taxNumber], ['USt-IdNr.', c.vatId], ['Zuständig', d.answers.responsible], ['Steuerberatung', d.answers.advisor],
      ['Programm', `Neu-Rechnung ${d.version}`], ['Fassung', `${d.id}, gültig ab ${day}${d.id > 1 ? `, ersetzt Fassung ${d.id - 1}` : ''}`],
    ]) if (v) { s.rule(); s.y += 5; s.y += s.row(info, [k!, v]) + 4 }
    s.rule(); s.y += 20
    d.sections.forEach((x, i) => {
      s.need(70); s.y += s.text(`${i + 1}. ${x.title}`, L, { f: 'B', size: 12 }) + 6
      x.text.forEach((t, n) => {
        const w = R - L - 32; s.doc.font('R').fontSize(9.5)
        s.need(s.doc.heightOfString(t, { width: w, lineGap: 1.2 }) + 6)
        s.text(`${i + 1}.${n + 1}`, L, { size: 9.5, color: GREY, width: 28 }); s.y += s.text(t, L + 32, { size: 9.5, width: w, prose: true }) + 6
      })
      s.y += 10
    })
    s.need(90); s.y += s.text(`${d.sections.length + 1}. Fassungen`, L, { f: 'B', size: 12 }) + 6
    const cols: Col[] = [{ t: 'Fassung', x: L, w: 48 }, { t: 'Datum', x: L + 54, w: 62 }, { t: 'Änderung', x: L + 122, w: R - L - 292 }, { t: 'Zuständig', x: R - 160, w: 160 }]
    s.head(cols)
    for (const v of d.versions) { s.need(28); s.y += s.row(cols, [String(v.id), fmtDate(v.at.slice(0, 10)), v.changed === null ? 'Erste Fassung' : v.changed.length ? v.changed.map((a) => AREA[a]).join(', ') : 'Angaben ergänzt', v.by]) + 4 }
    s.head(null); s.sign(['Datum', `Unterschrift ${d.answers.responsible}`])
  })
}
