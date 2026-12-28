import { join } from 'node:path'
import PDFDocument from 'pdfkit'
import { fontFile } from './render.ts'

export const W = 595.28, H = 841.89, L = 48, R = W - 48, GREY = '#5b6562', INK = '#1a1d21'
export interface Col { t: string; x: number; w: number; right?: boolean }
interface TextOpt { f?: 'R' | 'S' | 'B'; size?: number; color?: string; width?: number; right?: boolean; /** Fließtext braucht keine gleich breiten Ziffern und ist ohne sie um ein Vielfaches schneller gesetzt */ prose?: boolean }
/** Schlichtes A4-Blatt mit Tabellen für Listen und Nachweise */
export interface Sheet {
  doc: PDFKit.PDFDocument; y: number
  text(t: string, x: number, o?: TextOpt): number; rule(color?: string, x?: number): void
  /** Schreibt eine Tabellenzeile und gibt ihre Höhe zurück */ row(cols: Col[], v: string[], o?: TextOpt): number
  /** Spaltenköpfe. Sie wiederholen sich auf jeder neuen Seite. */ head(cols: Col[] | null): void
  /** Neue Seite, wenn weniger als `h` Punkte frei sind */ need(h: number): void
  sign(fields: string[]): void
}
export async function sheet(o: { title: string; author: string; footer: string; fontsDir: string }, draw: (s: Sheet) => void): Promise<Uint8Array> {
  const font = (f: string) => fontFile(join(o.fontsDir, 'inter', `${f}.ttf`)) as unknown as Buffer
  const doc = new PDFDocument({ size: 'A4', margin: 0, bufferPages: true, autoFirstPage: false, lang: 'de-DE', font: font('Regular') as unknown as string, info: { Title: o.title, Author: o.author, Creator: 'Neu-Rechnung', Producer: 'Neu-Rechnung (PDFKit)' } } as PDFKit.PDFDocumentOptions)
  const chunks: Buffer[] = [], done = new Promise<Uint8Array>((ok, bad) => { doc.on('data', (b: Buffer) => chunks.push(b)); doc.on('end', () => ok(new Uint8Array(Buffer.concat(chunks)))); doc.on('error', bad) })
  doc.registerFont('R', font('Regular')); doc.registerFont('S', font('SemiBold')); doc.registerFont('B', font('Bold'))
  let columns: Col[] | null = null
  const top = () => { if (columns) { s.y += s.row(columns, columns.map((k) => k.t), { f: 'S', color: GREY, size: 8 }) + 3; s.rule(INK); s.y += 5 } }
  const s: Sheet = {
    doc, y: 48,
    text(t, x, q = {}) { doc.font(q.f ?? 'R').fontSize(q.size ?? 9).fillColor(q.color ?? INK); const opt = { width: q.width ?? R - x, align: q.right ? 'right' as const : 'left' as const, lineGap: 1.2, ...(q.prose ? {} : { features: ['tnum'] as PDFKit.Mixins.OpenTypeFeatures[] }) }, h = doc.heightOfString(t, opt); doc.text(t, x, s.y, opt); return h },
    rule(color = '#d5dad8', x = L) { doc.moveTo(x, s.y).lineTo(R, s.y).lineWidth(0.6).strokeColor(color).stroke() },
    row: (cols, v, q = {}) => Math.max(...v.map((t, i) => s.text(t || ' ', cols[i].x, { ...q, width: cols[i].w, right: cols[i].right }))),
    head(cols) { columns = cols; top() },
    need(h) { if (s.y + h > H - 56) { doc.addPage(); s.y = 48; top() } },
    sign(fields) {
      const gap = 24, w = (R - L - gap * (fields.length - 1)) / fields.length
      s.need(70); s.y += 44
      fields.forEach((t, i) => { const x = L + i * (w + gap); doc.moveTo(x, s.y).lineTo(x + w, s.y).lineWidth(0.6).strokeColor(GREY).stroke(); s.y += 3; s.text(t, x, { size: 7.5, color: GREY, width: w }); s.y -= 3 })
      s.y += 18
    },
  }
  doc.addPage(); draw(s)
  const { count } = doc.bufferedPageRange()
  for (let i = 0; i < count; i++) { doc.switchToPage(i); s.y = H - 36; s.text(o.footer, L, { size: 7.5, color: GREY, width: 360 }); s.text(`Seite ${i + 1} von ${count}`, R - 120, { size: 7.5, color: GREY, width: 120, right: true }) }
  doc.end()
  return done
}
