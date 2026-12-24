import { join } from 'node:path'
import PDFDocument from 'pdfkit'
import QRCode from 'qrcode'
import { barcode, ownCode, type Barcode } from '../core/barcode.ts'
import { fmtEur, fmtNum } from '../core/format.ts'
import { basePrice, shelf, type Goods } from '../core/goods.ts'
import { moduleWidth, pageSize, perPage, place, type LabelBox, type LabelDesign, type LabelField, type LabelFormat } from '../core/labels.ts'
import type { Company } from '../core/types.ts'
import { unitLabel } from '../core/units.ts'
import { fontFile } from './render.ts'

const mm = (v: number) => v * 2.834645669
/** `was`: niedrigster Preis der 30 Tage vor einer Preissenkung (§ 11 PAngV) */
export interface LabelItem { product: Goods & { id: number; description?: string }; copies: number; was?: string | null }
export interface LabelJob { items: LabelItem[]; format: LabelFormat; design: LabelDesign; company: Company; fontsDir: string; /** Erstes freies Etikett auf dem Bogen */ start?: number; dx?: number; dy?: number; /** Schnittkanten zeigen, nur für die Vorschau */ guides?: boolean }

/** Womit ein Scanner den Artikel findet. Ohne GTIN und Artikelnummer gilt eine Nummer aus dem hauseigenen Bereich. */
export const codeOf = (p: { id: number; gtin?: string; articleNo?: string }): string => [p.gtin, p.articleNo].find((c) => c && barcode(c)) ?? ownCode(p.id)
export function fieldText(f: LabelField, i: LabelItem, c: Company, box?: LabelBox): string {
  const p = i.product
  switch (f) {
    case 'name': return p.name
    case 'desc': return p.description ?? ''
    case 'content': return p.content ? `${fmtNum(p.content.qty, 0, 3)} ${unitLabel(p.content.unit)}` : ''
    // Lose Ware kostet je Kilogramm oder Meter, das gehört an den Preis.
    case 'price': return `${fmtEur(shelf(p))}${p.unit === 'C62' ? '' : ` / ${unitLabel(p.unit)}`}`
    case 'base': { const g = basePrice(p); return g ? `${fmtEur(g.price)} / ${unitLabel(g.unit)}` : '' }
    case 'deposit': return p.deposit && Number(p.deposit) > 0 ? `zzgl. ${fmtEur(p.deposit)} Pfand` : ''
    case 'was': return i.was ? `Niedrigster Preis der letzten 30 Tage: ${fmtEur(i.was)}` : ''
    case 'sku': return p.articleNo ? `Art.-Nr. ${p.articleNo}` : ''
    case 'text': return box?.text ?? ''
    case 'company': return c.name
    case 'barcode': case 'qr': return codeOf(p)
    default: return ''
  }
}

