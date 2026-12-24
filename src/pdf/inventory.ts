import type { Company } from '../core/types.ts'
import { localToday } from '../core/calc.ts'
import { fmtDate, fmtEur, fmtNum } from '../core/format.ts'
import { unitLabel } from '../core/units.ts'
import type { StockState } from '../service/types.ts'
import { GREY, L, R, sheet, type Col } from './sheet.ts'

/** Inventarliste nach § 240 HGB oder leere Zählliste zum Ausfüllen im Lager. Immer auf Deutsch, weil sie zu den Büchern gehört. */
export async function inventoryPdf(x: StockState, day: string, c: Company, fontsDir: string, blank: boolean): Promise<Uint8Array> {
  const title = blank ? 'Zählliste' : 'Inventarliste'
  const cols: Col[] = blank
    ? [{ t: 'Art.-Nr.', x: L, w: 74 }, { t: 'Artikel', x: L + 80, w: 240 }, { t: 'Einheit', x: L + 326, w: 60 }, { t: 'Gezählt', x: L + 392, w: R - L - 392 }]
    : [{ t: 'Art.-Nr.', x: L, w: 70 }, { t: 'Artikel', x: L + 76, w: 186 }, { t: 'Menge', x: L + 266, w: 56, right: true }, { t: 'Einheit', x: L + 328, w: 46 }, { t: 'EK netto', x: L + 374, w: 56, right: true }, { t: 'Wert', x: L + 432, w: R - L - 432, right: true }]
  return sheet({ title: `${title} ${fmtDate(day)}`, author: c.name, footer: `${c.name}, ${title} ${fmtDate(day)}`, fontsDir }, (s) => {
    s.y += s.text(title, L, { f: 'B', size: 17 }) + 4
    s.y += s.text(`${c.name}. ${blank ? 'Stand' : 'Stichtag'} ${fmtDate(day)}. ${blank ? 'Bitte zählen, wiegen oder messen und die Menge eintragen.' : `Bewertet zum durchschnittlichen Einkaufspreis ohne Umsatzsteuer. Erstellt am ${fmtDate(localToday())}.`}`, L, { color: GREY }) + 14
    s.head(cols)
    for (const r of x.rows) {
      s.need(24)
      const p = r.product, u = unitLabel(p.unit)
      const h = s.row(cols, blank ? [p.articleNo ?? p.gtin ?? '', p.name, u, ''] : [p.articleNo ?? p.gtin ?? '', p.name, fmtNum(r.qty, 0, 4), u, r.cost === null ? 'fehlt' : fmtEur(r.cost), r.value === null ? '' : fmtEur(r.value)])
      s.y += h + (blank ? 9 : 4); s.rule(); s.y += blank ? 9 : 5
    }
    s.head(null)
    if (!blank) { s.need(60); s.y += 3; s.text('Warenbestand', L + 76, { f: 'B', size: 11 }); s.text(fmtEur(x.value), R - 160, { f: 'B', size: 11, width: 160, right: true }); s.y += 26; if (x.noCost) s.y += s.text(`Artikel ohne Einkaufspreis, nicht bewertet: ${x.noCost}`, L, { color: GREY, size: 8 }) + 4 }
    s.sign(['Ort, Datum', blank ? 'Gezählt von (Unterschrift)' : 'Unterschrift'])
  })
}
