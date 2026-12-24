import { join } from 'node:path'
import PDFDocument from 'pdfkit'
import QRCode from 'qrcode'
import type { Company, DocData } from '../core/types.ts'
import { computeTotals, dec, lineGross, m2, r2 } from '../core/calc.ts'
import { DOC_TYPES } from '../core/doctypes.ts'
import { fmtDate, fmtEur, fmtNum } from '../core/format.ts'
import { formatIban } from '../core/ids.ts'
import { TAX } from '../core/tax.ts'
import { unitLabel } from '../core/units.ts'
import { giroForDocument } from '../einvoice/girocode.ts'
import { termsText } from '../einvoice/model.ts'
import { fontFile } from './render.ts'

const mm = (v: number) => v * 2.834645669
const eur = (v: string) => fmtEur(v).replace('-', '\u2212')
const num = (v: string, min?: number, max?: number) => fmtNum(v, min, max).replace('-', '\u2212')

/** Bon für Rollendrucker, 80 oder 58 mm breit und so lang wie nötig. Enthält alles, was § 33 UStDV von einer Kleinbetragsrechnung verlangt. */
export async function renderReceipt(inp: { data: DocData; company: Company; number: string; fontsDir: string; draft?: boolean; createdAt?: Date }): Promise<Uint8Array> {
  const { data: d, company: c, number } = inp, wide = d.paper !== 58, type = DOC_TYPES[d.kind], tot = computeTotals(d), gross = d.prices === 'gross', bi = d.language === 'de-tr'
  const L = (de: string, tr: string) => (bi ? `${de} / ${tr}` : de)
  // Rollendrucker bedrucken von 80 mm nur 72 und von 58 mm nur 48.
  const W = mm(wide ? 80 : 58), x0 = mm(wide ? 5 : 5.5), w = W - 2 * x0, fs = wide ? 8.5 : 7.5
  const font = (f: string) => fontFile(join(inp.fontsDir, 'inter', `${f}.ttf`)) as unknown as Buffer
  const make = (height: number) => {
    const doc = new PDFDocument({ size: [W, height], margin: 0, pdfVersion: '1.7', subset: 'PDF/A-3b', lang: 'de-DE', font: font('Regular') as unknown as string, autoFirstPage: false, info: { Title: `${type.titleDe} ${number}`.trim(), Author: c.name, Creator: 'Neu-Rechnung', Producer: 'Neu-Rechnung (PDFKit)', CreationDate: inp.createdAt ?? new Date() } } as PDFKit.PDFDocumentOptions)
    doc.registerFont('R', font('Regular')); doc.registerFont('S', font('SemiBold')); doc.registerFont('B', font('Bold'))
    return doc
  }
  const payable = tot.payable, giro = giroForDocument(d, c, inp.draft ? 'ENTWURF' : number, payable)
  /** Zeichnet den Bon und liefert seine Höhe. Der erste Durchgang misst nur. */
  const draw = (doc: PDFKit.PDFDocument): number => {
    let y = mm(4)
    type O = { f?: 'R' | 'S' | 'B'; size?: number; align?: 'left' | 'right' | 'center'; color?: string; x?: number; width?: number }
    const put = (s: string, o: O = {}): number => { doc.font(o.f ?? 'R').fontSize(o.size ?? fs).fillColor(o.color ?? '#000000'); const opt = { width: o.width ?? w, align: o.align ?? 'left', lineGap: 0.8, features: ['tnum'] as PDFKit.Mixins.OpenTypeFeatures[] }, h = doc.heightOfString(s, opt); doc.text(s, o.x ?? x0, y, opt); return h }
    const line = (s: string, o?: O) => { y += put(s, o) }
    const pair = (a: string, b: string, o: O = {}) => { const bw = doc.font(o.f ?? 'R').fontSize(o.size ?? fs).widthOfString(b, { features: ['tnum'] }) + 2; const h = put(a, { ...o, width: w - bw - 4 }); put(b, { ...o, x: x0 + w - bw, width: bw, align: 'right' }); y += h }
    const rule = (gap = 4) => { y += gap; doc.moveTo(x0, y).lineTo(x0 + w, y).lineWidth(0.6).dash(1.6, { space: 1.4 }).strokeColor('#000000').stroke().undash(); y += gap }
    if (c.logo && /^data:image\/(png|jpeg);base64,/.test(c.logo)) {
      const img = (doc as unknown as { openImage(b: Buffer): { width: number; height: number } }).openImage(Buffer.from(c.logo.split(',')[1], 'base64'))
      const k = Math.min((w * 0.7) / img.width, mm(16) / img.height)
      doc.image(img as unknown as Buffer, x0 + (w - img.width * k) / 2, y, { width: img.width * k, height: img.height * k }); y += img.height * k + 5
    }
    line(c.name, { f: 'B', size: fs + 2.5, align: 'center' }); y += 1
    line([c.street, `${c.zip ?? ''} ${c.city ?? ''}`.trim()].filter(Boolean).join(', '), { align: 'center' })
    if (c.phone || c.website) line([c.phone, c.website].filter(Boolean).join(', '), { align: 'center' })
    line([c.vatId && `USt-IdNr. ${c.vatId}`, !c.vatId && c.taxNumber && `Steuernummer ${c.taxNumber}`].filter(Boolean).join(', '), { align: 'center' })
    rule(5)
    line(inp.draft ? `${L(type.titleDe, type.titleTr)} ENTWURF` : `${L(type.titleDe, type.titleTr)} ${number}`, { f: 'B', size: fs + 1 }); y += 1
    pair(`${L('Datum', 'Tarih')} ${fmtDate(d.date)}`, d.serviceDate && d.serviceDate !== d.date ? `Leistung ${fmtDate(d.serviceDate)}` : '')
    if (d.preceding?.length) line(`Bezug: ${d.preceding.map((r) => `${r.number} vom ${fmtDate(r.date)}`).join(', ')}`)
    if (d.reason) line(d.reason)
    if (d.partner.name) { y += 3; line([d.partner.name, d.partner.street, `${d.partner.zip ?? ''} ${d.partner.city ?? ''}`.trim()].filter(Boolean).join('\n')) }
    rule()
    const rates = [...new Set(d.lines.map((l) => TAX[l.taxCase].rate))].sort((a, b) => Number(b) - Number(a)), mark = (r: string) => (rates.length > 1 ? ` ${'ABCDE'[rates.indexOf(r)]}` : '')
    for (const [i, l] of d.lines.entries()) {
      const price = gross ? m2(r2(lineGross(l))) : l.unitPrice, sum = gross ? tot.lines[i].gross! : tot.lines[i].net, one = dec(l.qty).eq(1) && l.unit === 'C62'
      const how = `${num(l.qty, 0, 4)} ${l.unit === 'C62' ? '×' : `${unitLabel(l.unit)} ×`} ${eur(price)}`, disc = dec(l.discountPct).gt(0) ? `Rabatt ${num(l.discountPct!, 0, 2)} %` : ''
      if (one && !disc) pair(l.name, eur(sum) + mark(TAX[l.taxCase].rate), { f: 'S' })
      else { line(l.name, { f: 'S' }); pair([how, disc].filter(Boolean).join(', '), eur(sum) + mark(TAX[l.taxCase].rate)) }
      if (l.description) line(l.description, { size: fs - 1 })
      y += 2.5
    }
    rule(2.5)
    const extra = (de: string, tr: string, v: string) => { if (!dec(v).eq(0)) pair(L(de, tr), eur(v)) }
    if (tot.shown) { extra('Rabatt', 'İskonto', m2(dec(tot.shown.docDiscount).neg())); extra('Versand', 'Kargo', tot.shown.shipping) } else { extra('Rabatt', 'İskonto', m2(dec(tot.docDiscount).neg())); extra('Versand', 'Kargo', tot.shipping) }
    pair(L('Summe', 'Toplam'), eur(tot.gross), { f: 'B', size: fs + 4 }); y += 3
    for (const g of tot.groups) if (['S', 'Z'].includes(g.category)) pair(`${rates.length > 1 ? `${'ABCDE'[rates.indexOf(g.rate)]}: ` : ''}${gross ? 'enthaltene ' : ''}USt. ${g.rate} % auf ${eur(g.basis)}`, eur(g.tax), { size: fs - 0.5 })
    for (const n of new Set(d.lines.map((l) => (l.taxCase === 'E4' && d.exemptionText ? d.exemptionText : TAX[l.taxCase].noteDe)).filter(Boolean))) { y += 2; line(n!, { size: fs - 0.5 }) }
    rule()
    line(termsText(d, payable), { f: 'S' })
    if (giro) {
      y += 6
      const qr = QRCode.create(giro, { errorCorrectionLevel: 'M' }).modules, size = mm(wide ? 38 : 34), k = size / qr.size, qx = x0 + (w - size) / 2
      for (let r = 0; r < qr.size; r++) for (let q = 0; q < qr.size; q++) if (qr.get(r, q)) doc.rect(qx + q * k, y + r * k, k + 0.02, k + 0.02)
      doc.fill('#000000'); y += size + 5
      line(L('Mit der Banking-App scannen', 'Banka uygulamasıyla okutun'), { align: 'center' })
      line(formatIban(c.iban!), { align: 'center', size: fs - 0.5 })
    }
    if (d.closing) { y += 5; line(d.closing, { align: 'center' }) }
    return y + mm(5)
  }
  const probe = make(20000); probe.on('data', () => undefined); probe.addPage(); const height = draw(probe); probe.end()
  const doc = make(height), chunks: Buffer[] = []
  doc.on('data', (b: Buffer) => chunks.push(b))
  const done = new Promise<Uint8Array>((ok, bad) => { doc.on('end', () => ok(new Uint8Array(Buffer.concat(chunks)))); doc.on('error', bad) })
  doc.addPage(); draw(doc); doc.end()
  return done
}
