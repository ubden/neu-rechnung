import { Buffer } from 'buffer'
import { sha256 } from '@noble/hashes/sha2.js'

/** Der Dienst rechnet nur SHA-256, und zwar synchron. Das kann der Browser selbst nicht. */
export function createHash(name: string) {
  if (name !== 'sha256') throw new Error(`hash ${name}`)
  const h = sha256.create()
  return {
    update(d: Uint8Array | string) { h.update(typeof d === 'string' ? new TextEncoder().encode(d) : new Uint8Array(d.buffer, d.byteOffset, d.byteLength)); return this },
    digest(enc?: BufferEncoding) { const b = Buffer.from(h.digest()); return enc ? b.toString(enc) : b },
  }
}
export const randomBytes = (n: number): Buffer => Buffer.from(crypto.getRandomValues(new Uint8Array(n)))
export const randomUUID = (): string => crypto.randomUUID()
export const randomInt = (a: number, b?: number): number => { const [lo, hi] = b === undefined ? [0, a] : [a, b]; return lo + (crypto.getRandomValues(new Uint32Array(1))[0] % (hi - lo)) }
const none = (): never => { throw new Error('demo_only') }
export const createHmac = none, createCipheriv = none, createDecipheriv = none, hkdfSync = none
