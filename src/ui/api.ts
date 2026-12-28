import type { Api, ApiError } from '../service/api.ts'
import { midway, READ } from '../service/reads.ts'
import { brisk, call, CallError, hear, ONLINE, showFirm } from './net.ts'

export { CallError }
type Client = { [K in keyof Api]: (...a: Parameters<Api[K]>) => Promise<Awaited<ReturnType<Api[K]>>> }
interface Bridge { call(name: string, args: unknown[]): Promise<{ ok: true; value: unknown } | { ok: false; error: ApiError }>; onFlush(f: () => Promise<void>): void }
declare global { interface Window { neu?: Bridge } }

/** Offene Eingaben, die vor dem Schließen des Fensters gesichert werden. */
export const pendingSaves = new Set<() => Promise<unknown>>()
export const flush = async (): Promise<void> => { await Promise.allSettled([...pendingSaves].map((f) => f())) }
window.neu?.onFlush(flush)

/** Sichert offene Eingaben, bevor eine andere Firma geöffnet wird, und beginnt dort auf der Startseite. */
export async function switchCompany(f: () => Promise<unknown>): Promise<void> {
  await flush(); location.hash = '#/home'
  // Die alte Seite schließt erst. Sonst könnte sie noch etwas in die neue Firma schreiben.
  await new Promise((ok) => { setTimeout(ok, 80) }); await f()
}

const listeners = new Set<(far: boolean) => void>()
/** Etwas hat sich ohne Aufruf von hier geändert, etwa eine Zahlung am Kartengerät. `far`: Es war eine andere Person. */
export const changed = (far = false): void => { for (const f of listeners) f(far) }
export const onChange = (f: (far: boolean) => void): (() => void) => { listeners.add(f); return () => { listeners.delete(f) } }
/** Meldungen anderer Personen. Am eigenen Rechner gibt es keine. */
export const listen = (): void => { hear(() => { changed(true) }) }

const MOVES = ['companySelect', 'companyAdd', 'companyDiscard']
export const api = new Proxy({} as Client, {
  get: (_t, name: string) => async (...args: unknown[]) => {
    let value: unknown
    if (window.neu) { const r = await window.neu.call(name, args); if (!r.ok) throw new CallError(r.error); value = r.value } else value = await call(name, args)
    if (ONLINE && MOVES.includes(name)) showFirm('')
    if (!READ.test(name) && !midway(value)) changed()
    return value
  },
})
/** Wie `api`, wartet auf dem Server aber nicht auf eine neue Anmeldung. Für Eingaben, die das Gerät sonst nur im Speicher hielte. */
export async function direct<K extends keyof Api>(name: K, ...args: Parameters<Api[K]>): Promise<Awaited<ReturnType<Api[K]>>> {
  if (!ONLINE) return api[name](...args)
  const value = await brisk(name, args); if (!READ.test(name)) changed()
  return value as Awaited<ReturnType<Api[K]>>
}
