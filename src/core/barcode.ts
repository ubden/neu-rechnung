/** Strichcodes als Folge von Balkenbreiten. Gezeichnet wird erst im PDF, damit jeder Balken eine exakte Fläche bleibt. */
export interface Barcode {
  /** Breiten in Modulen, abwechselnd Balken und Lücke, beginnend mit einem Balken */
  bars: number[]
  /** Breite ohne Ruhezonen */
  modules: number
  /** Ruhezonen links und rechts in Modulen */
  quiet: [number, number]
  /** Klarschrift unter dem Code */
  text: string
  type: 'EAN13' | 'EAN8' | 'CODE128'
}

export const checkDigit = (digits: string): string => {
  let sum = 0
  for (let i = 0; i < digits.length; i++) sum += Number(digits[digits.length - 1 - i]) * (i % 2 ? 1 : 3)
  return String((10 - (sum % 10)) % 10)
}
export const cleanCode = (s?: string): string => (s ?? '').trim().replace(/^(\d[\d\s-]*\d)$/, (m) => m.replace(/[\s-]/g, ''))
/** GTIN mit 8, 12, 13 oder 14 Stellen und richtiger Prüfziffer (früher EAN und UPC) */
export const isGtin = (s?: string): boolean => { const c = cleanCode(s); return /^(\d{8}|\d{12,14})$/.test(c) && checkDigit(c.slice(0, -1)) === c.slice(-1) }
/** Vergleichsform. Manche Scanner lassen führende Nullen weg oder ergänzen sie. */
export const codeKey = (s?: string): string => { const c = cleanCode(s); return /^\d+$/.test(c) ? c.replace(/^0+(?=\d)/, '') : c.toLocaleLowerCase('de') }
/** Eigene Nummer für Artikel ohne GTIN. Der Bereich 20 ist bei GS1 für die Verwendung im eigenen Haus reserviert. */
export const ownCode = (productId: number): string => { const d = `20${String(productId).padStart(10, '0')}`; return d + checkDigit(d) }

const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011']
const flip = (s: string) => [...s].map((c) => (c === '1' ? '0' : '1')).join('')
const R = L.map(flip), G = R.map((s) => [...s].reverse().join(''))
/** Welche der sechs linken Ziffern aus Satz G kommen. Daraus liest der Scanner die erste Ziffer. */
const FIRST = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL']
const widths = (bits: string): number[] => { const out: number[] = []; let last = ''; for (const b of bits) { if (b === last) out[out.length - 1]++; else out.push(1); last = b } return out }

function ean(code: string): Barcode {
  if (code.length === 8) {
    const bits = `101${[...code.slice(0, 4)].map((d) => L[+d]).join('')}01010${[...code.slice(4)].map((d) => R[+d]).join('')}101`
    return { bars: widths(bits), modules: 67, quiet: [7, 7], text: code, type: 'EAN8' }
  }
  const c = code.padStart(13, '0'), set = FIRST[+c[0]]
  const bits = `101${[...c.slice(1, 7)].map((d, i) => (set[i] === 'L' ? L : G)[+d]).join('')}01010${[...c.slice(7)].map((d) => R[+d]).join('')}101`
  return { bars: widths(bits), modules: 95, quiet: [11, 7], text: c, type: 'EAN13' }
}

/** Balkenmuster nach ISO/IEC 15417, Wert 0 bis 106 */
const C128 = ('212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 311141 411131 211412 211214 211232 2331112').split(' ')
const TO_C = 99, TO_B = 100, START_B = 104, START_C = 105, STOP = 106
/** Code 128 mit den Sätzen B und C. Ziffernfolgen ab vier Stellen werden paarweise und damit halb so breit geschrieben. */
export function code128Values(text: string): number[] {
  const run = (i: number) => /^\d*/.exec(text.slice(i))![0].length, out: number[] = []
  let i = 0, set: 'B' | 'C' = run(0) >= 4 || (run(0) === text.length && text.length === 2) ? 'C' : 'B'
  // Eine ungerade Ziffernfolge am Anfang beginnt mit einem Zeichen in B.
  if (set === 'C' && run(0) % 2 && run(0) === text.length) set = 'B'
  out.push(set === 'C' ? START_C : START_B)
  while (i < text.length) {
    if (set === 'C') { if (run(i) >= 2) { out.push(Number(text.slice(i, i + 2))); i += 2 } else { out.push(TO_B); set = 'B' } continue }
    const n = run(i)
    if (n % 2 === 0 && (n >= 6 || (n >= 4 && i + n === text.length))) { out.push(TO_C); set = 'C'; continue }
    out.push(text.charCodeAt(i) - 32); i++
  }
  out.push(out.reduce((s, v, k) => s + v * Math.max(1, k), 0) % 103, STOP)
  return out
}
/** Was sich als Strichcode drucken lässt: GTIN oder bis zu 40 Zeichen aus dem ASCII-Bereich */
export function barcode(raw?: string): Barcode | null {
  const code = cleanCode(raw)
  if (isGtin(code) && code.length !== 14) return ean(code)
  if (!code || code.length > 40 || !/^[\x20-\x7e]+$/.test(code)) return null
  const bars = code128Values(code).flatMap((v) => [...C128[v]].map(Number))
  return { bars, modules: bars.reduce((s, n) => s + n, 0), quiet: [10, 10], text: code, type: 'CODE128' }
}
