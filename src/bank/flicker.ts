/**
 * Blinkendes Bild für chipTAN (HHD 1.3 und 1.4). Der TAN-Generator liest es vom Bildschirm ab.
 * Aus der Angabe der Bank wird erst der Code mit Längen und Prüfziffern, daraus die Folge der fünf Balken.
 */
const digits = /^\d+$/
/** Entfernt die Klammer, in die manche Banken den Code setzen: CHLGUC, vier Stellen Länge, Code, CHLGTEXT, Text */
function bare(raw: string): string {
  const s = raw.replace(/\s/g, ''), at = s.indexOf('CHLGUC')
  if (at < 0) return s
  const n = Number(s.slice(at + 6, at + 10))
  return s.slice(at + 10, at + 10 + n)
}
interface Parts { control: string[]; start: string; data: string[]; old: boolean }
/** Zerlegt den Code. `lc`: Stellen der Gesamtlänge, `ld`: Stellen der Länge je Datenfeld. Passt eine Länge nicht, war es die falsche Lesart. */
function parts(code: string, lc: number, ld: number, old: boolean): Parts | null {
  if (!digits.test(code.slice(0, lc)) || Number(code.slice(0, lc)) !== code.length - lc) return null
  let s = code.slice(lc)
  const take = (n: number) => { const x = s.slice(0, n); if (x.length < n) throw new Error('kurz'); s = s.slice(n); return x }
  try {
    const head = take(2), ls = parseInt(head, old ? 10 : 16), control: string[] = []
    if (!old && ls & 0x80) for (let i = 0; i < 9; i++) { const c = take(2); control.push(c); if (!(parseInt(c, 16) & 0x80)) break }
    const start = take(ls & 0x3f), data: string[] = []
    if (!digits.test(start)) return null
    while (s && data.length < 3) { const n = take(ld); if (!digits.test(n) || !Number(n)) return null; data.push(take(Number(n))) }
    return s ? null : { control, start, data, old }
  } catch { return null }
}
const hex = (n: number) => n.toString(16).toUpperCase().padStart(2, '0')
/** Ziffern stehen gepackt, je zwei in einem Byte. Alles andere steht als Zeichen, und das Längenbyte sagt es. */
const field = (x: string, old: boolean): { head: string; body: string } => {
  if (digits.test(x)) { const b = x.length % 2 ? `${x}F` : x; return { head: hex(b.length / 2), body: b } }
  return { head: hex(x.length | (old ? 0x10 : 0x40)), body: [...x].map((c) => hex(c.charCodeAt(0))).join('') }
}
/** Der Code für den Generator, sonst `null`, wenn die Angabe der Bank keiner ist */
export function flickerCode(raw: string): string | null {
  const code = bare(raw), p = parts(code, 3, 2, false) ?? parts(code, 3, 3, false) ?? parts(code, 2, 2, true)
  if (!p) return null
  const start = field(p.start, p.old), data = p.data.map((x) => field(x, p.old)), control = p.control.join('')
  const body = `${hex((p.control.length ? 0x80 : 0) | (start.body.length / 2))}${control}${start.body}${data.map((d) => d.head + d.body).join('')}`
  // Luhn über die Inhalte ohne Längen, XOR über alles. Beide Prüfungen zählen halbe Bytes.
  const sum = [...control + start.body + data.map((d) => d.body).join('')].reduce((s, c, i) => { const v = parseInt(c, 16) * (i % 2 ? 2 : 1); return s + Math.floor(v / 10) + (v % 10) }, 0)
  const all = hex(body.length / 2 + 1) + body
  return `${all}${(10 - (sum % 10)) % 10}${[...all].reduce((x, c) => x ^ parseInt(c, 16), 0).toString(16).toUpperCase()}`
}
/** Die Bilder der Reihe nach, je fünf Balken von links: der Takt, dann vier Bit eines halben Bytes. Danach beginnt es von vorn. */
export function flickerFrames(code: string): boolean[][] {
  const all = `0FFF${code}`, out: boolean[][] = []
  for (let i = 0; i < all.length; i += 2) for (const c of [all[i + 1], all[i]]) { const v = parseInt(c, 16), bits = [1, 2, 4, 8].map((b) => !!(v & b)); out.push([true, ...bits], [false, ...bits]) }
  return out
}
