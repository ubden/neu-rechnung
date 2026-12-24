import { inflateRawSync } from 'node:zlib'

/** Liest ein ZIP über sein Inhaltsverzeichnis. Die Größe ist begrenzt, damit eine präparierte Datei den Speicher nicht füllt. */
export function openZip(bytes: Uint8Array): { names: string[]; read(name: string): Buffer | null } {
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength), at = new Map<string, number>(), end = b.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]))
  if (end < 0) throw new Error('ZIP')
  let p = b.readUInt32LE(end + 16)
  for (let n = b.readUInt16LE(end + 10); n > 0; n--) { at.set(b.toString('utf8', p + 46, p + 46 + b.readUInt16LE(p + 28)), p); p += 46 + b.readUInt16LE(p + 28) + b.readUInt16LE(p + 30) + b.readUInt16LE(p + 32) }
  return {
    names: [...at.keys()].filter((n) => !n.endsWith('/')),
    read(name) {
      const c = at.get(name)
      if (c === undefined) return null
      const h = b.readUInt32LE(c + 42), start = h + 30 + b.readUInt16LE(h + 26) + b.readUInt16LE(h + 28), raw = b.subarray(start, start + b.readUInt32LE(c + 20))
      return b.readUInt16LE(c + 10) ? inflateRawSync(raw, { maxOutputLength: 100_000_000 }) : raw
    },
  }
}
export const isZip = (b: Uint8Array): boolean => b[0] === 0x50 && b[1] === 0x4b && b[2] === 3 && b[3] === 4
