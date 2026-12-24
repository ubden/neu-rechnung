import { join } from 'node:path'
import PDFDocument from 'pdfkit'
import type { Company } from '../core/types.ts'
import { fmtDate, fmtEur } from '../core/format.ts'
import { localToday } from '../core/calc.ts'
import type { Profit, ProfitRow } from '../service/types.ts'
import { fontFile } from './render.ts'

const W = 595.28, H = 841.89, L = 56, R = W - 56
const eur = (v: string) => fmtEur(v).replace('-', '\u2212')
/** Einnahmen-Überschuss-Übersicht auf Deutsch, damit sie jede Steuerberatung lesen kann. */
export async function profitPdf(p: Profit, c: Company, fontsDir: string): Promise<Uint8Array> {
  const font = (f: string) => fontFile(join(fontsDir, 'inter', `${f}.ttf`)) as unknown as Buffer
  const doc = new PDFDocument({ size: 'A4', margin: 0, bufferPages: true, autoFirstPage: false, lang: 'de-DE', font: font('Regular') as unknown as string, info: { Title: `Einnahmen-Überschuss-Übersicht ${p.year}`, Author: c.name, Creator: 'Neu-Rechnung', Producer: 'Neu-Rechnung (PDFKit)' } } as PDFKit.PDFDocumentOptions)
  const chunks: Buffer[] = []
  doc.on('data', (b: Buffer) => chunks.push(b))
  const done = new Promise<Uint8Array>((ok, bad) => { doc.on('end', () => ok(new Uint8Array(Buffer.concat(chunks)))); doc.on('error', bad) })
  doc.registerFont('R', font('Regular')); doc.registerFont('S', font('SemiBold')); doc.registerFont('B', font('Bold'))
  let y = 0
  const text = (s: string, x: number, o: { f?: 'R' | 'S' | 'B'; size?: number; color?: string; width?: number; right?: boolean } = {}) => { doc.font(o.f ?? 'R').fontSize(o.size ?? 9).fillColor(o.color ?? '#1a1d21'); const opt = { width: o.width ?? R - x, align: o.right ? 'right' as const : 'left' as const, lineGap: 1.2, features: ['tnum'] as PDFKit.Mixins.OpenTypeFeatures[] }; const h = doc.heightOfString(s, opt); doc.text(s, x, y, opt); return h }
  const page = () => { doc.addPage(); y = 56 }
  const room = (h: number) => { if (y + h > H - 62) page() }
  const rule = (color = '#d5dad8') => { doc.moveTo(L, y).lineTo(R, y).lineWidth(0.6).strokeColor(color).stroke() }
  page()
  y += text(`Einnahmen-Überschuss-Übersicht ${p.year}`, L, { f: 'B', size: 17 }) + 4
  y += text([c.name, c.taxNumber && `Steuernummer ${c.taxNumber}`].filter(Boolean).join(', '), L, { color: '#5b6562' }) + 2
  y += text(`Zahlungen vom 01.01.${p.year} bis 31.12.${p.year} (§ 4 Abs. 3, § 11 EStG). Zeilen nach dem Vordruck Anlage EÜR ${p.form}. Erstellt am ${fmtDate(localToday())}.`, L, { color: '#5b6562' }) + 14
  const table = (title: string, rows: ProfitRow[], total?: string) => {
    if (!rows.length && total === undefined) return
    room(60)
    y += text(title, L, { f: 'B', size: 11.5 }) + 6; rule('#1a1d21'); y += 5
    for (const r of rows) { room(18); const h = text(r.label.de, L + 44, { width: 330 }); if (r.row !== null) text(`Z. ${r.row}`, L, { color: '#5b6562' }); text(eur(r.amount), R - 110, { width: 110, right: true }); y += h + 4; rule(); y += 5 }
    if (total !== undefined) { text(`Summe ${title}`, L + 44, { f: 'S' }); text(eur(total), R - 110, { f: 'S', width: 110, right: true }); y += 24 } else y += 14
  }
  table('Betriebseinnahmen', p.income, p.incomeTotal)
  table('Betriebsausgaben', p.expense, p.expenseTotal)
  room(40); doc.rect(L, y, R - L, 30).fill('#eef3f1'); y += 9
  text(p.profit.startsWith('-') ? 'Verlust' : 'Gewinn', L + 10, { f: 'B', size: 11.5 }); text(eur(p.profit), R - 160, { f: 'B', size: 11.5, width: 150, right: true }); y += 38
  table('Nicht abziehbar (nur zur Information)', p.notDeductible)
  const notes = [
    'Diese Übersicht ist keine Steuererklärung. Die Anlage EÜR wird über ELSTER abgegeben.',
    'Nicht enthalten sind Beträge ohne Zahlung, etwa die private Nutzung von Fahrzeugen, Sachentnahmen, Investitionsabzugsbeträge, Sonderabschreibungen und Rücklagen.',
    ...(p.hints.noFile.length ? [`Zu ${p.hints.noFile.length} Ausgaben oder Einnahmen fehlt der Beleg.`] : []), ...(p.hints.bankOpen ? [`${p.hints.bankOpen} Kontoumsätze sind noch nicht zugeordnet.`] : []), ...(p.hints.margin ? ['Umsätze mit Differenzbesteuerung stehen mit dem vollen Betrag in den Einnahmen. Die darin enthaltene Umsatzsteuer ist nicht herausgerechnet.'] : []),
    ...(p.exactForm ? [] : [`Für ${p.year} liegt im Programm kein eigener Vordruck vor. Die Zeilennummern können abweichen.`]),
  ]
  room(20 * notes.length)
  for (const n of notes) { room(26); y += text(n, L, { size: 8, color: '#5b6562' }) + 3 }
  const { count } = doc.bufferedPageRange()
  for (let i = 0; i < count; i++) { doc.switchToPage(i); y = H - 40; text(`${c.name}, EÜR ${p.year}`, L, { size: 7.5, color: '#5b6562', width: 300 }); text(`Seite ${i + 1} von ${count}`, R - 120, { size: 7.5, color: '#5b6562', width: 120, right: true }) }
  doc.end()
  return done
}
