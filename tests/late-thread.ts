/** Steht im Test für den Datenbankfaden. Er antwortet mit dem Wert aus der Frage und weckt danach noch mehrmals, wie ein echter Faden, dessen Weckruf auf einem ausgelasteten Rechner zu spät kommt. */
import { workerData, type MessagePort } from 'node:worker_threads'
import type { Answered, Asked } from '../src/db/pg-worker.ts'

const { port, signal } = workerData as { port: MessagePort; signal: Int32Array }
const pause = () => { const end = process.hrtime.bigint() + 50_000n; while (process.hrtime.bigint() < end); }
port.on('message', ([n, m]: Asked) => {
  if (m.sql !== 'stumm') port.postMessage([m.sql === 'vertauscht' ? n - 1 : n, { fields: ['n'], rows: [[m.params?.[0]]] }] satisfies Answered)
  Atomics.store(signal, 0, n); Atomics.notify(signal, 0)
  for (let i = 0; i < 3; i++) { pause(); Atomics.notify(signal, 0) }
})
