import { useEffect, useRef, useState } from 'react'
import * as pdfjs from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { cx } from './ui.tsx'
pdfjs.GlobalWorkerOptions.workerSrc = workerUrl
// Ein gemeinsamer Hintergrundprozess für alle Vorschauen; sonst startet jede ihren eigenen.
const worker = new pdfjs.PDFWorker()

/** Zeigt ein PDF als Papierbogen. Die alte Ansicht bleibt stehen, bis die neue fertig gezeichnet ist. */
export function PdfView({ bytes, maxPages = 20, className }: { bytes?: Uint8Array; maxPages?: number; className?: string }) {
  const host = useRef<HTMLDivElement>(null), [width, setWidth] = useState(0)
  useEffect(() => { const o = new ResizeObserver(([e]) => setWidth(Math.floor(e.contentRect.width))); o.observe(host.current!); return () => o.disconnect() }, [])
  useEffect(() => {
    if (!bytes || width < 40) return
    let stop = false
    const task = pdfjs.getDocument({ data: bytes.slice(), worker, enableXfa: false })
    void (async () => {
      try {
        const doc = await task.promise, out: HTMLCanvasElement[] = []
        for (let i = 1; i <= Math.min(doc.numPages, maxPages) && !stop; i++) {
          const page = await doc.getPage(i), v0 = page.getViewport({ scale: 1 }), dpr = Math.min(2, window.devicePixelRatio || 1), v = page.getViewport({ scale: (width / v0.width) * dpr })
          const c = document.createElement('canvas'); c.width = Math.floor(v.width); c.height = Math.floor(v.height); c.className = 'sheet'
          await page.render({ canvas: c, viewport: v }).promise
          out.push(c)
        }
        if (!stop) host.current?.replaceChildren(...out)
      } catch (e) { if (!stop) console.warn(e) }
    })()
    return () => { stop = true; void task.destroy() }
  }, [bytes, width, maxPages])
  return <div ref={host} className={cx('pdf', className)} />
}
/** Textzeilen eines PDF in Lesereihenfolge. Ein eingescanntes Bild enthält keine. */
export async function pdfLines(bytes: Uint8Array, maxPages = 5): Promise<string[]> {
  const task = pdfjs.getDocument({ data: bytes.slice(), worker, enableXfa: false }), out: string[] = []
  try {
    const doc = await task.promise
    for (let i = 1; i <= Math.min(doc.numPages, maxPages); i++) {
      const rows: { y: number; h: number; parts: { x: number; end: number; s: string }[] }[] = []
      for (const it of (await (await doc.getPage(i)).getTextContent()).items) {
        if (!('str' in it) || !it.str.trim()) continue
        const [, , , h, x, y] = it.transform as number[], near = rows.find((r) => Math.abs(r.y - y) < Math.max(2, Math.min(r.h, Math.abs(h)) * 0.45)), part = { x, end: x + it.width, s: it.str }
        if (near) near.parts.push(part); else rows.push({ y, h: Math.abs(h) || 10, parts: [part] })
      }
      for (const r of rows.sort((a, b) => b.y - a.y)) { let s = '', end = 0; for (const p of r.parts.sort((a, b) => a.x - b.x)) { s += (s && p.x - end > r.h * 0.15 ? ' ' : '') + p.s; end = p.end } out.push(s.replace(/\s+/g, ' ').trim()) }
    }
  } catch (e) { console.warn(e) } finally { void task.destroy() }
  return out
}
