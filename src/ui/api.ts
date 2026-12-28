import type { Api, ApiError } from '../service/api.ts'

type Client = { [K in keyof Api]: (...a: Parameters<Api[K]>) => Promise<Awaited<ReturnType<Api[K]>>> }
type Reply = { ok: true; value: unknown } | { ok: false; error: ApiError }
interface Bridge { call(name: string, args: unknown[]): Promise<Reply>; onFlush(f: () => Promise<void>): void }
declare global { interface Window { neu?: Bridge } }

export class CallError extends Error { code: string; detail?: unknown; constructor(e: ApiError) { super(e.code); this.code = e.code; this.detail = e.detail } }

// Entwicklungsmodus im Browser: Bytes reisen als Base64 durch JSON.
const pack = (_k: string, v: unknown) => (v instanceof Uint8Array ? { $b64: btoa(Array.from(v, (c) => String.fromCharCode(c)).join('')) } : v)
const unpack = (_k: string, v: unknown) => (v && typeof v === 'object' && '$b64' in v ? Uint8Array.from(atob((v as { $b64: string }).$b64), (c) => c.charCodeAt(0)) : v)
async function http(name: string, args: unknown[]): Promise<Reply> {
  const r = await fetch(`/api/${name}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(args, pack) })
  return JSON.parse(await r.text(), unpack) as Reply
}
/** Offene Eingaben, die vor dem Schließen des Fensters gesichert werden. */
export const pendingSaves = new Set<() => Promise<unknown>>()
window.neu?.onFlush(async () => { await Promise.allSettled([...pendingSaves].map((f) => f())) })

/** Sichert offene Eingaben, bevor eine andere Firma geöffnet wird, und beginnt dort auf der Startseite. */
export async function switchCompany(f: () => Promise<unknown>): Promise<void> { await Promise.allSettled([...pendingSaves].map((s) => s())); location.hash = '#/home'; await f() }

const listeners = new Set<() => void>()
/** Etwas hat sich ohne Aufruf von hier geändert, etwa eine Zahlung am Kartengerät. */
export const changed = (): void => { for (const f of listeners) f() }
export const onChange = (f: () => void): (() => void) => { listeners.add(f); return () => { listeners.delete(f) } }
const READ = /^(state|tillFind|tillPins|tillPinsPrint|tillPinsSave|cardDevice|cardFind|cardTest|cardOp|cardPending|cardStop|cardClose|cardStart|cardSlipPrint|drawerOpen|meta|legal|update|updateCheck|updateLoad|updateAuto|updateInstall|contacts|contactUse|products|templates|docs|doc|docNew|docCheck|docPreview|docPartials|docNumberPreview|artifactBytes|dunnings|dunningPreview|dunningBytes|recurring|incoming|incomingGet|incomingBytes|validate|mail|mailTest\w+|mailDraft|dashboard|records|monthInfo|procedurePreview|procedureBytes|procedureFile|numberPeek|docDeliveries|extras|extraSave|csvRead|cloud|cloudOpen|cloudFind|openExternal|showData|artifactSave|templateExport|bank|bankChoices|cash|cashSave|docAccount|entries|entry|entryFile|entryFileSave|entryKnown|entryGaps|suppliers|entryFrom|entryWaiting|profit|profitExport|vat|vatExport|shopLinkFile|printers|labelDesigns|labelPreview|stock|stockMoves|stockArrivals|stockExport|saleTotals|saleDay|saleLines|saleQr|saleTop|times|timeOpen|timePreview|timeSheetSave|timeSheetPrint|timesExport|docSheets|measures|measure|measurePreview|measureSheetSave|measureSheetPrint|measureBillInfo|tillState|tillRows|tillClosings|tillNotice|tillStart|tillClear|tillClosingSave|tillClosingPrint|tillSlipSave|tillSlipPrint|tillExport|shops|shopRows|shopBill|shopView|oss|ossSave)$/

export const api = new Proxy({} as Client, {
  get: (_t, name: string) => async (...args: unknown[]) => {
    const r = await (window.neu ? window.neu.call(name, args) : http(name, args))
    if (!r.ok) throw new CallError(r.error)
    if (!READ.test(name)) changed()
    return r.value
  },
})
