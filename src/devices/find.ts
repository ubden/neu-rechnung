/** Sucht Geräte, damit niemand eine IP-Adresse eintippen muss: erst auf diesem Rechner, dann im eigenen Netz. Nur auf Knopfdruck. */
import { connect } from 'node:net'
import { networkInterfaces } from 'node:os'

export interface Spot { host: string; port: number }
export const isPrivate = (ip: string): boolean => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip)
/** Alle Adressen der eigenen privaten Netze, höchstens 254 je Netz. Firmennetze sind oft größer, dort zählt der eigene Abschnitt. */
export function neighbours(nets = networkInterfaces()): string[] {
  const own = Object.values(nets).flatMap((l) => l ?? []).filter((n) => n.family === 'IPv4' && !n.internal && isPrivate(n.address)).map((n) => n.address), out = new Set<string>()
  for (const ip of own.slice(0, 3)) { const base = ip.split('.').slice(0, 3).join('.'); for (let i = 1; i < 255; i++) if (!own.includes(`${base}.${i}`)) out.add(`${base}.${i}`) }
  return [...out]
}
const isOpen = (s: Spot, ms: number): Promise<boolean> => new Promise((ok) => {
  const c = connect(s), end = (v: boolean) => { clearTimeout(t); c.destroy(); ok(v) }, t = setTimeout(() => end(false), ms)
  c.once('connect', () => end(true)); c.once('error', () => end(false))
})
/** Prüft offene Anschlüsse und fragt dort mit `ask` nach. Der erste Treffer auf diesem Rechner beendet die Suche. */
export async function search<T>(ports: number[], ask: (s: Spot) => Promise<T | undefined>, lan = true): Promise<T[]> {
  const run = async (spots: Spot[], ms: number, lanes: number): Promise<T[]> => {
    const left = [...spots], found: T[] = []
    await Promise.all(Array.from({ length: Math.min(lanes, left.length) }, async () => { for (let s = left.shift(); s; s = left.shift()) if (await isOpen(s, ms)) { const r = await ask(s).catch(() => undefined); if (r !== undefined) found.push(r) } }))
    return found
  }
  const here = await run(ports.map((port) => ({ host: '127.0.0.1', port })), 800, 4)
  return here.length || !lan ? here : run(neighbours().flatMap((host) => ports.map((port) => ({ host, port }))), 500, 64)
}
