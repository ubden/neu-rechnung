/** Macht aus dem Foto eines Belegs ein PDF mit einer Seite. Das Bild selbst bleibt dabei Byte für Byte gleich. */
const starts = (b: Uint8Array, ...x: number[]): boolean => x.every((v, i) => b[i] === v)
const isJpeg = (b: Uint8Array): boolean => starts(b, 0xff, 0xd8, 0xff), isPng = (b: Uint8Array): boolean => starts(b, 0x89, 0x50, 0x4e, 0x47)
export const isPicture = (b: Uint8Array): boolean => isJpeg(b) || isPng(b)

/** Handys drehen das Bild nicht, sondern vermerken nur, wie es gehalten wurde. */
export function turn(b: Uint8Array): 0 | 90 | 180 | 270 {
  if (!isJpeg(b)) return 0
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
  for (let at = 2; at + 10 < b.length && b[at] === 0xff && b[at + 1] !== 0xda; at += 2 + v.getUint16(at + 2)) {
    if (b[at + 1] !== 0xe1 || v.getUint32(at + 4) !== 0x45786966) continue
    const t = at + 10; if (t + 8 > b.length) return 0
    const le = v.getUint16(t) === 0x4949, dir = t + v.getUint32(t + 4, le); if (dir + 2 > b.length) return 0
    for (let i = 0, p = dir + 2; i < v.getUint16(dir, le) && p + 12 <= b.length; i++, p += 12) if (v.getUint16(p, le) === 0x0112) return ({ 3: 180, 6: 90, 8: 270 } as const)[v.getUint16(p + 8, le)] ?? 0
    return 0
  }
  return 0
}

export async function photoPdf(b: Uint8Array): Promise<Uint8Array> {
  const { degrees, PDFDocument } = await import('@cantoo/pdf-lib')
  // Ohne Datum in den Angaben ergibt dasselbe Foto dasselbe PDF. So fällt auf, wenn es zweimal kommt.
  const pdf = await PDFDocument.create({ updateMetadata: false }), img = isPng(b) ? await pdf.embedPng(b) : await pdf.embedJpg(b), k = Math.min(1, 842 / Math.max(img.width, img.height)), w = img.width * k, h = img.height * k
  const page = pdf.addPage([w, h]); page.drawImage(img, { x: 0, y: 0, width: w, height: h }); page.setRotation(degrees(turn(b)))
  return pdf.save()
}
