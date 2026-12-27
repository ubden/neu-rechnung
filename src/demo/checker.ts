/** Prüft Rechnungen mit den amtlichen Regeln, in einem eigenen Thread wie im Programm. `static/checker.js` lädt vorher SaxonJS. */
import './shim/globals.ts'
import { load } from './pack.ts'

type Ask = { id: number; bytes: Uint8Array; name?: string }
declare global { var startChecker: (base: string, port: MessagePort) => void }

async function boot(base: string) {
  await load(`${base}rules.zip`, '')
  const { Validator } = await import('../validation/validator.ts'), v = new Validator('/rules', '/sef')
  v.warmUp()
  return v
}

globalThis.startChecker = (base, port) => {
  const checker = boot(base)
  checker.then(() => { port.postMessage({ ready: true }) }, (x: Error) => { port.postMessage({ failed: x.message }) })
  port.onmessage = async (m: MessageEvent<Ask>) => {
    const { id, bytes, name } = m.data
    try { port.postMessage({ id, result: await (await checker).validate(bytes, name) }) } catch (x) { port.postMessage({ id, error: (x as Error).message }) }
  }
}
