import { inflateRawSync } from 'node:zlib'

const text = (s: string) => s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(amp|lt|gt|quot|apos));/gi, (_, h?: string, d?: string, n?: string) => (h ? String.fromCodePoint(parseInt(h, 16)) : d ? String.fromCodePoint(Number(d)) : { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[n!.toLowerCase()]!))
function unpack(b: Buffer): (name: string) => string {
  const at = new Map<string, number>(), end = b.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]))
  if (end < 0) throw new Error('ZIP')
  let p = b.readUInt32LE(end + 16)
  for (let n = b.readUInt16LE(end + 10); n > 0; n--) { at.set(b.toString('utf8', p + 46, p + 46 + b.readUInt16LE(p + 28)), p); p += 46 + b.readUInt16LE(p + 28) + b.readUInt16LE(p + 30) + b.readUInt16LE(p + 32) }
  return (name) => {
    const c = at.get(name)
    if (c === undefined) return ''
    const h = b.readUInt32LE(c + 42), start = h + 30 + b.readUInt16LE(h + 26) + b.readUInt16LE(h + 28), raw = b.subarray(start, start + b.readUInt32LE(c + 20))
    return (b.readUInt16LE(c + 10) ? inflateRawSync(raw, { maxOutputLength: 100_000_000 }) : raw).toString('utf8')
  }
}
const pieces = (xml: string) => [...xml.replace(/<(?:\w+:)?rPh\b[\s\S]*?<\/(?:\w+:)?rPh>/g, '').matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([^<]*)</g)].map((m) => text(m[1])).join('')

/** Liest das erste Blatt einer Excel-Datei als Text. Zahlen kommen in deutscher Schreibweise, damit 1.234 nicht als Tausender gilt. */
export function readXlsx(bytes: Uint8Array): string[][] {
  const file = unpack(Buffer.from(bytes)), id = /<(?:\w+:)?sheet\s[^>]*\br:id="([^"]+)"/.exec(file('xl/workbook.xml'))?.[1]
  const rel = [...file('xl/_rels/workbook.xml.rels').matchAll(/<Relationship\s[^>]*>/g)].map((m) => m[0]).find((r) => r.includes(`Id="${id}"`)), target = rel && /Target="([^"]+)"/.exec(rel)?.[1]
  const sheet = file(target ? (target.startsWith('/') ? target.slice(1) : `xl/${target}`) : 'xl/worksheets/sheet1.xml'), shared = [...file('xl/sharedStrings.xml').matchAll(/<(?:\w+:)?si\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?si>)/g)].map((m) => pieces(m[1] ?? ''))
  const rows: string[][] = []
  for (const r of sheet.matchAll(/<(?:\w+:)?row\b[^>]*?>([\s\S]*?)<\/(?:\w+:)?row>/g)) {
    const row: string[] = []
    for (const c of r[1].matchAll(/<(?:\w+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
      const ref = /\br="([A-Z]+)\d+"/.exec(c[1])?.[1], type = /\bt="(\w+)"/.exec(c[1])?.[1], v = /<(?:\w+:)?v(?:\s[^>]*)?>([^<]*)</.exec(c[2] ?? '')?.[1] ?? ''
      const col = ref ? [...ref].reduce((s, x) => s * 26 + x.charCodeAt(0) - 64, 0) - 1 : row.length
      if (col > 500) continue
      while (row.length < col) row.push('')
      row[col] = (type === 's' ? shared[Number(v)] ?? '' : type === 'inlineStr' ? pieces(c[2] ?? '') : type === 'str' || type === 'b' ? text(v) : type === 'e' || !v ? '' : Number.isFinite(Number(v)) ? String(Number(Number(v).toPrecision(12))).replace('.', ',') : text(v)).trim()
    }
    if (row.some((x) => x)) rows.push(row)
  }
  return rows
}
