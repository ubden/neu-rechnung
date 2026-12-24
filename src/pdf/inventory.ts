import { join } from 'node:path'
import PDFDocument from 'pdfkit'
import type { Company } from '../core/types.ts'
import { localToday } from '../core/calc.ts'
import { fmtDate, fmtEur, fmtNum } from '../core/format.ts'
import { unitLabel } from '../core/units.ts'
import type { StockState } from '../service/types.ts'
import { fontFile } from './render.ts'

const W = 595.28, H = 841.89, L = 48, R = W - 48, GREY = '#5b6562'
/** Inventarliste nach § 240 HGB oder leere Zählliste zum Ausfüllen im Lager. Immer auf Deutsch, weil sie zu den Büchern gehört. */
export async function inventoryPdf(s: StockState, day: string, c: Company, fontsDir: string, blank: boolean): Promise<Uint8Array> {
  const font = (f: string) => fontFile(join(fontsDir, 'inter', `${f}.ttf`)) as unknown as Buffer, title = blank ? 'Zählliste' : 'Inventarliste'
  const doc = new PDFDocument({ size: 'A4', margin: 0, bufferPages: true, autoFirstPage: false, lang: 'de-DE', font: font('Regular') as unknown as string, info: { Title: `${title} ${fmtDate(day)}`, Author: c.name, Creator: 'Neu-Rechnung', Producer: 'Neu-Rechnung (PDFKit)' } } as PDFKit.PDFDocumentOptions)
  const chunks: Buffer[] = [], done = new Promise<Uint8Array>((ok, bad) => { doc.on('data', (b: Buffer) => chunks.push(b)); doc.on('end', () => ok(new Uint8Array(Buffer.concat(chunks)))); doc.on('error', bad) })
  doc.registerFont('R', font('Regular')); doc.registerFont('S', font('SemiBold')); doc.registerFont('B', font('Bold'))
  let y = 0
  const text = (t: string, x: number, o: { f?: 'R' | 'S' | 'B'; size?: number; color?: string; width?: number; right?: boolean } = {}) => { doc.font(o.f ?? 'R').fontSize(o.size ?? 9).fillColor(o.color ?? '#1a1d21'); const opt = { width: o.width ?? R - x, align: o.right ? 'right' as const : 'left' as const, lineGap: 1.2, features: ['tnum'] as PDFKit.Mixins.OpenTypeFeatures[] }; const h = doc.heightOfString(t, opt); doc.text(t, x, y, opt); return h }
  const rule = (color = '#d5dad8') => { doc.moveTo(L, y).lineTo(R, y).lineWidth(0.6).strokeColor(color).stroke() }
  const cols: { t: string; x: number; w: number; right?: boolean }[] = blank
    ? [{ t: 'Art.-Nr.', x: L, w: 74 }, { t: 'Artikel', x: L + 80, w: 240 }, { t: 'Einheit', x: L + 326, w: 60 }, { t: 'Gezählt', x: L + 392, w: R - L - 392 }]
    : [{ t: 'Art.-Nr.', x: L, w: 70 }, { t: 'Artikel', x: L + 76, w: 186 }, { t: 'Menge', x: L + 266, w: 56, right: true }, { t: 'Einheit', x: L + 328, w: 46 }, { t: 'EK netto', x: L + 374, w: 56, right: true }, { t: 'Wert', x: L + 432, w: R - L - 432, right: true }]
  const row = (v: string[], o: { f?: 'R' | 'S'; color?: string; size?: number } = {}) => Math.max(...v.map((t, i) => text(t || ' ', cols[i].x, { ...o, width: cols[i].w, right: cols[i].right })))
  const page = (first = false) => { doc.addPage(); y = 48; if (first) return; y += row(cols.map((k) => k.t), { f: 'S', color: GREY, size: 8 }) + 3; rule('#1a1d21'); y += 5 }
  page(true)
  y += text(title, L, { f: 'B', size: 17 }) + 4
  y += text(`${c.name}. ${blank ? 'Stand' : 'Stichtag'} ${fmtDate(day)}. ${blank ? 'Bitte zählen, wiegen oder messen und die Menge eintragen.' : `Bewertet zum durchschnittlichen Einkaufspreis ohne Umsatzsteuer. Erstellt am ${fmtDate(localToday())}.`}`, L, { color: GREY }) + 14
  y += row(cols.map((k) => k.t), { f: 'S', color: GREY, size: 8 }) + 3; rule('#1a1d21'); y += 5
  for (const r of s.rows) {
    if (y > H - 80) page()
    const p = r.product, u = unitLabel(p.unit)
    const h = blank ? row([p.articleNo ?? p.gtin ?? '', p.name, u, '']) : row([p.articleNo ?? p.gtin ?? '', p.name, fmtNum(r.qty, 0, 4), u, r.cost === null ? 'fehlt' : fmtEur(r.cost), r.value === null ? '' : fmtEur(r.value)])
    y += h + (blank ? 9 : 4); rule(); y += blank ? 9 : 5
  }
  if (y > H - 130) page()
  if (!blank) { y += 3; text('Warenbestand', L + 76, { f: 'B', size: 11 }); text(fmtEur(s.value), R - 160, { f: 'B', size: 11, width: 160, right: true }); y += 26; if (s.noCost) y += text(`Artikel ohne Einkaufspreis, nicht bewertet: ${s.noCost}`, L, { color: GREY, size: 8 }) + 4 }
  y += 44
  for (const [t, x, w] of [['Ort, Datum', L, 190], [blank ? 'Gezählt von (Unterschrift)' : 'Unterschrift', L + 220, R - L - 220]] as const) { doc.moveTo(x, y).lineTo(x + w, y).lineWidth(0.6).strokeColor(GREY).stroke(); y += 3; text(t, x, { size: 7.5, color: GREY }); y -= 3 }
  const { count } = doc.bufferedPageRange()
  for (let i = 0; i < count; i++) { doc.switchToPage(i); y = H - 36; text(`${c.name}, ${title} ${fmtDate(day)}`, L, { size: 7.5, color: GREY, width: 320 }); text(`Seite ${i + 1} von ${count}`, R - 120, { size: 7.5, color: GREY, width: 120, right: true }) }
  doc.end()
  return done
}
