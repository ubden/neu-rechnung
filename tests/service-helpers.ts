import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { inflateRawSync } from 'node:zlib'
import { App, type AppOptions } from '../src/service/app.ts'
import { company, newValidator } from './helpers.ts'

const v = newValidator()
export const tempDir = () => mkdtempSync(join(tmpdir(), 'nr-test-'))
export const secrets = { encrypt: async (s: string) => `enc:${Buffer.from(s).toString('base64')}`, decrypt: async (s: string) => Buffer.from(s.slice(4), 'base64').toString() }
/** Tests sprechen nur mit diesem Rechner. */
const local: typeof fetch = async (u, i) => { if (!/^https?:\/\/127\.0\.0\.1:/.test(String(u))) throw new Error(`Kein Netz im Test: ${u}`); return fetch(u, i) }
export const newApp = (o: { dataDir?: string; setup?: boolean; tseUrl?: string; devices?: AppOptions['devices']; shops?: AppOptions['shops'] } = {}) => {
  const app = new App({ dataDir: o.dataDir ?? tempDir(), fontsDir: 'resources/fonts', secrets, validate: (b, n) => v.validate(b, n), tseUrl: o.tseUrl, devices: { lan: false, zvt: [], epson: [], ...o.devices }, shops: o.shops, fetch: local })
  if (o.setup !== false) app.saveCompany(company)
  return app
}
/** Liest ein ZIP über das Inhaltsverzeichnis, unabhängig vom eigenen Schreiber. */
export const unzip = (bytes: Uint8Array): Record<string, Uint8Array> => {
  const b = Buffer.from(bytes), out: Record<string, Uint8Array> = {}, end = b.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]))
  let p = b.readUInt32LE(end + 16)
  for (let n = b.readUInt16LE(end + 10); n > 0; n--) {
    const len = b.readUInt16LE(p + 28), at = b.readUInt32LE(p + 42), start = at + 30 + b.readUInt16LE(at + 26) + b.readUInt16LE(at + 28), raw = b.subarray(start, start + b.readUInt32LE(p + 20))
    out[b.toString('utf8', p + 46, p + 46 + len)] = b.readUInt16LE(p + 10) ? inflateRawSync(raw) : raw
    p += 46 + len + b.readUInt16LE(p + 30) + b.readUInt16LE(p + 32)
  }
  return out
}
