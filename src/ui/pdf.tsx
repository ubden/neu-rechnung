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
