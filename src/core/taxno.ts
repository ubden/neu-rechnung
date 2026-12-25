/** Steuernummern im Format, das ELSTER erwartet: 13 Ziffern, die fünfte ist immer 0. Regeln und Prüfziffern nach der Beschreibung der Steuerverwaltung (download.elster.de). */
export const LANDS = {
  BW: 'Baden-Württemberg', BY: 'Bayern', BE: 'Berlin', BB: 'Brandenburg', HB: 'Bremen', HH: 'Hamburg', HE: 'Hessen', MV: 'Mecklenburg-Vorpommern', NI: 'Niedersachsen', NW: 'Nordrhein-Westfalen',
  RP: 'Rheinland-Pfalz', SL: 'Saarland', SN: 'Sachsen', ST: 'Sachsen-Anhalt', SH: 'Schleswig-Holstein', TH: 'Thüringen',
} as const
export type Land = keyof typeof LANDS
export const isLand = (s: unknown): s is Land => typeof s === 'string' && Object.hasOwn(LANDS, s)

/** Beginn der Bundesfinanzamtsnummer und Zahl der Ziffern, die auf Bescheiden stehen */
const START: Record<Land, [string, 10 | 11]> = { BW: ['28', 10], BY: ['9', 11], BE: ['11', 10], BB: ['3', 11], HB: ['24', 10], HH: ['22', 10], HE: ['26', 10], MV: ['4', 11], NI: ['23', 10], NW: ['5', 11], RP: ['27', 10], SL: ['1', 11], SN: ['3', 11], ST: ['3', 11], SH: ['21', 10], TH: ['4', 11] }
const BAVARIA = [0, 5, 4, 3, 0, 2, 7, 6, 5, 4, 3, 2], NORTH = [0, 0, 4, 3, 0, 2, 7, 6, 5, 4, 3, 2], LATE = [0, 0, 2, 9, 0, 8, 7, 6, 5, 4, 3, 2]
const ELEVEN: Partial<Record<Land, number[][]>> = { BY: [BAVARIA], BB: [BAVARIA], MV: [BAVARIA], SL: [BAVARIA], SN: [BAVARIA], ST: [BAVARIA], TH: [BAVARIA], HB: [NORTH], HH: [NORTH], NI: [LATE], BE: [LATE, [0, 0, 0, 0, 0, 7, 6, 5, 8, 4, 3, 2]] }
const sum = (d: number[], f: number[]) => f.reduce((s, x, i) => s + x * d[i], 0)
const root = (n: number): number => (n < 10 ? n : root([...String(n)].reduce((s, c) => s + Number(c), 0)))
/** Prüfziffern, die zu den ersten zwölf Stellen passen. Berlin kennt zwei Verfahren. */
function digits(land: Land, d: number[]): number[] {
  if (land === 'NW') return [sum(d, [0, 3, 2, 1, 0, 7, 6, 5, 4, 3, 2, 1]) % 11]
  if (land === 'RP') return [(10 - ([0, 0, 1, 2, 0, 1, 2, 1, 2, 1, 2, 1].reduce((s, f, i) => { const x = f * d[i]; return s + (x > 9 ? (x % 10) + 1 : x) }, 0) % 10)) % 10]
  if (land === 'BW' || land === 'HE' || land === 'SH') { const add = [0, 0, 9, 8, 0, 7, 6, 5, 4, 3, 2, 1], by = [0, 0, 512, 256, 0, 128, 64, 32, 16, 8, 4, 2]; return [(10 - (d.reduce((s, x, i) => s + (by[i] ? root(((x + add[i]) % 10) * by[i]) : 0), 0) % 10)) % 10] }
  return ELEVEN[land]!.map((f) => (11 - (sum(d, f) % 11)) % 11)
}
/** Land einer 13-stelligen Nummer. Manche Anfänge teilen sich mehrere Länder, sie rechnen dann gleich. */
const landsOf = (n: string): Land[] => (Object.keys(START) as Land[]).filter((l) => n.startsWith(START[l][0]) && (START[l][0].length === 2 || !/^(11|2)/.test(n)))
export const validTaxNo = (n: string): boolean => /^\d{4}0\d{8}$/.test(n) && landsOf(n).some((l) => digits(l, [...n.slice(0, 12)].map(Number)).includes(Number(n[12])))

