import PDFDocument from 'pdfkit'

// Als Fläche gezeichnet, nicht als Text: Eine Schrift müsste sonst in jede Datei, und beim Kopieren stünde „DEMO“ mitten im Rechnungstext.
const WORD = [
  'M0 0H36C82 0 82 100 36 100H0ZM21 20V80H34C58 80 58 20 34 20Z',
  'M92 0H156V20H113V40H148V60H113V80H156V100H92Z',
  'M170 100V0H194L216 46L238 0H262V100H241V40L222 80H210L191 40V100Z',
  'M322 0C296 0 276 21 276 50S296 100 322 100S368 79 368 50S348 0 322 0ZM322 21C337 21 346 33 346 50S337 79 322 79S298 67 298 50S307 21 322 21Z',
].join('')
const LONG = 368

/** Jede Seite aus der Demo trägt den Vermerk „DEMO“. So hält niemand ein ausprobiertes Dokument für eine echte Rechnung. */
export default class DemoDocument extends PDFDocument {
  private mark(): void {
    const { width: w, height: h } = this.page, k = Math.min(w, h) / LONG * 0.62
    // Zwei Stellen, damit der Vermerk „ENTWURF“ in der Mitte frei bleibt. Bons und Etiketten tragen ihn einmal.
    const at = w > 400 && h > 400 ? [[w * 0.36, h * 0.27], [w * 0.64, h * 0.73]] : [[w / 2, h / 2]]
    for (const [x, y] of at) {
      this.save()
      this.translate(x, y); this.rotate(-38); this.scale(k); this.translate(-LONG / 2, -50)
      this.path(WORD).fill('#e4e7ea', 'even-odd')
      this.restore()
    }
  }
  override addPage(o?: PDFKit.PDFDocumentOptions): this { super.addPage(o); this.mark(); return this }
  // Ein Briefbogen über die ganze Seite würde den Vermerk verdecken.
  override image(...a: unknown[]): this {
    (super.image as (...x: unknown[]) => unknown)(...a)
    const o = a.find((x): x is { width?: number; height?: number } => !!x && typeof x === 'object' && 'width' in x && 'height' in x && !(x instanceof Uint8Array) && !('data' in x))
    if (a[1] === 0 && a[2] === 0 && (o?.width ?? 0) >= this.page.width - 1) this.mark()
    return this
  }
}
