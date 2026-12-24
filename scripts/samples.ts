// Erzeugt Muster-PDFs aller Vorlagen, liest den GiroCode zurück und legt PNG-Vorschauen ab. Aufruf: node scripts/samples.ts <Zielordner>
import { mkdirSync, writeFileSync } from 'node:fs'
import { createCanvas } from '@napi-rs/canvas'
import jsqrModule from 'jsqr'
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'
import { computeTotals } from '../src/core/calc.ts'
import type { DocData } from '../src/core/types.ts'
import { writeCii } from '../src/einvoice/cii.ts'
import { giroForDocument } from '../src/einvoice/girocode.ts'
import { toSemantic } from '../src/einvoice/model.ts'
import { renderPdf } from '../src/pdf/render.ts'
import { BUILTIN_TEMPLATES } from '../src/pdf/template.ts'
import { company, doc, kindSamples, line } from '../tests/helpers.ts'

const jsQR = (jsqrModule as unknown as { default?: typeof jsqrModule }).default ?? jsqrModule
const out = process.argv[2]; mkdirSync(out, { recursive: true })
const lc = createCanvas(600, 180), g = lc.getContext('2d')
g.fillStyle = '#0b6e4f'; g.beginPath(); g.arc(90, 90, 80, 0, 7); g.fill(); g.fillStyle = '#fff'; g.font = 'bold 90px Arial'; g.fillText('Y', 62, 122); g.fillStyle = '#1a1d21'; g.font = 'bold 74px Arial'; g.fillText('Yıldız', 200, 116)
const co = { ...company, logo: `data:image/png;base64,${lc.toBuffer('image/png').toString('base64')}`, website: 'www.yildiz-beispiel.de' }
const main = doc({ lines: [line({ articleNo: 'B-100' }), line({ name: 'Projektleitung', description: 'Koordination der Gewerke, Terminplanung und Abnahme', qty: '12', unitPrice: '110', articleNo: 'P-20' }), line({ name: 'Fachbuch „E-Rechnung“', description: undefined, unit: 'C62', qty: '2', unitPrice: '39.90', taxCase: 'S7', discountPct: '10', articleNo: 'X-9' }), line({ name: 'Wartungspaket', qty: '1', unit: 'MON', unitPrice: '249', periodStart: '2027-01-01', periodEnd: '2027-01-31' })],
  docDiscountPct: '3', shipping: '6.90', skonto: { days: 7, percent: '2' }, orderRef: 'PO-4711', projectRef: 'Umbau 2027', intro: 'vielen Dank für Ihren Auftrag. Wir berechnen Ihnen folgende Leistungen:', closing: 'Mit freundlichen Grüßen\nAyşe Yıldız' })
const jobs: { name: string; d: DocData; tpl: string }[] = [
  ...BUILTIN_TEMPLATES.map((t) => ({ name: t.id, d: main, tpl: t.id })),
  { name: 'bilingual', d: { ...main, language: 'de-tr' }, tpl: 'modern' }, { name: 'storno', d: { ...kindSamples.cancellation }, tpl: 'classic' }, { name: 'final', d: kindSamples.final_construction, tpl: 'craft' },
  { name: 'long', d: doc({ lines: Array.from({ length: 60 }, (_, i) => line({ name: `Position ${i + 1}`, qty: String(i + 1) })) }), tpl: 'compact' },
]
await Promise.all(jobs.map(async ({ name, d, tpl }) => {
  const number = 'RE-2027-0001', t = BUILTIN_TEMPLATES.find((x) => x.id === tpl)!
  const start = performance.now()
  const pdf = await renderPdf({ data: d, company: co, number, template: t, fontsDir: 'resources/fonts', xml: writeCii(toSemantic(d, co, number, 'zugferd')) })
  const ms = Math.round(performance.now() - start)
  writeFileSync(`${out}/${name}.pdf`, pdf)
  const p = await pdfjs.getDocument({ data: pdf.slice(), standardFontDataUrl: 'node_modules/pdfjs-dist/standard_fonts/', verbosity: 0 }).promise
  const want = giroForDocument(d, co, number, computeTotals(d).payable)
  let got: string | null = null
  for (let i = 1; i <= p.numPages && !got; i++) {
    const page = await p.getPage(i), vp = page.getViewport({ scale: 3 }), iw = Math.floor(vp.width), ih = Math.floor(vp.height), cv = createCanvas(iw, ih), cx = cv.getContext('2d')
    await page.render({ canvas: cv as never, canvasContext: cx as never, viewport: vp }).promise
    got = jsQR(cx.getImageData(0, 0, iw, ih).data as unknown as Uint8ClampedArray, iw, ih)?.data ?? null
  }
  const first = await p.getPage(1), v1 = first.getViewport({ scale: 1.5 }), c1 = createCanvas(v1.width, v1.height)
  await first.render({ canvas: c1 as never, canvasContext: c1.getContext('2d') as never, viewport: v1 }).promise
  writeFileSync(`${out}/${name}.png`, c1.toBuffer('image/png'))
  console.log(name.padEnd(10), `${p.numPages} S.`, `${ms} ms`, `${Math.round(pdf.length / 1024)} kB`, 'GiroCode', want === null && got === null ? 'keiner (richtig)' : want === got ? 'ok' : `FEHLER ${got}`)
}))
