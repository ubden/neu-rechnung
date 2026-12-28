/**
 * Verbindung zu ERiC, der Bibliothek der Steuerverwaltung. Sie gehört nicht zum Programm und wird nicht mitgeliefert: Wer sie nutzt, lädt sie mit dem eigenen Entwicklerzugang bei ELSTER.
 * Aufrufe nach dem Entwicklerhandbuch, Fassung ab ERiC 44.
 */
import type { Eric } from './job.ts'

type Fn = (...a: unknown[]) => unknown
export async function loadEric(file: string): Promise<Eric> {
  const { default: k } = await import('koffi'), lib = k.load(file)
  const f = (name: string, ret: string, args: unknown[]): Fn => lib.func(name, ret, args as string[]) as unknown as Fn
  const print = k.struct({ version: 'uint32', vorschau: 'uint32', duplexDruck: 'uint32', pdfName: 'str', fussText: 'str', pdfCallback: 'void *', pdfCallbackBenutzerdaten: 'void *' }), key = k.struct({ version: 'uint32', zertifikatHandle: 'uint32', pin: 'str' })
  const init = f('EricInitialisiere', 'int', ['str', 'str']), end = f('EricBeende', 'int', []), make = f('EricRueckgabepufferErzeugen', 'void *', []), content = f('EricRueckgabepufferInhalt', 'str', ['void *']), free = f('EricRueckgabepufferFreigeben', 'int', ['void *'])
  const version = f('EricVersion', 'int', ['void *']), text = f('EricHoleFehlerText', 'int', ['int', 'void *']), open = f('EricGetHandleToCertificate', 'int', [k.out(k.pointer('uint32')), k.out(k.pointer('uint32')), 'str']), close = f('EricCloseHandleToCertificate', 'int', ['uint32'])
  const owner = f('EricHoleZertifikatEigenschaften', 'int', ['uint32', 'str', 'void *']), read = f('EricGetErrormessagesFromXMLAnswer', 'int', ['str', 'void *', 'void *', 'void *', 'void *'])
  // Erst beim Aufruf, denn vor Version 44 hat diese Funktion eine Angabe mehr.
  const run = () => f('EricBearbeiteVorgang', 'int', ['str', 'str', 'uint32', k.pointer(print), k.pointer(key), 'void *', 'void *'])
  /** Stellt so viele Puffer bereit, wie `fn` verlangt, und gibt sie danach wieder frei. */
  const buffers = (n: number, fn: (...b: unknown[]) => unknown): { code: number; out: string[] } => {
    const b = Array.from({ length: n }, () => make())
    try { const code = Number(fn(...b)); return { code, out: b.map((x) => String(content(x) ?? '')) } } finally { for (const x of b) free(x) }
  }
  return {
    // Ohne Pfade sucht ERiC seine Plugins neben sich selbst und schreibt sein Protokoll in den Temp-Ordner. Der ist hier ein eigener Ordner, den das Programm danach löscht.
    start: () => Number(init(null, null)), end: () => { end() },
    version: () => { const r = buffers(1, (b) => version(b)); return { code: r.code, xml: r.out[0] } },
    text: (code) => { const r = buffers(1, (b) => text(code, b)); return r.code ? '' : r.out[0] },
    open: (path) => { const handle = [0], pin = [0], code = Number(open(handle, pin, path)); return { code, handle: handle[0] } }, close: (h) => { close(h) },
    owner: (h, pin) => { const r = buffers(1, (b) => owner(h, pin, b)); return { code: r.code, xml: r.out[0] } },
    run: (x) => {
      const r = buffers(2, (a, b) => run()(x.xml, x.type, x.flags, x.pdf ? { version: 4, vorschau: x.pdf.preview ? 1 : 0, duplexDruck: 0, pdfName: x.pdf.file, fussText: null, pdfCallback: null, pdfCallbackBenutzerdaten: null } : null, x.key ? { version: 3, zertifikatHandle: x.key.handle, pin: x.key.pin } : null, a, x.key ? b : null))
      return { code: r.code, result: r.out[0], answer: r.out[1] }
    },
    read: (answer) => { const r = buffers(4, (a, b, c, d) => read(answer, a, b, c, d)); return { code: r.code, ticket: r.out[0], rc: r.out[1], text: r.out[2], items: r.out[3] } },
  }
}
