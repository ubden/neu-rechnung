/** Dateien nur im Arbeitsspeicher. Mit dem Tab ist alles weg. */
import { Buffer } from 'buffer'

const files = new Map<string, Uint8Array>(), dirs = new Set<string>(['/'])
const clean = (p: string) => { const out: string[] = []; for (const s of String(p).replace(/\\/g, '/').split('/')) { if (s === '..') out.pop(); else if (s && s !== '.') out.push(s) } return `/${out.join('/')}` }
const missing = (p: string) => Object.assign(new Error(`ENOENT: no such file or directory, '${p}'`), { code: 'ENOENT' })
const bytesOf = (d: Uint8Array | string) => (typeof d === 'string' ? new TextEncoder().encode(d) : new Uint8Array(d))
const parents = (p: string) => { for (let i = p.indexOf('/', 1); i > 0; i = p.indexOf('/', i + 1)) dirs.add(p.slice(0, i)) }

export const existsSync = (p: string): boolean => files.has(clean(p)) || dirs.has(clean(p))
export const mkdirSync = (p: string, _o?: unknown): void => { const c = clean(p); parents(c); dirs.add(c) }
export function readFileSync(p: string, enc?: string | { encoding?: string }): Buffer | string {
  const b = files.get(clean(p)); if (!b) throw missing(p)
  const buf = Buffer.from(b.buffer, b.byteOffset, b.byteLength), e = typeof enc === 'string' ? enc : enc?.encoding
  return e ? buf.toString(e as BufferEncoding) : buf
}
export const writeFileSync = (p: string, d: Uint8Array | string): void => { const c = clean(p); parents(c); files.set(c, bytesOf(d)) }
export function readdirSync(p: string): string[] {
  const c = clean(p), at = c === '/' ? c : `${c}/`; if (!dirs.has(c)) throw missing(p)
  return [...new Set([...files.keys(), ...dirs].filter((f) => f.startsWith(at) && f !== c).map((f) => f.slice(at.length).split('/')[0]))].filter(Boolean).sort()
}
export function rmSync(p: string, o?: { recursive?: boolean; force?: boolean }): void {
  const c = clean(p)
  if (!files.delete(c) && !dirs.has(c) && !o?.force) throw missing(p)
  if (o?.recursive) { for (const f of files.keys()) if (f.startsWith(`${c}/`)) files.delete(f); for (const d of dirs) if (d === c || d.startsWith(`${c}/`)) dirs.delete(d) }
}
export const copyFileSync = (a: string, b: string): void => { writeFileSync(b, readFileSync(a) as Buffer) }
export const renameSync = (a: string, b: string): void => { copyFileSync(a, b); files.delete(clean(a)) }
export const statSync = (p: string): { size: number } => { const b = files.get(clean(p)); if (!b) throw missing(p); return { size: b.length } }

const open = new Map<number, { data: Uint8Array; at: number }>()
let next = 3
export const openSync = (p: string, _mode?: string): number => { const data = files.get(clean(p)); if (!data) throw missing(p); open.set(next, { data, at: 0 }); return next++ }
export function readSync(fd: number, into: Uint8Array, off: number, len: number, _pos: null): number { const f = open.get(fd)!, part = f.data.subarray(f.at, f.at + len); into.set(part, off); f.at += part.length; return part.length }
export const closeSync = (fd: number): void => { open.delete(fd) }

const none = (): never => { throw new Error('demo_only') }
export const createReadStream = none, createWriteStream = none, openAsBlob = none
