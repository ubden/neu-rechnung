import { crc32, deflateRawSync } from 'node:zlib'
/** Schreibt ein einfaches ZIP-Archiv (UTF-8-Namen, Deflate). */
export function zip(files: { name: string; data: Uint8Array | string }[]): Uint8Array {
  const parts: Buffer[] = [], dir: Buffer[] = []
  let off = 0
  const now = new Date(), time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1), date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()
  for (const f of files) {
    const raw = Buffer.from(f.data as Uint8Array), name = Buffer.from(f.name, 'utf8'), body = deflateRawSync(raw), crc = crc32(raw)
    const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x800, 6); h.writeUInt16LE(8, 8); h.writeUInt16LE(time, 10); h.writeUInt16LE(date, 12); h.writeUInt32LE(crc, 14); h.writeUInt32LE(body.length, 18); h.writeUInt32LE(raw.length, 22); h.writeUInt16LE(name.length, 26)
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); h.copy(c, 8, 6, 30); c.writeUInt32LE(off, 42)
    parts.push(h, name, body); dir.push(c, name); off += 30 + name.length + body.length
  }
  const cd = Buffer.concat(dir), end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16)
  return new Uint8Array(Buffer.concat([...parts, cd, end]))
}
export const safeName = (s: string): string => s.replace(/[<>:"/\\|?*\u0000-\u001f]+/g, '_').replace(/[. ]+$/, '').slice(0, 120) || 'datei'
