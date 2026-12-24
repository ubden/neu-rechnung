/** Schickt Rohdaten an einen Drucker, ohne dass das Betriebssystem sie anfasst. Nur so lässt sich eine Kassenlade öffnen, die am Bondrucker hängt. */
import { spawn } from 'node:child_process'
import { AppError } from '../core/errors.ts'

/** Impuls für die Lade. Die meisten Bondrucker verstehen ESC/POS, Star-Geräte haben einen eigenen Befehl. Es gibt zwei Anschlussvarianten, deshalb gehen beide Impulse hinaus. */
export const drawerPulse = (printer: string): Uint8Array => (/\bstar\b|\b(tsp|mcp|mc-print|sm-)\d/i.test(printer) ? Uint8Array.of(0x1b, 0x07, 0x0b, 0x37, 0x07) : Uint8Array.of(0x1b, 0x70, 0, 25, 250, 0x1b, 0x70, 1, 25, 250))

interface Fn { async(...a: unknown[]): void }
let spool: Promise<Record<'open' | 'doc' | 'page' | 'write' | 'endPage' | 'endDoc' | 'close', (...a: unknown[]) => Promise<number | boolean>>> | undefined
/** Lädt den Druckdienst von Windows erst, wenn ihn jemand braucht. */
const winspool = () => (spool ??= import('koffi').then(({ default: k }) => {
  const lib = k.load('winspool.drv'), info = k.struct({ pDocName: 'str16', pOutputFile: 'str16', pDatatype: 'str16' })
  const f = (name: string, ret: string, args: unknown[]) => { const fn = lib.func('__stdcall', name, ret, args as string[]) as unknown as Fn; return (...a: unknown[]) => new Promise<number | boolean>((ok, bad) => fn.async(...a, (e: Error | null, r: number | boolean) => (e ? bad(e) : ok(r)))) }
  return {
    open: f('OpenPrinterW', 'bool', ['str16', k.out(k.pointer('void *')), 'void *']), doc: f('StartDocPrinterW', 'uint32', ['void *', 'uint32', k.pointer(info)]), page: f('StartPagePrinter', 'bool', ['void *']),
    write: f('WritePrinter', 'bool', ['void *', 'void *', 'uint32', k.out(k.pointer('uint32'))]), endPage: f('EndPagePrinter', 'bool', ['void *']), endDoc: f('EndDocPrinter', 'bool', ['void *']), close: f('ClosePrinter', 'bool', ['void *']),
  }
}))
async function windows(printer: string, data: Uint8Array, file?: string): Promise<void> {
  const w = await winspool(), h: unknown[] = [null]
  if (!(await w.open(printer, h, null))) throw new AppError('printer_gone', printer)
  try {
    // Neuere Treiber nehmen nur Daten an, die am Treiber vorbei ins Gerät gehen.
    let job: number | boolean = 0
    for (const pDatatype of ['RAW', 'XPS_PASS']) if ((job = await w.doc(h[0], 1, { pDocName: 'Neu-Rechnung', pOutputFile: file ?? null, pDatatype }))) break
    if (!job) throw new AppError('print_failed')
    try {
      const n = [0]
      if (!(await w.page(h[0])) || !(await w.write(h[0], Buffer.from(data), data.length, n)) || n[0] !== data.length) throw new AppError('print_failed')
      await w.endPage(h[0])
    } finally { await w.endDoc(h[0]) }
  } finally { await w.close(h[0]) }
}
const cups = (printer: string, data: Uint8Array): Promise<void> => new Promise((ok, bad) => {
  const p = spawn('lp', ['-d', printer, '-o', 'raw'], { stdio: ['pipe', 'ignore', 'ignore'] })
  p.once('error', () => bad(new AppError('print_failed'))); p.once('close', (c) => (c === 0 ? ok() : bad(new AppError('print_failed')))); p.stdin.on('error', () => undefined); p.stdin.end(data)
})
/** `file` leitet die Ausgabe in eine Datei um, nur zum Testen. */
export const printRaw = (printer: string, data: Uint8Array, file?: string): Promise<void> => (process.platform === 'win32' ? windows(printer, data, file) : cups(printer, data))
