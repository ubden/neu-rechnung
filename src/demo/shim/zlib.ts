import { Buffer } from 'buffer'
import { deflateSync, gunzipSync as gunzip, inflateSync } from 'fflate'

const plain = (b: Uint8Array) => new Uint8Array(b.buffer, b.byteOffset, b.byteLength)
export const deflateRawSync = (b: Uint8Array): Buffer => Buffer.from(deflateSync(plain(b)))
export function inflateRawSync(b: Uint8Array, o?: { maxOutputLength?: number }): Buffer { const x = inflateSync(plain(b)); if (o?.maxOutputLength && x.length > o.maxOutputLength) throw new RangeError('maxOutputLength'); return Buffer.from(x) }
export const gunzipSync = (b: Uint8Array): Buffer => Buffer.from(gunzip(plain(b)))
const table = Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0 })
export const crc32 = (b: Uint8Array): number => { let c = 0xffffffff; for (const x of b) c = table[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }
const none = (): never => { throw new Error('demo_only') }
export const createGunzip = none, createGzip = none
