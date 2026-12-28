/** Lange Arbeiten, die nur lesen: Sicherung, Archiv, Buchungen mit allen Belegen. Sie laufen nebenher, damit die übrigen Personen nicht warten. */
import { Worker } from 'node:worker_threads'
import { AppError } from '../core/errors.ts'
import type { Heavy } from '../service/app.ts'

type Job = { what: 'copy' } | { what: 'archive'; from: string; to: string } | { what: 'datev'; from: string; to: string; docs: boolean }
export interface HeavyJob { dataDir: string; fontsDir: string; /** PostgreSQL. Ohne liegt die Datenbank im Datenordner. */ url?: string; schema?: string; target: string; job: Job }

export class HeavyWork {
  /** Eine nach der anderen, damit der Rechner für die laufende Arbeit frei bleibt */
  private line: Promise<unknown> = Promise.resolve(); private now?: Worker; private closed = false
  private run<T>(data: HeavyJob): Promise<T> {
    const go = () => new Promise<T>((ok, no) => {
      if (this.closed) { no(new Error('closed')); return }
      const w = this.now = new Worker(new URL(import.meta.url.endsWith('.ts') ? './heavy-worker.ts' : './heavy.mjs', import.meta.url), { workerData: data, execArgv: [] })
      w.once('message', (m: { value?: T; error?: { /** nur bei Fehlern, die das Programm selbst meldet */ code?: string; detail?: unknown; message: string; stack?: string } }) => {
        if (!m.error) ok(m.value as T)
        else no(m.error.code ? new AppError(m.error.code, m.error.detail) : Object.assign(new Error(m.error.message), { stack: m.error.stack }))
      })
      w.once('error', no); w.once('exit', () => { this.now = undefined; no(new Error('Die Arbeit im Hintergrund brach ab.')) })
    }), r = this.line.then(go, go)
    this.line = r.catch(() => undefined); return r
  }
  private async idle(): Promise<void> { for (;;) { const l = this.line; await l; if (l === this.line) return } }
  /** Zugang für eine Firma */
  of(place: Omit<HeavyJob, 'target' | 'job'>): Heavy {
    return {
      copy: (target) => this.run({ ...place, target, job: { what: 'copy' } }),
      archive: (from, to, target) => this.run({ ...place, target, job: { what: 'archive', from, to } }),
      datev: (from, to, docs, target) => this.run({ ...place, target, job: { what: 'datev', from, to, docs } }),
      idle: () => this.idle(),
    }
  }
  async close(): Promise<void> { this.closed = true; await this.now?.terminate() }
}
