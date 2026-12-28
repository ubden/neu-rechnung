import type { Company } from '../core/types.ts'
import { localToday } from '../core/calc.ts'
import { fmtDate, fmtEur } from '../core/format.ts'
import type { VatRule } from '../core/vat.ts'
import type { VatLine, VatReport } from '../service/types.ts'
import { GREY, L, R, sheet, type Col } from './sheet.ts'

const eur = (v: string): string => fmtEur(v).replace('-', '\u2212')
/** Name eines Zeitraums: `November 2026` oder `4. Quartal 2026` */
const periodDe = (p: string): string => (p[5] === 'Q' ? `${p[6]}. Quartal ${p.slice(0, 4)}` : `${['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'][Number(p.slice(5)) - 1]} ${p.slice(0, 4)}`)
/** Voranmeldung mit allen Belegen als Nachweis für die eigenen Unterlagen und die Steuerberatung */
export async function vatPdf(r: VatReport, rule: VatRule, c: Company, fontsDir: string): Promise<Uint8Array> {
  const title = `Umsatzsteuer-Voranmeldung ${periodDe(r.period)}`, last = r.filed.at(-1)
  const cols = (t: string): Col[] => [{ t: 'Zeile', x: L, w: 32 }, { t: 'Kz', x: L + 36, w: 24 }, { t, x: L + 64, w: R - L - 252 }, { t: 'Netto', x: R - 180, w: 88, right: true }, { t: 'Steuer', x: R - 86, w: 86, right: true }]
  return sheet({ title, author: c.name, footer: `${c.name}, ${title}`, fontsDir }, (s) => {
    s.y += s.text(title, L, { f: 'B', size: 17 }) + 4
    s.y += s.text([c.name, c.taxNumber && `Steuernummer ${c.taxNumber}`].filter(Boolean).join(', '), L, { color: GREY }) + 2
    s.y += s.text(`${fmtDate(r.from)} bis ${fmtDate(r.to)}, Besteuerung nach ${rule.basis === 'ist' ? 'vereinnahmten' : 'vereinbarten'} Entgelten, fällig am ${fmtDate(r.due)}. Erstellt am ${fmtDate(localToday())}.${last ? ` Als gesendet vermerkt am ${fmtDate(last.at.slice(0, 10))}.` : ''}`, L, { color: GREY }) + 14
    const table = (t: string, list: VatLine[]) => {
      if (!list.length) return
      s.need(60); s.head(cols(t))
      for (const l of list) { s.need(26); s.y += s.row(cols(t), [l.line ? String(l.line) : '', l.kz, l.label.de, l.unit === 'net' ? eur(l.value).replace(/,00(?=\s)/, '') : '', l.unit === 'tax' ? eur(l.value) : l.tax === null ? '' : eur(l.tax)]) + 4; s.rule(); s.y += 5 }
      s.head(null); s.y += 12
    }
    const shown = r.lines.filter((l) => l.value !== '0' || (l.tax !== null && l.tax !== '0.00')), info = (l: VatLine) => l.kz === '50' || l.kz === '37'
    table('Umsätze und geschuldete Steuer', shown.filter((l) => l.unit === 'net' && !info(l))); table('Vorsteuer und Abzüge', shown.filter((l) => l.unit === 'tax' && !info(l))); table('In den Zeilen darüber enthalten', shown.filter(info))
    s.need(44); s.doc.rect(L, s.y, R - L, 30).fill('#eef3f1'); s.y += 9
    s.text(r.result.startsWith('-') ? 'Überschuss (Kz 83)' : 'Vorauszahlung (Kz 83)', L + 10, { f: 'B', size: 11.5 }); s.text(eur(r.result), R - 170, { f: 'B', size: 11.5, width: 160, right: true }); s.y += 40
    const doc: Col[] = [{ t: 'Datum', x: L, w: 60 }, { t: 'Beleg', x: L + 64, w: R - L - 164 }, { t: 'Betrag', x: R - 90, w: 90, right: true }]
    for (const l of r.lines.filter((x) => x.items.length)) {
      s.need(70); s.y += s.text(`Belege zu Kz ${l.kz}: ${l.label.de}`, L, { f: 'S' }) + 5; s.head(doc)
      for (const x of l.items) { s.need(18); s.y += s.row(doc, [fmtDate(x.date), [x.party || (l.kz === '39' ? 'Sondervorauszahlung' : ''), x.number].filter(Boolean).join(', '), eur(x.amount)], { size: 8 }) + 3 }
      s.head(null); s.y += 10
    }
    for (const n of [
      'Dieses Blatt ist keine Abgabe. Die Voranmeldung geht elektronisch über ELSTER an das Finanzamt.',
      ...(r.hints.margin === '0.00' ? [] : [`Umsätze mit Differenzbesteuerung oder Reiseleistungen über ${eur(r.hints.margin)} sind nicht enthalten. Ihre Steuer wird nur aus der Marge berechnet.`]),
      ...(r.hints.noFile.count ? [`Zu ${r.hints.noFile.count} Ausgaben mit Vorsteuer fehlt der Beleg.`] : []),
    ]) { s.need(26); s.y += s.text(n, L, { size: 8, color: GREY }) + 3 }
  })
}
