/** Der Dienst des Programms, unverändert, in einem Thread des Browsers. */
import './shim/globals.ts'
import type { FromWorker, ToWorker } from './wire.ts'

const service = import('./service.ts').then((m) => m.start((x: FromWorker) => { postMessage(x) }))
service.catch((e: Error) => { postMessage({ failed: e.message }) })
onmessage = (e: MessageEvent<ToWorker>) => { void service.then((take) => take(e.data)) }