/** Setzt eine Steuernummer vom Bescheid um. `undefined`, wenn sie nicht zu diesem Land passt. */
export function toElster(taxNumber: string, land: Land): string | undefined {
  let n = taxNumber.replace(/\D/g, '')
  if (n.length === 13) return n.startsWith(START[land][0]) && validTaxNo(n) ? n : undefined
  const [start, len] = START[land]
  // Hessen schreibt eine 0 davor, oft wird sie weggelassen.
  if (land === 'HE' && n.length === 11 && n.startsWith('0')) n = n.slice(1)
  if (n.length !== len) return undefined
  const fa = len === 10 ? 2 : 3, full = `${start}${n.slice(0, fa)}0${n.slice(fa)}`
  return digits(land, [...full.slice(0, 12)].map(Number)).includes(Number(full[12])) ? full : undefined
}

/** Länder je Anfang der Postleitzahl, das wahrscheinlichste zuerst */
const ZIP: [string, string][] = [
  ['01', 'SN BB'], ['02', 'SN BB'], ['03', 'BB SN'], ['04', 'SN BB TH ST'], ['06', 'ST SN TH'], ['07', 'TH SN'], ['08', 'SN TH'], ['09', 'SN'], ['10', 'BE'], ['12', 'BE BB'], ['13', 'BE BB'], ['14', 'BB BE'], ['15', 'BB BE'], ['16', 'BB MV'], ['17', 'MV BB'], ['18', 'MV'], ['19', 'MV BB NI'],
  ['20', 'HH'], ['21', 'HH NI SH MV'], ['22', 'HH SH'], ['23', 'SH MV'], ['24', 'SH'], ['25', 'SH'], ['26', 'NI'], ['27', 'NI HB HH'], ['28', 'HB NI'], ['29', 'NI ST'], ['30', 'NI'], ['31', 'NI'], ['32', 'NW NI'], ['33', 'NW NI'], ['34', 'HE NI NW'], ['35', 'HE'], ['36', 'HE TH'], ['37', 'NI TH HE NW'], ['38', 'NI ST'], ['39', 'ST BB'],
  ['4', 'NW NI'], ['50', 'NW'], ['51', 'NW RP'], ['52', 'NW'], ['53', 'NW RP'], ['54', 'RP'], ['55', 'RP HE'], ['56', 'RP'], ['57', 'NW RP HE'], ['58', 'NW'], ['59', 'NW'], ['60', 'HE'], ['61', 'HE'], ['63', 'HE BY'], ['64', 'HE BW'], ['65', 'HE RP'], ['66', 'SL RP'], ['67', 'RP'], ['68', 'BW HE'], ['69', 'BW HE'],
  ['7', 'BW BY'], ['88', 'BW BY'], ['89', 'BW BY'], ['8', 'BY'], ['96', 'BY TH'], ['97', 'BY BW'], ['98', 'TH BY'], ['99', 'TH HE ST'], ['9', 'BY'],
]
/** Findet Land und ELSTER-Format von selbst: Postleitzahl und Prüfziffer lassen meist nur eine Möglichkeit. */
export function findTaxNo(taxNumber: string | undefined, zip: string | undefined, land?: Land): { number: string; land: Land } | undefined {
  const t = taxNumber ?? '', near = (ZIP.find(([p]) => (zip ?? '').trim().startsWith(p))?.[1].split(' ') ?? []) as Land[], hit = (l: Land) => { const number = toElster(t, l); return number ? { number, land: l } : undefined }
  if (land) return hit(land)
  for (const l of near) { const h = hit(l); if (h) return h }
  const all = (Object.keys(LANDS) as Land[]).flatMap((l) => hit(l) ?? [])
  return all.length === 1 ? all[0] : undefined
}
