import { join } from 'node:path'
import PDFDocument from 'pdfkit'
import QRCode from 'qrcode'
import { cardRows, slipPair } from '../core/card.ts'
import type { CardNote, Company, SlipLine, TillMark } from '../core/types.ts'
import { fmtEur } from '../core/format.ts'
import { TEST_NOTE, tillText } from '../core/till.ts'
import { fontFile } from './render.ts'

export const mm = (v: number) => v * 2.834645669
export const eur = (v: string) => fmtEur(v).replace('-', '\u2212')
export interface RollOpt { f?: 'R' | 'S' | 'B'; size?: number; align?: 'left' | 'right' | 'center'; color?: string; x?: number; width?: number }
/** Zeichenfläche für Bons. `y` wandert mit. */
export interface Roll {
  doc: PDFKit.PDFDocument; y: number; /** Grundschriftgröße */ fs: number; w: number; wide: boolean
  line(s: string, o?: RollOpt): void; pair(a: string, b: string, o?: RollOpt): void; rule(gap?: number): void; qr(text: string, size?: number): void
  /** Kopf mit Logo, Name, Anschrift und Steuernummer */ head(c: Company): void
}
/** Zeichnet einen Bon, 80 oder 58 mm breit und so lang wie nötig. Mit `a4` steht er oben links auf einem Blatt. */
export async function roll(o: { paper: 80 | 58 | 'a4'; title: string; author: string; fontsDir: string; createdAt?: Date }, draw: (r: Roll) => void): Promise<Uint8Array> {
  // Rollendrucker bedrucken von 80 mm nur 72 und von 58 mm nur 48.
  const a4 = o.paper === 'a4', wide = o.paper !== 58, W = a4 ? 595.28 : mm(wide ? 80 : 58), x0 = mm(a4 ? 20 : wide ? 5 : 5.5), w = a4 ? mm(70) : W - 2 * x0, fs = wide ? 8.5 : 7.5
  const font = (f: string) => fontFile(join(o.fontsDir, 'inter', `${f}.ttf`)) as unknown as Buffer
  const make = (height: number) => {
    const doc = new PDFDocument({ size: [W, height], margin: 0, pdfVersion: '1.7', subset: 'PDF/A-3b', lang: 'de-DE', font: font('Regular') as unknown as string, autoFirstPage: false, info: { Title: o.title, Author: o.author, Creator: 'Neu-Rechnung', Producer: 'Neu-Rechnung (PDFKit)', CreationDate: o.createdAt ?? new Date() } } as PDFKit.PDFDocumentOptions)
    doc.registerFont('R', font('Regular')); doc.registerFont('S', font('SemiBold')); doc.registerFont('B', font('Bold'))
    return doc
  }
  /** Zeichnet und liefert die Höhe. Der erste Durchgang misst nur. */
  const run = (doc: PDFKit.PDFDocument): number => {
    const put = (s: string, q: RollOpt = {}): number => { doc.font(q.f ?? 'R').fontSize(q.size ?? fs).fillColor(q.color ?? '#000000'); const opt = { width: q.width ?? w, align: q.align ?? 'left', lineGap: 0.8, features: ['tnum'] as PDFKit.Mixins.OpenTypeFeatures[] }, h = doc.heightOfString(s, opt); doc.text(s, q.x ?? x0, r.y, opt); return h }
    const r: Roll = {
      doc, y: mm(a4 ? 15 : 4), fs, w, wide,
      line(s, q) { r.y += put(s, q) },
      pair(a, b, q = {}) { const bw = doc.font(q.f ?? 'R').fontSize(q.size ?? fs).widthOfString(b, { features: ['tnum'] }) + 2; const h = put(a, { ...q, width: w - bw - 4 }); put(b, { ...q, x: x0 + w - bw, width: bw, align: 'right' }); r.y += h },
      rule(gap = 4) { r.y += gap; doc.moveTo(x0, r.y).lineTo(x0 + w, r.y).lineWidth(0.6).dash(1.6, { space: 1.4 }).strokeColor('#000000').stroke().undash(); r.y += gap },
      qr(text, size = mm(wide ? 38 : 34)) {
        const m = QRCode.create(text, { errorCorrectionLevel: 'M' }).modules, k = size / m.size, qx = x0 + (w - size) / 2
        for (let i = 0; i < m.size; i++) for (let q = 0; q < m.size; q++) if (m.get(i, q)) doc.rect(qx + q * k, r.y + i * k, k + 0.02, k + 0.02)
        doc.fill('#000000'); r.y += size + 5
      },
      head(c) {
        if (c.logo && /^data:image\/(png|jpeg);base64,/.test(c.logo)) {
          const img = (doc as unknown as { openImage(b: Buffer): { width: number; height: number } }).openImage(Buffer.from(c.logo.split(',')[1], 'base64'))
          const k = Math.min((w * 0.7) / img.width, mm(16) / img.height)
          doc.image(img as unknown as Buffer, x0 + (w - img.width * k) / 2, r.y, { width: img.width * k, height: img.height * k }); r.y += img.height * k + 5
        }
        r.line(c.name, { f: 'B', size: fs + 2.5, align: 'center' }); r.y += 1
        r.line([c.street, `${c.zip ?? ''} ${c.city ?? ''}`.trim()].filter(Boolean).join(', '), { align: 'center' })
        if (c.phone || c.website) r.line([c.phone, c.website].filter(Boolean).join(', '), { align: 'center' })
        r.line([c.vatId && `USt-IdNr. ${c.vatId}`, !c.vatId && c.taxNumber && `Steuernummer ${c.taxNumber}`].filter(Boolean).join(', '), { align: 'center' })
      },
    }
    draw(r)
    return r.y + mm(5)
  }
  const probe = make(20000); probe.on('data', () => undefined); probe.addPage(); const height = run(probe); probe.end()
  const doc = make(a4 ? Math.max(841.89, height) : height), chunks: Buffer[] = []
  doc.on('data', (b: Buffer) => chunks.push(b))
  const done = new Promise<Uint8Array>((ok, bad) => { doc.on('end', () => ok(new Uint8Array(Buffer.concat(chunks)))); doc.on('error', bad) })
  doc.addPage(); run(doc); doc.end()
  return done
}