/** Zeichnet Etiketten auf Bögen oder Rollen. Vorschau, Datei und Druck kommen aus derselben Funktion. */
export async function renderLabels(j: LabelJob): Promise<{ bytes: Uint8Array; pages: number }> {
  const { format: f, design, company: c } = j, size = pageSize(f), font = (n: string) => fontFile(join(j.fontsDir, 'inter', `${n}.ttf`)) as unknown as Buffer
  const doc = new PDFDocument({ size: [mm(size.width), mm(size.height)], margin: 0, autoFirstPage: false, lang: 'de-DE', font: font('Regular') as unknown as string, info: { Title: 'Etiketten', Author: c.name, Creator: 'Neu-Rechnung', Producer: 'Neu-Rechnung (PDFKit)' } } as PDFKit.PDFDocumentOptions)
  const chunks: Buffer[] = [], done = new Promise<Uint8Array>((ok, bad) => { doc.on('data', (b: Buffer) => chunks.push(b)); doc.on('end', () => ok(new Uint8Array(Buffer.concat(chunks)))); doc.on('error', bad) })
  doc.registerFont('R', font('Regular')); doc.registerFont('B', font('Bold'))
  const W = mm(f.w), H = mm(f.h)
  const logo = design.boxes.some((x) => x.field === 'logo') && c.logo && /^data:image\/(png|jpeg);base64,/.test(c.logo) ? (doc as unknown as { openImage(b: Buffer): { width: number; height: number } }).openImage(Buffer.from(c.logo.split(',')[1], 'base64')) : null

  /** Größte Schrift, bei der der Text ganz in sein Feld passt. Umbrochen wird nur zwischen Wörtern. */
  const tnum = { features: ['tnum'] as PDFKit.Mixins.OpenTypeFeatures[] } as PDFKit.Mixins.TextOptions
  const sizeFor = (s: string, w: number, h: number, bold: boolean, wrap: boolean, max: number): number => {
    doc.font(bold ? 'B' : 'R')
    const ok = (v: number) => { doc.fontSize(v); return wrap ? Math.max(...s.split(/\s+/).map((x) => doc.widthOfString(x, tnum))) <= w - 0.2 && doc.heightOfString(s, { width: w, lineGap: 0, ...tnum }) <= h + 0.1 : doc.widthOfString(s, tnum) <= w && doc.currentLineHeight() <= h * 1.14 }
    let lo = 3.5, hi = Math.max(4, max)
    if (ok(hi)) return hi
    for (let i = 0; i < 9; i++) { const mid = (lo + hi) / 2; if (ok(mid)) lo = mid; else hi = mid }
    return lo
  }
  const write = (s: string, b: LabelBox, x: number, y: number, w: number, h: number) => {
    const wrap = ['name', 'desc', 'text', 'was'].includes(b.field), max = b.field === 'price' ? h : b.field === 'name' ? Math.min(h * 0.62, H * 0.2) : Math.min(h * 0.86, H * 0.15), v = sizeFor(s, w, h, !!b.bold, wrap, max)
    doc.font(b.bold ? 'B' : 'R').fontSize(v).fillColor('#000000')
    const th = wrap ? Math.min(doc.heightOfString(s, { width: w, lineGap: 0, ...tnum }), h) : doc.currentLineHeight()
    // Ohne Breitenangabe bricht pdfkit nicht um, deshalb wird einzeiliger Text selbst ausgerichtet.
    if (wrap) return void doc.text(s, x, b.field === 'was' ? y + (h - th) / 2 : y, { width: w, align: b.align, lineGap: 0, height: h + 0.1, ellipsis: true, ...tnum })
    const free = w - doc.widthOfString(s, tnum)
    doc.text(s, x + (b.align === 'left' ? 0 : b.align === 'right' ? free : free / 2), y + (h - th) / 2, { lineBreak: false, ...tnum })
  }
  const code = (k: Barcode, b: LabelBox, x: number, y: number, w: number, h: number) => {
    const m = mm(moduleWidth(k, w / 2.834645669, f.kind === 'roll' ? f.dpi ?? 203 : undefined))
    if (!m) return
    const total = (k.modules + k.quiet[0] + k.quiet[1]) * m, left = x + (b.align === 'left' ? 0 : b.align === 'right' ? w - total : (w - total) / 2), space = Math.min(h * 0.26, mm(3.2))
    const label = k.type === 'EAN13' ? `${k.text[0]} ${k.text.slice(1, 7)} ${k.text.slice(7)}` : k.type === 'EAN8' ? `${k.text.slice(0, 4)} ${k.text.slice(4)}` : k.text, v = sizeFor(label, total, space, false, false, space * 0.92)
    // Passen die Ziffern nicht unter den Code, bekommen die Balken den Platz: Das hilft dem Scanner mehr.
    doc.font('R').fontSize(v)
    const fits = doc.widthOfString(label, tnum) <= total, digits = fits ? space : 0, bh = h - digits
    let at = left + k.quiet[0] * m
    k.bars.forEach((n, i) => { if (i % 2 === 0) doc.rect(at, y, n * m, bh); at += n * m })
    doc.fill('#000000')
    if (fits) doc.text(label, left + (total - doc.widthOfString(label, tnum)) / 2, y + bh + (digits - doc.currentLineHeight()) / 2 + 0.3, { lineBreak: false, ...tnum })
  }
  const draw = (i: LabelItem) => {
    for (const b of design.boxes) {
      const x = b.x * W, y = b.y * H, w = b.w * W, h = b.h * H
      if (b.field === 'line') { doc.rect(x, y, w, Math.max(0.5, h)).fill('#000000'); continue }
      if (b.field === 'logo') { if (logo) { const k = Math.min(w / logo.width, h / logo.height), lw = logo.width * k, lh = logo.height * k; doc.image(logo as unknown as Buffer, x + (b.align === 'left' ? 0 : b.align === 'right' ? w - lw : (w - lw) / 2), y + (h - lh) / 2, { width: lw, height: lh }) } continue }
      const s = fieldText(b.field, i, c, b)
      if (!s.trim()) continue
      if (b.field === 'barcode') { const k = barcode(s); if (k) code(k, b, x, y, w, h); continue }
      if (b.field === 'qr') {
        const q = QRCode.create(s, { errorCorrectionLevel: 'M' }).modules, side = Math.min(w, h), dot = f.kind === 'roll' ? mm(25.4 / (f.dpi ?? 203)) : 0, k = dot ? Math.max(dot, Math.floor(side / q.size / dot + 1e-9) * dot) : side / q.size, qs = k * q.size, qx = x + (b.align === 'left' ? 0 : b.align === 'right' ? w - qs : (w - qs) / 2)
        for (let r = 0; r < q.size; r++) for (let m = 0; m < q.size; m++) { if (!q.get(r, m)) continue; let e = m; while (e + 1 < q.size && q.get(r, e + 1)) e++; doc.rect(qx + m * k, y + r * k, (e - m + 1) * k, k + (dot ? 0 : 0.03)); m = e }
        doc.fill('#000000'); continue
      }
      write(s, b, x, y, w, h)
    }
  }
  const each = perPage(f), all = j.items.flatMap((i) => Array.from({ length: Math.max(0, Math.round(i.copies)) }, () => i))
  let at = f.kind === 'sheet' ? Math.min(Math.max(0, j.start ?? 0), each - 1) : 0, pages = 0
  for (const i of all) {
    if (!pages || at >= each) { doc.addPage(); pages++; if (at >= each) at = 0; if (j.guides && f.kind === 'sheet') for (let k = 0; k < each; k++) { const p = place(f, k); doc.rect(mm(p.x), mm(p.y), W, H) } if (j.guides && f.kind === 'sheet') doc.lineWidth(0.3).strokeColor('#c9cfcd').stroke() }
    doc.save()
    if (f.kind === 'sheet') { const p = place(f, at); doc.translate(mm(p.x + (j.dx ?? 0)), mm(p.y + (j.dy ?? 0))) } else if (f.turn) { doc.translate(H, 0); doc.rotate(90) }
    doc.rect(0, 0, W, H).clip()
    draw(i); doc.restore(); at++
  }
  if (!pages) { doc.addPage(); pages = 1 }
  doc.end()
  return { bytes: await done, pages }
}
