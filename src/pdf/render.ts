import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import * as fontkit from 'fontkit'
import PDFDocument from 'pdfkit'
import QRCode from 'qrcode'
import type { Company, DocData, Party } from '../core/types.ts'
import { computeTotals, dec, lineGross, m2, r2 } from '../core/calc.ts'
import { DOC_TYPES } from '../core/doctypes.ts'
import { fmtDate, fmtEur, fmtNum } from '../core/format.ts'
import { formatIban } from '../core/ids.ts'
import { taxOf } from '../core/tax.ts'
import { unitLabel } from '../core/units.ts'
import { giroForDocument, giroPayload } from '../einvoice/girocode.ts'
import { laborNote } from '../core/labor.ts'
import { cardRows } from '../core/card.ts'
import { TEST_NOTE, tillText } from '../core/till.ts'
import { RETENTION_NOTE, termsText } from '../einvoice/model.ts'
import type { Block, Template } from './template.ts'

/** Im Druckbild steht ein echtes Minuszeichen */
const eur = (v: string) => fmtEur(v).replace('-', '\u2212')
const num = (v: string, min?: number, max?: number) => fmtNum(v, min, max).replace('-', '\u2212')
const mm = (v: number) => v * 2.834645669
const W = 595.28, H = 841.89

export interface DunningInfo { level: number; title: string; items: { number: string; date: string; dueDate: string; gross: string; paid: string; open: string }[]; interest: string; fee: string; total: string; newDue: string; text: string }
export interface RenderInput {
  data: DocData; company: Company; number: string; template: Template; fontsDir: string
  draft?: boolean; xml?: string; dunning?: DunningInfo; createdAt?: Date
}

const FX = (level: string, file: string) => `
<rdf:Description rdf:about="" xmlns:fx="urn:factur-x:pdfa:CrossIndustryDocument:invoice:1p0#"><fx:DocumentType>INVOICE</fx:DocumentType><fx:DocumentFileName>${file}</fx:DocumentFileName><fx:Version>1.0</fx:Version><fx:ConformanceLevel>${level}</fx:ConformanceLevel></rdf:Description>
<rdf:Description rdf:about="" xmlns:pdfaExtension="http://www.aiim.org/pdfa/ns/extension/" xmlns:pdfaSchema="http://www.aiim.org/pdfa/ns/schema#" xmlns:pdfaProperty="http://www.aiim.org/pdfa/ns/property#"><pdfaExtension:schemas><rdf:Bag><rdf:li rdf:parseType="Resource"><pdfaSchema:schema>Factur-X PDFA Extension Schema</pdfaSchema:schema><pdfaSchema:namespaceURI>urn:factur-x:pdfa:CrossIndustryDocument:invoice:1p0#</pdfaSchema:namespaceURI><pdfaSchema:prefix>fx</pdfaSchema:prefix><pdfaSchema:property><rdf:Seq>${
  [['DocumentFileName', 'The name of the embedded XML document'], ['DocumentType', 'The type of the hybrid document in capital letters, e.g. INVOICE or ORDER'], ['Version', 'The actual version of the standard applying to the embedded XML document'], ['ConformanceLevel', 'The conformance level of the embedded XML document']]
    .map(([n, d]) => `<rdf:li rdf:parseType="Resource"><pdfaProperty:name>${n}</pdfaProperty:name><pdfaProperty:valueType>Text</pdfaProperty:valueType><pdfaProperty:category>external</pdfaProperty:category><pdfaProperty:description>${d}</pdfaProperty:description></rdf:li>`).join('')
}</rdf:Seq></pdfaSchema:property></rdf:li></rdf:Bag></pdfaExtension:schemas></rdf:Description>`

const mix = (hex: string, t: number) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * (1 - t) + 255 * t).toString(16).padStart(2, '0')).join('')
const onAccent = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.4 ? '#1a1d21' : '#ffffff'
}

// Schriften bleiben geöffnet, das halbiert die Zeit für jede weitere Vorschau.
const fonts = new Map<string, unknown>()
export const fontFile = (path: string): unknown => { let f = fonts.get(path); if (!f) fonts.set(path, f = fontkit.create(readFileSync(path))); return f }

