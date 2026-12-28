import { expect, it } from 'vitest'
import { crc32 } from 'node:zlib'
import { writeZip, zip } from '../src/service/zip.ts'
import { unzip } from './service-helpers.ts'

it('schreibt auch mehr als 65.535 Dateien so, dass jedes Programm sie findet', () => {
  const n = 65_600, parts: Buffer[] = []; let made = 0
  writeZip(Array.from({ length: n }, (_, i) => ({ name: `b/${i}.txt`, data: () => { made++; return String(i) } })), (b) => { parts.push(Buffer.from(b)) })
  const b = Buffer.concat(parts), end = b.length - 22; expect(made).toBe(n); expect(b.readUInt32LE(end)).toBe(0x06054b50); expect(b.readUInt16LE(end + 10)).toBe(0xffff)
  const link = end - 20; expect(b.readUInt32LE(link)).toBe(0x07064b50); const e64 = Number(b.readBigUInt64LE(link + 8)); expect(b.readUInt32LE(e64)).toBe(0x06064b50); expect(Number(b.readBigUInt64LE(e64 + 32))).toBe(n)
  // Jeder Eintrag im Verzeichnis zeigt auf seine Datei.
  let p = Number(b.readBigUInt64LE(e64 + 48)), seen = 0
  while (b.readUInt32LE(p) === 0x02014b50) { const len = b.readUInt16LE(p + 28), at = b.readUInt32LE(p + 42), name = b.toString('utf8', p + 46, p + 46 + len); if (seen % 997 === 0) { expect(b.readUInt32LE(at)).toBe(0x04034b50); expect(b.toString('utf8', at + 30, at + 30 + len)).toBe(name); expect(b.readUInt32LE(p + 16)).toBe(crc32(String(seen))) } seen++; p += 46 + len + b.readUInt16LE(p + 30) + b.readUInt16LE(p + 32) }
  expect(seen).toBe(n); expect(p).toBe(e64)
})
it('bleibt bei wenigen Dateien beim alten Aufbau', () => { const z = zip([{ name: 'ä.txt', data: 'Grüße' }, { name: 'leer.txt', data: '' }]), f = unzip(z); expect(Buffer.from(f['ä.txt']).toString()).toBe('Grüße'); expect(f['leer.txt']).toHaveLength(0); expect(Buffer.from(z).includes(Buffer.from([0x50, 0x4b, 6, 6]))).toBe(false) })
