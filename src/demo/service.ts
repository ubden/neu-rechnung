import { toApiError, type Host } from '../service/api.ts'
import { Companies } from '../service/companies.ts'
import { AppError } from '../core/errors.ts'
import type { ValidationResult } from '../validation/validator.ts'
import { DESKTOP_ONLY } from './desktop.ts'
import { load } from './pack.ts'
import { existsSync, readFileSync, rmSync, writeFileSync } from './shim/fs.ts'
import type { FileBytes, FromWorker, Page, Reply, ToWorker } from './wire.ts'

const DATA = '/Demo', APP = '/app/resources'

/** Übergibt eine Rechnung an den Prüf-Thread. Aufträge warten dort, bis die Regeln geladen sind. */
function checkerAt(port: MessagePort) {
  const waiting = new Map<number, { ok(r: ValidationResult): void; bad(e: Error): void }>()
  let next = 1, broken: string | undefined
  port.onmessage = (e: MessageEvent<{ failed?: string; id?: number; result?: ValidationResult; error?: string }>) => {
    const { failed, id, result, error } = e.data
    if (failed) { broken = failed; for (const w of waiting.values()) w.bad(new AppError('validator_failed', failed)); waiting.clear(); return }
    const w = id === undefined ? undefined : waiting.get(id)
    if (!w) return
    waiting.delete(id!)
    if (result) w.ok(result); else w.bad(new AppError('validator_failed', error))
  }
  return (bytes: Uint8Array, name?: string) => new Promise<ValidationResult>((ok, bad) => {
    if (broken) return bad(new AppError('validator_failed', broken))
    const id = next++; waiting.set(id, { ok, bad }); port.postMessage({ id, bytes, name })
  })
}

export function start(send: (m: FromWorker) => void): (m: ToWorker) => void {
  const asks = new Map<number, { ok(v: unknown): void; bad(e: Error): void }>()
  let next = 1, hub: Companies | undefined, more: Promise<unknown> | undefined, base = './'
  const ask = <K extends keyof Page>(what: K, ...args: Parameters<Page[K]>) => new Promise<Awaited<ReturnType<Page[K]>>>((ok, bad) => { const id = next++; asks.set(id, { ok: ok as (v: unknown) => void, bad }); send({ ask: id, what, args }) })

  const host: Host = {
    saveFile: (name, bytes) => ask('save', name, bytes),
    pickSave: async (name) => `/Downloads/${name}`,
    pickOpen: async (kind) => (await ask('pick', kind)).map((f: FileBytes) => { const p = `/Auswahl/${f.name}`; writeFileSync(p, f.bytes); return p }),
    pickDir: async () => { throw new AppError('demo_only') },
    openExternal: (url) => ask('open', url),
    showFolder: async () => { throw new AppError('demo_only') },
    printers: async () => [],
    print: (bytes) => ask('print', bytes),
    raw: async () => { throw new AppError('demo_only') },
  }

  async function open(o: { base: string; lang: string; checker: MessagePort }): Promise<void> {
    base = o.base
    const fonts = load(`${base}fonts.zip`, `${APP}/fonts`)
    more = fonts
    await load(`${base}data.zip`, DATA)
    hub = new Companies({
      dataDir: DATA, fontsDir: `${APP}/fonts`, validate: checkerAt(o.checker),
      // Passwörter braucht hier niemand. Was trotzdem ankommt, bleibt im Arbeitsspeicher.
      secrets: { encrypt: async (s) => `demo:${btoa(unescape(encodeURIComponent(s)))}`, decrypt: async (s) => decodeURIComponent(escape(atob(s.slice(5)))) },
      fetch: async () => { throw new AppError('demo_only') }, syncFolders: () => [],
    }, host)
    if (['de', 'tr', 'en'].includes(o.lang)) hub.app.savePrefs({ uiLanguage: o.lang as 'de' })
  }

  async function run(name: string, args: unknown[]): Promise<Reply> {
    try {
      const api = hub!.api as unknown as Record<string, (...a: unknown[]) => unknown>
      if (!Object.hasOwn(api, name)) throw new AppError('not_found')
      if (DESKTOP_ONLY.has(name)) throw new AppError('demo_only')
      if (!EARLY.has(name)) await more
      if (name === 'legal') await legal(base)
      const value = await api[name](...args)
      if (name === 'backup' && typeof value === 'string' && existsSync(value)) { await ask('save', value.split('/').pop()!, new Uint8Array(readFileSync(value) as Uint8Array)); rmSync(value) }
      return { ok: true, value }
    } catch (e) { return { ok: false, error: toApiError(e) } }
  }
  return (m) => {
    if ('start' in m) open(m.start).then(() => { send({ ready: true }) }, (e: Error) => { console.error(e); send({ failed: e.message }) })
    else if ('call' in m) void run(m.name, m.args).then((result) => { send({ reply: m.call, result }) })
    else { const a = asks.get(m.answer); asks.delete(m.answer); if (m.error) a?.bad(new Error(m.error)); else a?.ok(m.value) }
  }
}
/** Kommt ohne Schriften aus. So steht die Startseite, bevor alles geladen ist. */
const EARLY = new Set(['state', 'meta', 'dashboard', 'docs', 'update', 'mail', 'contacts', 'products', 'templates', 'incoming'])
async function legal(base: string): Promise<void> {
  await Promise.all(['LICENSE.txt', 'THIRD_PARTY_NOTICES.txt'].map(async (f) => { if (!existsSync(`${APP}/${f}`)) writeFileSync(`${APP}/${f}`, await (await fetch(base + f)).text()) }))
}
