/** Zweiter Faktor mit einer Authenticator-App (RFC 6238: SHA-1, sechs Ziffern, 30 Sekunden) */
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
export function base32(b: Uint8Array): string {
  let bits = 0, n = 0, out = ''
  for (const x of b) { n = (n << 8) | x; bits += 8; while (bits >= 5) { bits -= 5; out += ABC[(n >> bits) & 31]; n &= (1 << bits) - 1 } }
  return bits ? out + ABC[(n << (5 - bits)) & 31] : out
}
export function unbase32(s: string): Buffer {
  let bits = 0, n = 0; const out: number[] = []
  for (const c of s.toUpperCase()) { const v = ABC.indexOf(c); if (v < 0) continue; n = (n << 5) | v; bits += 5; if (bits >= 8) { bits -= 8; out.push((n >> bits) & 255); n &= (1 << bits) - 1 } }
  return Buffer.from(out)
}
export const newSecret = (): string => base32(randomBytes(20))
export const stepNow = (now = Date.now()): number => Math.floor(now / 30_000)
export function codeAt(secret: string, step: number): string {
  const c = Buffer.alloc(8); c.writeBigUInt64BE(BigInt(step))
  const h = createHmac('sha1', unbase32(secret)).update(c).digest(), o = h[19] & 15
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, '0')
}
/** Zeitschritt des passenden Codes oder `null`. Ein schon benutzter Schritt zählt nicht noch einmal. */
export function matchCode(secret: string, code: string, used = 0, now = Date.now()): number | null {
  const given = code.replace(/\s/g, '')
  if (!/^\d{6}$/.test(given)) return null
  for (const d of [0, -1, 1]) { const s = stepNow(now) + d; if (s > used && timingSafeEqual(Buffer.from(codeAt(secret, s)), Buffer.from(given))) return s }
  return null
}
/** Adresse für den QR-Code der App */
export const otpUri = (secret: string, login: string): string => `otpauth://totp/${encodeURIComponent('Neu-Rechnung')}:${encodeURIComponent(login)}?secret=${secret}&issuer=${encodeURIComponent('Neu-Rechnung')}`
