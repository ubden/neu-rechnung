/** Name und Inhalt einer Datei, wie sie an den Dienst geht */
export interface FileIn { name: string; bytes: Uint8Array }
export const isPdfName = (n: string): boolean => /\.pdf$/i.test(n)
export const isPhotoName = (n: string): boolean => /\.(png|jpe?g|webp|gif|bmp|avif|heic|heif)$/i.test(n)
const KEEP = /\.(png|jpe?g|webp)$/i
/** Fotos vom Handy sind oft über 5 MB groß. 2400 Pixel reichen, um auch kleine Schrift zu lesen. */
export async function photo(f: FileIn, maxPx = 2400, keep = KEEP): Promise<FileIn> {
  const img = await createImageBitmap(new Blob([f.bytes.slice()])), k = Math.min(1, maxPx / Math.max(img.width, img.height))
  if (k === 1 && keep.test(f.name) && f.bytes.length < 3e6) return f
  const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k)
  const g = c.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height)
  const b = await new Promise<Blob | null>((ok) => { c.toBlob(ok, 'image/jpeg', 0.85) })
  return b ? { name: f.name.replace(/\.[^.]+$/, '') + '.jpg', bytes: new Uint8Array(await b.arrayBuffer()) } : f
}
