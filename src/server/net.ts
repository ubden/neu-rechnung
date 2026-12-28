/** Adressen, die jemand in den Einstellungen einträgt, dürfen nicht auf den Server selbst oder die Verwaltung seines Rechenzentrums zeigen. */
import { lookup } from 'node:dns/promises'
import { BlockList, isIP } from 'node:net'
import { AppError } from '../core/errors.ts'

const CLOSED = new BlockList()
for (const [net, bits] of [['127.0.0.0', 8], ['0.0.0.0', 8], ['169.254.0.0', 16], ['100.100.100.200', 32]] as const) CLOSED.addSubnet(net, bits)
for (const [net, bits] of [['::1', 128], ['::', 128], ['fe80::', 10], ['fd00:ec2::254', 128]] as const) CLOSED.addSubnet(net, bits, 'ipv6')
/** Zeigt die Adresse auf diesen Rechner oder auf Zugangsdaten des Anbieters? Das eigene Büronetz bleibt erreichbar, dort steht oft der Mailserver. */
export function closedAddress(ip: string): boolean {
  const v4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip)?.[1] ?? ip
  return CLOSED.check(v4, isIP(v4) === 6 ? 'ipv6' : 'ipv4')
}
export async function openHost(host: string): Promise<void> {
  const h = host.replace(/^\[|\]$/g, ''), all = isIP(h) ? [h] : (await lookup(h, { all: true })).map((a) => a.address)
  if (!all.length || all.some(closedAddress)) throw new AppError('address_closed', h)
}
/** Weiterleitungen folgt niemand von selbst, sonst führte eine erlaubte Adresse doch noch nach innen. */
export const guarded = (get: typeof fetch = fetch): typeof fetch => async (u, i) => { await openHost(new URL(u instanceof Request ? u.url : String(u)).hostname); return get(u, { ...i, redirect: i?.redirect === 'manual' ? 'manual' : 'error' }) }
