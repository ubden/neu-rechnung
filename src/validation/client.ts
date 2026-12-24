import { Worker } from 'node:worker_threads'
import { AppError } from '../core/errors.ts'
import type { ValidationResult } from './validator.ts'

/** Führt die Prüfung in einem eigenen Thread aus, damit die Oberfläche nie stockt. Startet nach einem Absturz neu. */
export class ValidatorClient {
  private worker?: Worker
  private next = 1
  private pending = new Map<number, { ok: (r: ValidationResult) => void; bad: (e: Error) => void; timer: NodeJS.Timeout }>()
  private file: URL
  private dirs: { rulesDir: string; sefDir: string }
  constructor(file: URL, dirs: { rulesDir: string; sefDir: string }) { this.file = file; this.dirs = dirs }

  start(): Worker {
    if (this.worker) return this.worker
    const w = new Worker(this.file, { workerData: this.dirs, resourceLimits: { maxOldGenerationSizeMb: 1024 } })
    w.on('message', (m: { id?: number; result?: ValidationResult; error?: string }) => {
      const p = m.id === undefined ? undefined : this.pending.get(m.id)
      if (!p) return
      clearTimeout(p.timer); this.pending.delete(m.id!)
      if (m.result) p.ok(m.result); else p.bad(new AppError('validator_failed', m.error))
    })
    const fail = (e: Error) => { if (this.worker !== w) return; this.worker = undefined; for (const p of this.pending.values()) { clearTimeout(p.timer); p.bad(new AppError('validator_failed', e.message)) } this.pending.clear() }
    w.on('error', (e) => fail(e as Error)); w.on('exit', (c) => fail(new Error(`Exit ${c}`)))
    w.unref()
    return (this.worker = w)
  }
  validate(bytes: Uint8Array, name?: string): Promise<ValidationResult> {
    const w = this.start(), id = this.next++
    return new Promise((ok, bad) => {
      const timer = setTimeout(() => { this.pending.delete(id); bad(new AppError('validator_failed', 'Zeitüberschreitung')); this.worker = undefined; void w.terminate() }, 120_000)
      this.pending.set(id, { ok, bad, timer })
      w.postMessage({ id, bytes, name })
    })
  }
  async stop(): Promise<void> { const w = this.worker; this.worker = undefined; await w?.terminate() }
}
