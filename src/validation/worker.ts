import { parentPort, workerData } from 'node:worker_threads'
import { Validator } from './validator.ts'

const v = new Validator(workerData.rulesDir as string, workerData.sefDir as string)
v.warmUp()
parentPort!.postMessage({ ready: true })
parentPort!.on('message', async (m: { id: number; bytes: Uint8Array; name?: string }) => {
  try { parentPort!.postMessage({ id: m.id, result: await v.validate(m.bytes, m.name) }) }
  catch (e) { parentPort!.postMessage({ id: m.id, error: (e as Error).message }) }
})
