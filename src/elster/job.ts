/** Was im eigenen Prozess mit ERiC geschieht. Stürzt ERiC ab, bleibt das Programm offen und weiß, wie weit es war. */
import { ericVersionOf, HINTS, type EricAnswer } from '../core/elster.ts'

/** Die Funktionen der Bibliothek, die das Programm braucht. In den Tests steht hier ein Nachbau. */
export interface Eric {
  start(): number
  version(): { code: number; xml: string }
  text(code: number): string
  run(x: EricRun): { code: number; result: string; answer: string }
  open(file: string): { code: number; handle: number }
  owner(handle: number, pin: string): { code: number; xml: string }
  close(handle: number): void
  read(answer: string): { code: number; ticket: string; rc: string; text: string; items: string }
  end(): void
}
export interface EricRun { xml: string; type: string; flags: number; pdf?: { file: string; preview: boolean }; key?: { handle: number; pin: string } }
export type EricJob = { do: 'probe' } | { do: 'check'; xml: string; type: string } | { do: 'send'; xml: string; type: string; pin: string }
export const CERT = 'cert.pfx', PDF = 'out.pdf'
const VALIDATE = 2, SEND = 4, PRINT = 32, ASK_HINTS = 128
/** Vor Version 44 hat die wichtigste Funktion eine Angabe mehr. Falsch aufgerufen, stürzt sie ab. */
export const OLDEST = 44

export async function work(eric: Eric, job: EricJob, /** Kommt zurück, sobald das Programm festgehalten hat, dass gesendet wird */ sending: () => Promise<void>, /** Bekommt die Antwort, bevor ERiC aufräumt. Ein Absturz dabei soll sie nicht mitnehmen. */ done: (a: EricAnswer) => Promise<void> = async () => undefined): Promise<EricAnswer> {
  let version: string | null = null, handle: number | undefined
  const run = async (): Promise<EricAnswer> => {
  const say = (at: EricAnswer['at'], code: number, result = ''): EricAnswer => ({ at, code, text: code ? eric.text(code) : '', result, version })
    const first = eric.start(); if (first) return say('start', first)
    const v = eric.version(); if (v.code) return say('start', v.code)
    version = ericVersionOf(v.xml)
    if (job.do === 'probe' || !version || Number(version.split('.')[0]) < OLDEST) return say('start', 0)
    if (job.do === 'check') {
      // Mit Hinweisen endet der erste Lauf ohne PDF. Es entsteht im zweiten.
      const a = eric.run({ xml: job.xml, type: job.type, flags: VALIDATE | ASK_HINTS }); if (a.code && a.code !== HINTS) return say('check', a.code, a.result)
      const b = eric.run({ xml: job.xml, type: job.type, flags: VALIDATE | PRINT, pdf: { file: PDF, preview: true } })
      return say('check', b.code, b.code ? b.result : a.result)
    }
    const c = eric.open(CERT); if (c.code) return say('cert', c.code)
    handle = c.handle
    const o = eric.owner(handle, job.pin); if (o.code) return say('cert', o.code)
    const a = eric.run({ xml: job.xml, type: job.type, flags: VALIDATE }); if (a.code) return { ...say('check', a.code, a.result), cert: o.xml }
    await sending()
    const b = eric.run({ xml: job.xml, type: job.type, flags: VALIDATE | SEND | PRINT, pdf: { file: PDF, preview: false }, key: { handle, pin: job.pin } })
    const s = b.answer ? eric.read(b.answer) : undefined
    return { ...say('send', b.code, b.result), cert: o.xml, ...(b.answer ? { server: { ticket: s?.code ? '' : s!.ticket.trim(), code: s!.rc.trim(), text: s!.text, items: s!.items, raw: b.answer } } : {}) }
  }
  try { const a = await run(); await done(a); return a } finally { if (handle !== undefined) eric.close(handle); eric.end() }
}

/** Verbindung zum Programm. Electron und Node reichen Nachrichten verschieden weiter. */
export interface Port { post(m: unknown): void; hear(fn: (m: unknown) => void): void }
export function port(): Port {
  const p = (process as unknown as { parentPort?: { postMessage(m: unknown): void; on(e: 'message', fn: (e: { data: unknown }) => void): void } }).parentPort
  return p ? { post: (m) => p.postMessage(m), hear: (fn) => p.on('message', (e) => fn(e.data)) } : { post: (m) => { process.send?.(m) }, hear: (fn) => { process.on('message', fn) } }
}
/** Nimmt genau einen Auftrag an. Das Programm beendet den Prozess, sobald es die Antwort hat. */
export function serve(p: Port, load: (file: string) => Promise<Eric>): void {
  let go: (() => void) | undefined, busy = false
  // 'go': Senden ist festgehalten. 'end': Die Antwort ist angekommen.
  p.hear((m) => {
    if (m === 'go' || m === 'end') { const f = go; go = undefined; f?.(); return }
    if (busy) return
    busy = true
    const { lib, job } = m as { lib: string; job: EricJob }
    void (async () => {
      let eric: Eric; try { eric = await load(lib) } catch (e) { p.post({ broken: e instanceof Error ? e.message : String(e) }); return }
      const ask = (what: unknown) => new Promise<void>((ok) => { go = ok; p.post(what) })
      await work(eric, job, () => ask('sending'), (answer) => ask({ answer })); process.exit(0)
    })().catch((e: unknown) => p.post({ broken: e instanceof Error ? e.message : String(e), late: true }))
  })
  p.post('ready')
}
