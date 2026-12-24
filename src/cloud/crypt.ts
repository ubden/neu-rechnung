/**
 * Verschlüsselung der Cloud-Sicherung: packen (gzip), dann AES-256-GCM.
 * Aufbau der Datei: Kennung (8) | Salz (16) | IV (12) | Inhalt | Prüfwert (16).
 * Der Schlüssel entsteht zufällig auf diesem Rechner und geht nie an den Anbieter.
 */
import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from 'node:crypto'
import { closeSync, createReadStream, createWriteStream, openSync, readSync, rmSync, statSync } from 'node:fs'
import { pipeline } from 'node:stream/promises'
import { createGunzip, createGzip } from 'node:zlib'
import { AppError } from '../core/errors.ts'

const MAGIC = Buffer.from('NRCLOUD1'), HEAD = 36, TAG = 16
/** Ohne I, L, O und U, damit sich ein Ausdruck fehlerfrei abtippen lässt. */
const ABC = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'

/** 160 Bit Zufall als acht Vierergruppen */
export function newKey(): string {
  let bits = 0n
  for (const b of randomBytes(20)) bits = (bits << 8n) | BigInt(b)
  let s = ''
  for (let i = 31; i >= 0; i--) s += ABC[Number((bits >> BigInt(i * 5)) & 31n)]
  return s.match(/.{4}/g)!.join('-')
}
/** Nimmt Kleinbuchstaben, Leerzeichen und die üblichen Verwechslungen hin. */
export function readKey(s: string): string {
  const x = s.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1')
  if (x.length !== 32 || [...x].some((c) => !ABC.includes(c))) throw new AppError('cloud_key_invalid')
  return x.match(/.{4}/g)!.join('-')
}
/** Kennzeichnet die Sicherungen eines Schlüssels, ohne ihn zu verraten. */
export const keyId = (key: string): string => createHash('sha256').update(`neu-rechnung id ${readKey(key)}`).digest('hex').slice(0, 12)
const derive = (key: string, salt: Uint8Array) => Buffer.from(hkdfSync('sha256', readKey(key), salt, 'neu-rechnung backup', 32))

export async function encryptFile(src: string, dst: string, key: string): Promise<{ size: number; sha256: string }> {
  const salt = randomBytes(16), iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', derive(key, salt), iv).setAAD(MAGIC), hash = createHash('sha256')
  let size = 0
  const count = (b: Buffer) => { hash.update(b); size += b.length; return b }
  await pipeline(createReadStream(src), createGzip(), async function* (s: AsyncIterable<Buffer>) {
    yield count(Buffer.concat([MAGIC, salt, iv]))
    for await (const c of s) yield count(cipher.update(c))
    yield count(Buffer.concat([cipher.final(), cipher.getAuthTag()]))
  }, createWriteStream(dst))
  return { size, sha256: hash.digest('hex') }
}
export async function decryptFile(src: string, dst: string, key: string): Promise<void> {
  const size = statSync(src).size, head = Buffer.alloc(HEAD), tag = Buffer.alloc(TAG)
  if (size < HEAD + TAG) throw new AppError('cloud_damaged')
  const fd = openSync(src, 'r')
  try { readSync(fd, head, 0, HEAD, 0); readSync(fd, tag, 0, TAG, size - TAG) } finally { closeSync(fd) }
  if (!head.subarray(0, 8).equals(MAGIC)) throw new AppError('cloud_damaged')
  const d = createDecipheriv('aes-256-gcm', derive(key, head.subarray(8, 24)), head.subarray(24, HEAD), { authTagLength: TAG }).setAAD(MAGIC).setAuthTag(tag)
  // Erst wenn der Prüfwert stimmt, bleibt die entschlüsselte Datei liegen.
  try { await pipeline(createReadStream(src, { start: HEAD, end: size - TAG - 1 }), d, createGunzip(), createWriteStream(dst)) }
  catch { rmSync(dst, { force: true }); throw new AppError('cloud_damaged') }
}