/** Zahlungsarten mit Rückgeld */
export function rollPays(r: Roll, t: TillMark): void {
  for (const p of t.pays) r.pair(p.name, eur(p.amount), { f: 'S' })
  if (t.given) { r.pair('Gegeben', eur(t.given)); r.pair('Rückgeld', eur(t.change!)) }
}
/** Kartenzahlung: der Kundenbeleg des Geräts oder, wenn es selbst druckt, eine kurze Angabe */
export function rollCard(r: Roll, c: CardNote): void {
  if (!c.slip?.length) { r.y += 1; for (const l of cardRows(c)) r.line(l, { size: r.fs - 1 }); return }
  r.rule()
  rollSlip(r, c.slip)
}
export function rollSlip(r: Roll, lines: SlipLine[]): void {
  for (const l of lines) { const p = l.center ? undefined : slipPair(l.text); if (!l.text) r.y += 4; else if (p) r.pair(...p, { size: r.fs - 0.5 }); else r.line(l.text.replace(/\s{2,}/g, ' '), { size: r.fs - 0.5, ...(l.center ? { align: 'center' } : {}) }) }
}
/** Angaben nach § 6 KassenSichV. Der QR-Code enthält Prüfwert, Signaturzähler und Seriennummer der TSE. */
export function rollTill(r: Roll, t: TillMark): void {
  if (t.test) { r.y += 3; r.line(TEST_NOTE, { f: 'B', align: 'center' }) }
  r.y += 4
  if (t.qr) r.qr(t.qr, mm(r.wide ? 42 : 40))
  for (const l of tillText(t)) r.line(l, { size: r.fs - 1.5, align: 'center', ...(t.outage && l.startsWith('TSE') ? { f: 'B', size: r.fs } : {}) })
}
