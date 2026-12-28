import { crc32, deflateRawSync } from 'node:zlib'

/** Eine Datei im Archiv. Als Funktion wird der Inhalt erst geholt, wenn er an der Reihe ist, damit nie alles zugleich im Speicher liegt. */
export interface Entry { name: string; data: Uint8Array | string | (() => Uint8Array | string) }
const BIG = 0xffffffff, u64 = (n: number) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b }
/** Schreibt ein ZIP-Archiv (UTF-8-Namen, Deflate) Stück für Stück. Über 4 GB oder 65.535 Dateien gilt das erweiterte Format Zip64. */
export function writeZip(files: Entry[], put: (b: Buffer) => void): void {
  const dir: Buffer[] = []
  let off = 0
  const now = new Date(), time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1), date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()
  for (const f of files) {
    const raw = Buffer.from((typeof f.data === 'function' ? f.data() : f.data) as Uint8Array), name = Buffer.from(f.name, 'utf8'), body = deflateRawSync(raw), crc = crc32(raw)
    const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x800, 6); h.writeUInt16LE(8, 8); h.writeUInt16LE(time, 10); h.writeUInt16LE(date, 12); h.writeUInt32LE(crc, 14); h.writeUInt32LE(body.length, 18); h.writeUInt32LE(raw.length, 22); h.writeUInt16LE(name.length, 26)
    const far = off >= BIG, extra = far ? Buffer.concat([Buffer.from([1, 0, 8, 0]), u64(off)]) : Buffer.alloc(0)
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(far ? 45 : 20, 4); c.writeUInt16LE(20, 6); h.copy(c, 8, 6, 30); c.writeUInt16LE(extra.length, 30); c.writeUInt32LE(far ? BIG : off, 42)
    put(h); put(name); put(body); dir.push(c, name, extra); off += 30 + name.length + body.length
  }
  const cd = Buffer.concat(dir), n = files.length, end = Buffer.alloc(22)
  put(cd)
  if (n >= 0xffff || off >= BIG) {
    const z = Buffer.alloc(56), at = Buffer.alloc(20)
    z.writeUInt32LE(0x06064b50, 0); u64(44).copy(z, 4); z.writeUInt16LE(45, 12); z.writeUInt16LE(45, 14); u64(n).copy(z, 24); u64(n).copy(z, 32); u64(cd.length).copy(z, 40); u64(off).copy(z, 48)
    at.writeUInt32LE(0x07064b50, 0); u64(off + cd.length).copy(at, 8); at.writeUInt32LE(1, 16); put(z); put(at)
  }
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Math.min(n, 0xffff), 8); end.writeUInt16LE(Math.min(n, 0xffff), 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(Math.min(off, BIG), 16)
  put(end)
}
export function zip(files: Entry[]): Uint8Array { const parts: Buffer[] = []; writeZip(files, (b) => { parts.push(b) }); return new Uint8Array(Buffer.concat(parts)) }
export const safeName = (s: string): string => s.replace(/[<>:"/\\|?*\u0000-\u001f]+/g, '_').replace(/[. ]+$/, '').slice(0, 120) || 'datei'