/** Zeichnet einen Beleg als PDF/A-3b, bei ZUGFeRD mit eingebettetem XML. */
export async function renderPdf(inp: RenderInput): Promise<Uint8Array> {
  const { data: d, company: c, template: t, number, dunning } = inp
  const type = DOC_TYPES[d.kind], delivery = d.kind === 'delivery' && !dunning
  const tot = computeTotals(d), gross = d.prices === 'gross'
  const bi = d.language === 'de-tr'
  const L = (de: string, tr: string) => (bi ? `${de} / ${tr}` : de)
  const fdir = join(inp.fontsDir, t.font)
  const title = dunning ? dunning.title : L(type.titleDe, type.titleTr)
  const doc = new PDFDocument({
    size: 'A4', margin: 0, bufferPages: true, pdfVersion: '1.7', subset: 'PDF/A-3b', lang: 'de-DE', font: fontFile(join(fdir, 'Regular.ttf')) as unknown as string, autoFirstPage: false,
    info: { Title: `${title} ${number}`.trim(), Author: c.name, Creator: 'Neu-Rechnung', Producer: 'Neu-Rechnung (PDFKit)', CreationDate: inp.createdAt ?? new Date() },
  } as PDFKit.PDFDocumentOptions)
  const chunks: Buffer[] = []
  doc.on('data', (b: Buffer) => chunks.push(b))
  const finished = new Promise<Uint8Array>((ok, bad) => { doc.on('end', () => ok(new Uint8Array(Buffer.concat(chunks)))); doc.on('error', bad) })
  for (const [k, file] of [['R', 'Regular'], ['S', 'SemiBold'], ['B', 'Bold']]) doc.registerFont(k, fontFile(join(fdir, `${file}.ttf`)) as unknown as Buffer)

  const fs = t.fontSize, ink = t.textColor, acc = t.accent, muted = mix(ink, 0.4), hair = mix(ink, 0.82)
  const left = mm(25), right = W - mm(20), width = right - left
  const footerCols = t.footer.enabled ? t.footer.columns : []
  const footerTop = H - mm(footerCols.length || t.footer.text ? 31 : 16)
  const limit = footerTop - mm(3)
  const lay = t.layout
  let y = 0

  type Opt = { font?: 'R' | 'S' | 'B'; size?: number; color?: string; width?: number; align?: 'left' | 'right' | 'center'; num?: boolean; gap?: number; track?: number }
  const text = (s: string, x: number, yy: number, o: Opt = {}): number => {
    doc.font(o.font ?? 'R').fontSize(o.size ?? fs).fillColor(o.color ?? ink)
    const opt = { width: o.width, align: o.align, lineGap: o.gap ?? 1.2, characterSpacing: o.track, ...(o.num ? { features: ['tnum'] as PDFKit.Mixins.OpenTypeFeatures[] } : {}) }
    const h = doc.heightOfString(s, opt)
    doc.text(s, x, yy, opt)
    return h
  }
  const height = (s: string, w: number, o: Opt = {}) => doc.font(o.font ?? 'R').fontSize(o.size ?? fs).heightOfString(s, { width: w, lineGap: o.gap ?? 1.2 })
  const rule = (x1: number, yy: number, x2: number, color = hair, w = 0.6) => { doc.moveTo(x1, yy).lineTo(x2, yy).lineWidth(w).strokeColor(color).stroke() }
  const fit = (s: string, w: number, o: Opt): Opt => { let size = o.size ?? fs; while (size > 6 && doc.font(o.font ?? 'R').fontSize(size).widthOfString(s) > w) size -= 0.5; return { ...o, size } }

  const background = () => {
    if (t.letterhead) doc.image(Buffer.from(t.letterhead.split(',')[1], 'base64'), 0, 0, { width: W, height: H })
    if (lay === 'modern') doc.rect(0, 0, W, mm(3.5)).fill(acc)
    if (lay === 'craft') doc.rect(0, 0, mm(6), H).fill(acc)
    // Zuerst gezeichnet, damit der Vermerk hinter dem Text liegt.
    if (inp.draft) { doc.save(); doc.rotate(-38, { origin: [W / 2, H / 2] }); text('ENTWURF', 0, H / 2 + 20, { font: 'B', size: 92, color: '#f0f2f3', width: W, align: 'center' }); doc.restore() }
  }
  const newPage = () => {
    doc.addPage({ size: 'A4', margin: 0 })
    background()
    y = mm(18)
    text(`${title} ${number}`, left, y, { size: fs - 1, color: muted })
    y += mm(9)
  }
  const space = (h: number) => { if (y + h > limit) { newPage(); return true } return false }

  // ---------- Seite 1: Kopf ----------
  doc.addPage({ size: 'A4', margin: 0 })
  background()
  const compact = lay === 'compact'
  const headTop = mm(compact ? 9 : 13)
  const logo = t.logo.data ?? (t.logo.useCompany ? c.logo : undefined)
  const showHead = t.showCompanyHeader && !t.letterhead
  let logoOnRight = false
  if (logo && /^data:image\/(png|jpeg);base64,/.test(logo)) {
    const img = (doc as unknown as { openImage(b: Buffer): { width: number; height: number } }).openImage(Buffer.from(logo.split(',')[1], 'base64'))
    let h = mm(Math.min(t.logo.height, compact ? 15 : 26)), w = (img.width / img.height) * h
    if (w > mm(75)) { h *= mm(75) / w; w = mm(75) }
    const x = t.logo.position === 'left' ? left : t.logo.position === 'center' ? (W - w) / 2 : right - w
    doc.image(img as unknown as Buffer, x, headTop, { width: w, height: h })
    logoOnRight = t.logo.position === 'right'
  }
  if (showHead && !(logo && t.logo.position === 'center')) {
    const align = !logo ? (lay === 'classic' ? 'right' : 'left') : logoOnRight ? 'left' : 'right'
    const size = { classic: 13, modern: 13, minimal: 10, craft: 17, compact: 12 }[lay]
    const hw = logo ? width - mm(78) : width
    const x = align === 'left' ? left : right - hw
    const o = fit(c.name, hw, { font: lay === 'minimal' ? 'S' : 'B', size, color: lay === 'minimal' ? ink : acc })
    const h = text(c.name, x, headTop, { ...o, width: hw, align })
    text([[c.street, `${c.zip ?? ''} ${c.city ?? ''}`.trim()], [c.phone, c.email]].map((r) => r.filter(Boolean).join('  ·  ')).filter(Boolean).join('\n'), x, headTop + h + 1, { size: 7.5, color: muted, width: hw, align })
  }
  if (compact) rule(left, mm(26), right, acc, 1)

  // ---------- Anschriftfeld (DIN 5008 Form B, kompakt Form A) ----------
  const addrTop = mm(compact ? 30 : 45)
  const p = d.partner
  text([c.name, c.street, `${c.zip ?? ''} ${c.city ?? ''}`.trim()].filter(Boolean).join(' · '), left, addrTop + mm(6), fit([c.name, c.street, `${c.zip ?? ''} ${c.city ?? ''}`.trim()].filter(Boolean).join(' · '), mm(80), { size: 6.8, color: muted }))
  const addrLines = (a: Party) => [a.name, a.contactName, a.street, a.street2, `${a.zip ?? ''} ${a.city ?? ''}`.trim(), a.country && a.country !== 'DE' ? countryName(a.country) : ''].filter(Boolean) as string[]
  let ay = addrTop + mm(11)
  // Ein Lieferschein geht dorthin, wo die Ware ankommt.
  const to = delivery && d.deliverTo?.name && d.deliverTo.city ? d.deliverTo : p
  for (const [i, l] of addrLines(to).entries()) ay += text(l, left, ay, { width: mm(82), size: fs + 0.5, font: i === 0 ? 'S' : 'R' })

  // ---------- Angaben ----------
  const own = d.kind === 'self_billing'
  const dates = d.periodStart && d.periodEnd && d.periodStart !== d.periodEnd ? `${fmtDate(d.periodStart)} – ${fmtDate(d.periodEnd)}` : fmtDate(d.periodStart ?? d.serviceDate)
  const showVat = p.vatId && d.lines.some((l) => taxOf(l.taxCase).category !== 'S')
  // Vorgänger in der Belegkette. Bei einer Sammelrechnung stehen viele Lieferscheine nur in den Zeilen.
  const chain = (k: 'quote' | 'order' | 'delivery', de: string, tr: string): [string, string | undefined] => { const r = (d.refs ?? []).filter((x) => x.kind === k); return [L(de, tr), r.length && r.length < 3 ? r.map((x) => x.number).join(', ') : undefined] }
  const infoRows = (dunning ? [
    [L('Nummer', 'No'), number], [L('Datum', 'Tarih'), fmtDate(d.date)], [L('Zahlbar bis', 'Son ödeme'), fmtDate(dunning.newDue)], [L('Kundennummer', 'Müşteri no'), p.customerNo],
  ] : [
    [d.kind === 'quote' ? L('Angebotsnummer', 'Teklif no') : ['proforma', 'order', 'delivery'].includes(d.kind) ? L('Nummer', 'No') : own ? L('Gutschriftnummer', 'Gutschrift no') : L('Rechnungsnummer', 'Fatura no'), inp.draft ? 'ENTWURF' : number],
    [L('Datum', 'Tarih'), fmtDate(d.date)],
    [delivery ? L('Lieferdatum', 'Teslim tarihi') : d.kind === 'order' ? L('Liefertermin', 'Teslim tarihi') : d.periodStart && d.periodStart !== d.periodEnd ? L('Leistungszeitraum', 'Hizmet dönemi') : L('Leistungsdatum', 'Hizmet tarihi'), dates || (type.isInvoice ? 'noch nicht erbracht' : '')],
    [d.kind === 'quote' ? L('Gültig bis', 'Geçerlilik') : L('Fällig am', 'Vade'), fmtDate(d.kind === 'quote' ? d.validUntil : dec(tot.payable).gt(0) && d.kind !== 'credit_note' ? d.dueDate : undefined)],
    [L('Kundennummer', 'Müşteri no'), p.customerNo], [L('Ihre Referenz', 'Referansınız'), p.leitwegId || d.buyerReference], [L('Bestellnummer', 'Sipariş no'), d.orderRef],
    chain('quote', 'Angebot', 'Teklif'), chain('order', 'Auftrag', 'Sipariş onayı'), chain('delivery', 'Lieferschein', 'İrsaliye'),
    [L('Vertrag', 'Sözleşme'), d.contractRef], [L('Projekt', 'Proje'), d.projectRef], [L('Ihre USt-IdNr.', 'KDV no'), showVat || own ? p.vatId : undefined],
    [own ? L('Steuernr. Leistender', 'Vergi no') : '', own && !p.vatId ? p.taxNumber : undefined], [L('Ansprechpartner', 'İlgili kişi'), c.contactName],
  ]).filter((r): r is [string, string] => Boolean(r[0] && r[1]))
  let iy = addrTop + mm(5)
  if (t.info === 'right') {
    const ix = mm(118), iw = right - ix, lw = bi ? iw * 0.56 : iw * 0.45
    for (const [k, v] of infoRows) {
      const h1 = height(k, lw, { size: fs - 1 }), h2 = height(v, iw - lw, { size: fs - 0.5, font: 'S' })
      text(k, ix, iy + 0.5, { size: fs - 1, color: muted, width: lw }); text(v, ix + lw, iy, { size: fs - 0.5, font: 'S', width: iw - lw, align: 'right' })
      iy += Math.max(h1, h2) + 1.8
    }
  }
  y = Math.max(ay, t.info === 'right' ? iy : 0, addrTop + mm(compact ? 38 : 45)) + mm(compact ? 5 : 8)

  // ---------- Titel ----------
  const titleSize = { classic: 15, modern: 21, minimal: 13, craft: 18, compact: 14 }[lay]
  const heading = dunning ? title : inp.draft ? title : `${title} ${number}`
  y += text(heading, left, y, { ...fit(heading, width - 2, { font: lay === 'minimal' ? 'S' : 'B', size: titleSize, color: lay === 'classic' || lay === 'minimal' ? ink : acc }), width })
  if (d.preceding?.length && !dunning) y += text(`${L('Bezug', 'İlgili fatura')}: ${d.preceding.map((r) => `${r.number}${r.date ? ` vom ${fmtDate(r.date)}` : ''}`).join(', ')}`, left, y + 1, { color: muted, width }) + 1
  if (!delivery && !dunning && d.deliverTo?.name && d.deliverTo.city) y += text(`${L('Lieferadresse', 'Teslimat adresi')}: ${addrLines(d.deliverTo).join(', ')}`, left, y + 1, { color: muted, width }) + 1
  y += mm(3)
  if (t.info === 'row') {
    const cols = 4, cw = width / cols
    for (let i = 0; i < infoRows.length; i += cols) {
      const row = infoRows.slice(i, i + cols)
      const hh = Math.max(...row.map(([k, v]) => height(k, cw - 6, { size: fs - 2 }) + height(v, cw - 6, { size: fs, font: 'S' })))
      rule(left, y, right)
      row.forEach(([k, v], j) => { const h = text(k, left + j * cw, y + 4, { size: fs - 2, color: muted, width: cw - 6 }); text(v, left + j * cw, y + 4 + h, { font: 'S', width: cw - 6 }) })
      y += hh + 9
    }
    y += mm(2)
  }

  const paragraph = (s?: string, o: Opt = {}) => {
    if (!s?.trim()) return
    for (const part of s.trim().split(/\n/)) { const h = height(part || ' ', width, o); space(h); text(part || ' ', left, y, { width, ...o }); y += h }
    y += mm(2.5)
  }

  // ---------- Tabelle ----------
  interface Col { key: string; label: string; w: number; align: 'left' | 'right' }
  const table = (cols: Col[], rows: { cells: Record<string, string>; sub?: string }[]) => {
    const pad = 4.5, vp = compact ? 3 : 4.5
    const filled = t.table === 'striped' || t.table === 'grid'
    // Spaltenbreiten richten sich nach dem Inhalt, die Beschreibung bekommt den Rest.
    const flex = cols.find((k) => k.w === 0)!
    for (const k of cols) if (k !== flex) {
      doc.font('S').fontSize(fs - 1.2)
      const head = Math.max(...k.label.split(/(?<=\/) /).map((s) => doc.widthOfString(s)))
      doc.font('R').fontSize(fs)
      const body = Math.max(0, ...rows.map((r) => doc.widthOfString(r.cells[k.key] || '', k.align === 'right' ? { features: ['tnum'] } : {})))
      k.w = Math.min(Math.max(head, body) + 2 * pad + 2, mm(45))
    }
    flex.w = width - cols.reduce((s, k) => s + (k === flex ? 0 : k.w), 0)
    const header = () => {
      const hh = Math.max(...cols.map((k) => height(k.label, k.w - 2 * pad, { size: fs - 1.2, font: 'S' }))) + 2 * vp
      if (filled) doc.rect(left, y, width, hh).fill(acc)
      let x = left
      for (const k of cols) { text(k.label, x + pad, y + vp, { size: fs - 1.2, font: 'S', width: k.w - 2 * pad, align: k.align, color: filled ? onAccent(acc) : t.table === 'clean' ? muted : ink }); x += k.w }
      y += hh
      if (!filled) rule(left, y, right, t.table === 'clean' ? ink : acc, t.table === 'clean' ? 0.8 : 1.2)
    }
    if (y + mm(22) > limit) newPage()
    header()
    rows.forEach((r, i) => {
      const main = Math.max(...cols.map((k) => height(r.cells[k.key] || ' ', k.w - 2 * pad, { font: k.key === 'name' ? 'S' : 'R' })))
      const subH = r.sub ? height(r.sub, flex.w - 2 * pad, { size: fs - 1 }) + 1 : 0
      const h = Math.max(main, height(r.cells.name || ' ', flex.w - 2 * pad, { font: 'S' }) + subH) + 2 * vp
      if (y + Math.min(h, limit - mm(40)) > limit) { newPage(); header() }
      if (t.table === 'striped' && i % 2) doc.rect(left, y, width, h).fill(mix(acc, 0.93))
      let x = left
      for (const k of cols) {
        const hh = text(r.cells[k.key] || '', x + pad, y + vp, { width: k.w - 2 * pad, align: k.align, font: k.key === 'name' ? 'S' : 'R', num: k.align === 'right' })
        if (k.key === 'name' && r.sub) text(r.sub, x + pad, y + vp + hh + 1, { width: k.w - 2 * pad, size: fs - 1, color: muted })
        x += k.w
      }
      if (t.table === 'grid') { doc.lineWidth(0.5).strokeColor(hair).rect(left, y, width, h).stroke(); let gx = left; for (const k of cols.slice(0, -1)) { gx += k.w; doc.moveTo(gx, y).lineTo(gx, y + h).stroke() } }
      y += h
      if (t.table === 'lines' || t.table === 'clean') rule(left, y, right)
    })
    y += mm(3)
  }

  const taxCases = [...new Set(d.lines.map((l) => l.taxCase))]
  const showTax = !delivery && (t.columns.tax || new Set(d.lines.map((l) => taxOf(l.taxCase).rate)).size > 1)
  const showDisc = !delivery && (t.columns.discount || d.lines.some((l) => dec(l.discountPct).gt(0)))
  const OPTIONAL = { optional: L('Wahlposition, nicht in der Summe enthalten', 'İsteğe bağlı, toplama dahil değil'), alternative: L('Alternativposition, nicht in der Summe enthalten', 'Alternatif, toplama dahil değil') }
  const nw = bi ? 1.12 : 1

  const blocks: Record<Block, () => void> = {
    intro: () => {
      if (dunning) { paragraph(dunning.text); return }
      if (d.kind === 'proforma') paragraph('Dies ist keine Rechnung im Sinne des § 14 UStG und berechtigt nicht zum Vorsteuerabzug.', { font: 'S' })
      if (d.reason) paragraph(`${L('Grund', 'Gerekçe')}: ${d.reason}`)
      paragraph(d.intro || t.intro)
    },
    table: () => {
      if (dunning) {
        table([{ key: 'name', label: L('Rechnung', 'Fatura'), w: 0, align: 'left' }, { key: 'date', label: L('Datum', 'Tarih'), w: mm(24), align: 'left' }, { key: 'due', label: L('Fällig', 'Vade'), w: mm(24), align: 'left' }, { key: 'gross', label: L('Betrag', 'Tutar'), w: mm(27), align: 'right' }, { key: 'paid', label: L('Bezahlt', 'Ödenen'), w: mm(27), align: 'right' }, { key: 'open', label: L('Offen', 'Kalan'), w: mm(27), align: 'right' }],
          dunning.items.map((i) => ({ cells: { name: i.number, date: fmtDate(i.date), due: fmtDate(i.dueDate), gross: eur(i.gross), paid: eur(i.paid), open: eur(i.open) } })))
        return
      }
      const cols: Col[] = []
      if (t.columns.pos) cols.push({ key: 'pos', label: 'Pos.', w: mm(10), align: 'left' })
      if (t.columns.articleNo && d.lines.some((l) => l.articleNo)) cols.push({ key: 'art', label: L('Art.-Nr.', 'Ürün no'), w: mm(20), align: 'left' })
      cols.push({ key: 'name', label: L('Beschreibung', 'Açıklama'), w: 0, align: 'left' })
      cols.push({ key: 'qty', label: L('Menge', 'Miktar'), w: mm(18 * nw), align: 'right' })
      if (t.columns.unit) cols.push({ key: 'unit', label: L('Einheit', 'Birim'), w: mm(17 * nw), align: 'left' })
      if (!delivery) cols.push({ key: 'price', label: gross ? L('Preis brutto', 'Brüt fiyat') : L('Einzelpreis', 'Birim fiyat'), w: mm(24), align: 'right' })
      if (showDisc) cols.push({ key: 'disc', label: L('Rabatt', 'İsk.'), w: mm(15), align: 'right' })
      if (showTax) cols.push({ key: 'tax', label: L('USt.', 'KDV'), w: mm(13), align: 'right' })
      if (!delivery) cols.push({ key: 'net', label: gross ? L('Brutto', 'Brüt') : L('Netto', 'Net'), w: mm(25), align: 'right' })
      table(cols, d.lines.map((l, i) => ({
        cells: { pos: String(i + 1), art: l.articleNo ?? '', name: l.name, qty: num(l.qty, 0, 4) + (t.columns.unit ? '' : ` ${unitLabel(l.unit)}`), unit: unitLabel(l.unit), price: gross ? num(m2(r2(lineGross(l)))) : num(l.unitPrice, 2, 6), disc: dec(l.discountPct).gt(0) ? `${num(l.discountPct!, 0, 2)} %` : '', tax: `${taxOf(l.taxCase).rate} %`, net: ((v: string) => (l.optional ? `(${num(v)})` : num(v)))(gross ? tot.lines[i].gross! : tot.lines[i].net) },
        sub: [l.optional && OPTIONAL[l.optional], l.description, [l.deliveryNote && `Lieferschein ${l.deliveryNote}`, l.periodStart && `${fmtDate(l.periodStart)}${l.periodEnd && l.periodEnd !== l.periodStart ? ` – ${fmtDate(l.periodEnd)}` : ''}`].filter(Boolean).join(', ')].filter(Boolean).join('\n') || undefined,
      })))
    },
    totals: () => {
      if (delivery) return
      const rows: [string, string, boolean?][] = []
      if (dunning) {
        rows.push([L('Offene Beträge', 'Açık tutar'), eur(dunning.items.reduce((s, i) => s.plus(i.open), dec('0')).toFixed(2))])
        if (dec(dunning.interest).gt(0)) rows.push([L('Verzugszinsen', 'Gecikme faizi'), eur(dunning.interest)])
        if (dec(dunning.fee).gt(0)) rows.push([L('Mahnkosten', 'İhtar masrafı'), eur(dunning.fee)])
        rows.push([L('Zu zahlen', 'Ödenecek'), eur(dunning.total), true])
      } else {
        const disc = !dec(tot.docDiscount).eq(0), ship = !dec(tot.shipping).eq(0)
        if (disc || ship) rows.push([L('Zwischensumme', 'Ara toplam'), eur(tot.shown?.lines ?? tot.lineNet)])
        if (disc) rows.push([`${L('Rabatt', 'İskonto')} ${num(d.docDiscountPct!, 0, 2)} %`, eur(dec(tot.shown?.docDiscount ?? tot.docDiscount).neg().toFixed(2))])
        if (ship) rows.push([L('Versandkosten', 'Kargo'), eur(tot.shown?.shipping ?? tot.shipping)])
        // Bei Endpreisen steht die Summe zuerst und die enthaltene Steuer darunter, sonst andersherum.
        const taxes: typeof rows = [[L('Nettobetrag', 'Net tutar'), eur(tot.net)], ...tot.groups.filter((g) => ['S', 'Z'].includes(g.category)).map((g): [string, string] => [`${gross ? L('enthaltene USt.', 'dahil KDV') : L('USt.', 'KDV')} ${g.rate} % ${tot.groups.length > 1 ? `auf ${eur(g.basis)}` : ''}`.trim(), eur(g.tax)])]
        if (!gross) rows.push(...taxes)
        rows.push([d.kind === 'quote' ? L('Angebotssumme', 'Teklif toplamı') : d.kind === 'order' ? L('Auftragssumme', 'Sipariş toplamı') : L('Gesamtbetrag', 'Genel toplam'), eur(tot.gross), true])
        if (gross) rows.push(...taxes)
      }
      const w = mm(bi ? 92 : 82), x = right - w, lh = fs + (compact ? 5 : 6.5), bigH = lh + 6
      space((rows.length - 1) * lh + bigH + 6)
      for (const [k, v, big] of rows) {
        if (big) {
          y += 2
          if (t.totalsBox) doc.rect(x, y, w, bigH).fill(acc); else rule(x, y, right, lay === 'minimal' ? ink : acc, 1.2)
          const col = t.totalsBox ? onAccent(acc) : ink
          text(k, x + 5, y + 6, { font: 'B', size: fs + 1, color: col, width: w * 0.6 }); text(v, x, y + 6, { font: 'B', size: fs + 1.5, color: col, width: w - 5, align: 'right', num: true })
          y += bigH
        } else { text(k, x + 5, y + 2, { color: muted, width: w * 0.66 }); text(v, x, y + 2, { width: w - 5, align: 'right', num: true }); y += lh }
      }
      y += mm(4)
    },
    notes: () => {
      if (dunning || delivery) return
      const notes = [...new Set(taxCases.flatMap((k) => { const de = k === 'E4' && d.exemptionText ? d.exemptionText : taxOf(k).noteDe; return de ? [bi && taxOf(k).noteTr ? `${de} / ${taxOf(k).noteTr}` : de] : [] }))]
      for (const n of notes) paragraph(n, { font: 'S' })
      if (d.retentionNotice) paragraph(RETENTION_NOTE)
      const labor = laborNote(d)
      if (labor) paragraph(labor)
    },
    payment: () => {
      if (d.kind === 'quote' || d.kind === 'order') return
      if (delivery) {
        // Empfangsbestätigung zum Unterschreiben
        space(mm(24)); y += mm(15)
        for (const [k, x, w] of [[L('Ort, Datum', 'Yer, tarih'), left, mm(60)], [L('Ware vollständig erhalten, Unterschrift', 'Mal eksiksiz alındı, imza'), left + mm(70), width - mm(70)]] as const) { rule(x, y, x + w, muted); text(k, x, y + 3, { size: fs - 1.5, color: muted, width: w }) }
        y += mm(9)
        return
      }
      const payable = dunning ? dunning.total : tot.payable
      const giro = !t.giro.enabled ? null : dunning
        ? giroPayload({ name: c.accountHolder || c.name, iban: c.iban ?? '', bic: c.bic, amount: payable, text: dunning.items.map((i) => i.number).join(' ') })
        : inp.draft ? giroForDocument(d, c, 'ENTWURF', payable) : giroForDocument(d, c, number, payable)
      const qr = giro ? mm(t.giro.size) : 0
      const lines: string[] = []
      if (!dunning) lines.push(termsText(d, payable))
      if (!dunning && d.skonto?.days && dec(d.skonto.percent).gt(0) && dec(payable).gt(0)) {
        const cut = dec(payable).times(dec(d.skonto.percent)).div(100).round(2)
        lines.push(`Bei Zahlung innerhalb von ${d.skonto.days} Tagen gewähren wir ${num(d.skonto.percent, 0, 2)} % Skonto (${eur(cut.toFixed(2))}), Zahlbetrag ${eur(dec(payable).minus(cut).toFixed(2))}.`)
      }
      const bank = t.showBankBox && d.payment === 'transfer' && !own && c.iban && dec(payable).gt(0) && d.kind !== 'credit_note'
        ? [[L('Kontoinhaber', 'Hesap sahibi'), c.accountHolder || c.name], ['IBAN', formatIban(c.iban)], [c.bankName ? 'BIC, Bank' : 'BIC', [c.bic, c.bankName].filter(Boolean).join(', ')], [L('Verwendungszweck', 'Açıklama'), dunning ? dunning.items.map((i) => i.number).join(', ') : inp.draft ? '–' : number]].filter((r): r is [string, string] => Boolean(r[1])) : []
      const tw = width - (qr ? qr + mm(34) : 0), k0 = mm(bi ? 46 : 32)
      const hText = lines.reduce((s, l) => s + height(l, tw) + 3, 0) + bank.reduce((s, r) => s + height(r[1], tw - k0) + 1.5, 0) + (bank.length ? 6 : 0)
      const h = Math.max(hText, qr ? qr + 4 : 0)
      if (!h) return
      space(h + 4)
      const top = y, tx0 = qr && t.giro.position === 'left' ? left + qr + mm(34) : left
      let ty = top
      for (const l of lines) ty += text(l, tx0, ty, { width: tw }) + 3
      if (bank.length) ty += 4
      for (const [k, v] of bank) { text(k, tx0, ty, { color: muted, width: k0 }); ty += text(v, tx0 + k0, ty, { font: 'S', width: tw - k0, num: true }) + 1.5 }
      if (giro) {
        const m = QRCode.create(giro, { errorCorrectionLevel: 'M' }).modules, n = m.size, s = qr / n
        const qx = t.giro.position === 'left' ? left : right - qr
        doc.rect(qx - 4, top - 4, qr + 8, qr + 8).fill('#ffffff')
        for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) { if (!m.get(r, k)) continue; let e = k; while (e + 1 < n && m.get(r, e + 1)) e++; doc.rect(qx + k * s, top + r * s, (e - k + 1) * s, s + 0.05); k = e }
        doc.fill('#000000')
        const cx = t.giro.position === 'left' ? qx + qr + 7 : qx - mm(31), cw = mm(29)
        const h1 = text('GiroCode', cx, top + qr * 0.28, { font: 'S', width: cw, align: t.giro.position === 'left' ? 'left' : 'right' })
        text(bi ? 'Mit der Banking-App scannen und bezahlen / Banka uygulamasıyla okutup ödeyin' : 'Mit der Banking-App scannen und bezahlen', cx, top + qr * 0.28 + h1, { size: 7, color: muted, width: cw, align: t.giro.position === 'left' ? 'left' : 'right' })
      }
      y = top + h + mm(5)
    },
    closing: () => { if (!dunning) paragraph(d.closing || t.closing) },
  }
  for (const b of t.blocks) blocks[b]()
  // Kassenangaben sind Pflicht (§ 6 KassenSichV) und stehen deshalb unabhängig von der Vorlage auf dem Beleg.
  if (d.card && !dunning) {
    const rows = d.card.slip?.length ? d.card.slip.map((l) => l.text.replace(/\s{2,}/g, '  ')).filter(Boolean) : cardRows(d.card)
    space(rows.length * 11 + 8)
    let ty = y + 4
    for (const l of rows) ty += text(l, left, ty, { size: fs - 1, width, num: true }) + 1.5
    y = ty + mm(2)
  }
  if (d.till && !dunning) {
    const k = d.till, size = k.qr ? mm(34) : 0, tx = left + (size ? size + mm(5) : 0), tw = width - (tx - left), rows = [...k.pays.map((p) => `${p.name} ${eur(p.amount)}`), ...(k.given ? [`Gegeben ${eur(k.given)}, Rückgeld ${eur(k.change!)}`] : []), ...tillText(k)]
    space(Math.max(size, rows.length * 12) + (k.test ? 18 : 4) + 8)
    let ty = y + 4
    if (k.test) ty += text(TEST_NOTE, tx, ty, { font: 'B', width: tw }) + 3
    for (const l of rows) ty += text(l, tx, ty, { size: fs - 1, width: tw, num: true }) + 1.5
    if (k.qr) {
      const m = QRCode.create(k.qr, { errorCorrectionLevel: 'M' }).modules, s = size / m.size
      for (let i = 0; i < m.size; i++) for (let q = 0; q < m.size; q++) if (m.get(i, q)) doc.rect(left + q * s, y + 4 + i * s, s + 0.02, s + 0.02)
      doc.fill('#000000')
    }
    y = Math.max(ty, y + 4 + size) + mm(4)
  }

  // ---------- Fuß und Falzmarken auf allen Seiten ----------
  const range = doc.bufferedPageRange()
  const defs: Record<string, string[]> = {
    address: [c.name, c.street, `${c.zip ?? ''} ${c.city ?? ''}`.trim(), c.website].filter(Boolean) as string[],
    contact: [c.contactName, c.phone && `Tel. ${c.phone}`, c.email].filter(Boolean) as string[],
    bank: [c.bankName, c.iban && `IBAN ${formatIban(c.iban)}`, c.bic && `BIC ${c.bic}`].filter(Boolean) as string[],
    legal: [c.registerCourt, c.registerId, c.managers && `Geschäftsführung: ${c.managers}`, c.taxNumber && `Steuernr. ${c.taxNumber}`, c.vatId && `USt-IdNr. ${c.vatId}`].filter(Boolean) as string[],
  }
  for (let i = 0; i < range.count; i++) {
    doc.switchToPage(range.start + i)
    if (footerCols.length || t.footer.text) {
      rule(left, footerTop, right, lay === 'minimal' ? hair : acc, 0.7)
      let fy = footerTop + 6
      if (t.footer.text) fy += text(t.footer.text, left, fy, { size: 7, color: muted, width }) + 2
      const used = footerCols.filter((k) => defs[k].length)
      const weights = used.map((k) => (k === 'bank' ? 1.3 : k === 'legal' ? 1.2 : 1)), sum = weights.reduce((a, b) => a + b, 0)
      let x = left
      used.forEach((k, j) => { const cw = (width * weights[j]) / sum - 6; let cy = fy; for (const l of defs[k]) cy += text(l, x, cy, { ...fit(l, cw, { size: 7, color: muted }), width: cw, gap: 0.6 }); x += cw + 6 })
    }
    if (t.pageNumbers && (range.count > 1 || !compact)) text(`Seite ${i + 1} von ${range.count}`, left, H - mm(8), { size: 7, color: muted, width, align: 'right' })
    if (t.foldMarks && i === 0) for (const f of [105, 148.5, 210]) { const x = lay === 'craft' ? mm(7) : mm(4); doc.moveTo(x, mm(f)).lineTo(x + mm(f === 148.5 ? 5 : 3), mm(f)).lineWidth(0.4).strokeColor(muted).stroke() }
  }

  if (inp.xml) {
    doc.file(Buffer.from(inp.xml, 'utf8'), { name: 'factur-x.xml', type: 'text/xml', description: 'ZUGFeRD/Factur-X Rechnungsdaten', relationship: 'Alternative', creationDate: inp.createdAt ?? new Date(), modifiedDate: inp.createdAt ?? new Date() } as unknown as PDFKit.Mixins.PDFAttachmentOptions)
    ;(doc as unknown as { appendXML(x: string): void }).appendXML(FX('EN 16931', 'factur-x.xml'))
  }
  doc.end()
  return finished
}

const names = new Intl.DisplayNames(['de'], { type: 'region' })
export const countryName = (code: string): string => { try { return (names.of(code) ?? code).toUpperCase() } catch { return code } }
