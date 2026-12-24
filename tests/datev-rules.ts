/**
 * Feldregeln für den DATEV-Buchungsstapel (Kopf 700, Formatversion 13) in eigener Kurzschrift.
 * Grundlage: https://developer.datev.de/de/file-format/details/datev-format, geprüft am 24.12.2026.
 * t60 Text bis 60 Zeichen, w9 nur Buchstaben und Ziffern, n1-9 Ziffern, b8 Betrag mit 8 Vorkommastellen, ymd/dmy/dm/y Datum, =a|b feste Werte, - bleibt leer
 */
const HEAD = '="EXTF" =700 =21 ="Buchungsstapel" =13 stamp - w2 w25 w25 n4-7 n1-5 ymd =4|5|6|7|8 ymd ymd label initials =1|2 =0|30|40|50|64 =0|1 cur - ="" - - chart n0-4 - ="" t16'
const pairs = (n: number, a: string, b: string) => Array(n).fill(`${a} ${b}`).join(' ')
const BODY = `amount ="S"|"H" cur rate amount cur acc acc bu dm ref ref skonto t60 =0|1 w9 n3-3 n2-2 =0|1 t210 ${pairs(8, 't20', 't210')} kost kost qty t15 pct2 ="I"|"K"|"P"|"S" n1-3 n0-3 n1-1 n0-2 n0-3 ${pairs(20, 't20', 't210')} n0-8 b8 n0-2 w10 y dmy n1-1 t30 iso n0-4 iso n0-3 pct n4-8 iso t36 dmy t35 =0|1 t76 n4-4 t11 t20 dmy t30 n1-2 =0|1 dmy dmy dmy ="0"|"1" pct iso t50 n1-1 t15 pct2 n1-9`
const FIX: Record<string, string> = {
  stamp: '20\\d{2}(0[1-9]|1[0-2])(0[1-9]|[12]\\d|3[01])([01]\\d|2[0-3])[0-5]\\d[0-5]\\d{4}', ymd: '20\\d{2}(0[1-9]|1[0-2])(0[1-9]|[12]\\d|3[01])', dmy: '(0[1-9]|[12]\\d|3[01])(0[1-9]|1[0-2])20\\d{2}',
  dm: '(0[1-9]|[12]\\d|3[01])(0[1-9]|1[0-2])', y: '20\\d{2}', label: '"[\\w.\\-/ ]{0,30}"', initials: '"([A-Z]{2}){0,2}"', cur: '"[A-Z]{3}"', iso: '"[A-Z]{2}"', acc: '(?!0+$)\\d{1,9}', amount: '(?!0+,00$)\\d{1,10},\\d{2}',
  rate: '[1-9]\\d{0,3},\\d{2,6}', ref: '"[\\w$&%*+\\-/]{0,36}"', qty: '\\d{12},\\d{4}', pct: '\\d{1,2},\\d{2}', pct2: '\\d{2},\\d{2}', skonto: '[1-9]\\d{0,7},\\d{2}', kost: '"[\\w ]{0,36}"', bu: '"\\d{4}"', chart: '"(\\d{2}){0,2}"', '-': '',
}
const compile = (s: string) => s.split(/ (?=[^ ])/).map((x) => {
  const n = /^([twnb])(\d+)(?:-(\d+))?$/.exec(x)
  const src = FIX[x] ?? (x.startsWith('=') ? `(${x.slice(1)})` : n ? { t: `"([^"]|""){0,${n[2]}}"`, w: `"\\w{0,${n[2]}}"`, n: `\\d{${n[2]},${n[3]}}`, b: `\\d{1,${n[2]}},\\d{2}` }[n[1] as 't'] : undefined)
  if (src === undefined) throw new Error(`Unbekannte Regel ${x}`)
  return new RegExp(`^${src}$`)
})
export const HEAD_RULES = compile(HEAD), BODY_RULES = compile(BODY)
/** Textfelder brauchen auch leer Anführungszeichen, Zahlen und Datumsfelder dürfen keine haben. */
const isText = (r: RegExp) => /^\^\(?"/.test(r.source)
const MUST_HEAD = [1, 2, 3, 4, 5, 6, 11, 12, 13, 14, 15, 16], MUST_BODY = [1, 2, 7, 8, 10, 11]

const split = (line: string): string[] => { const out: string[] = []; let cur = '', quoted = false; for (const c of line) { if (c === '"') quoted = !quoted; if (c === ';' && !quoted) { out.push(cur); cur = '' } else cur += c } return [...out, cur] }
/** Prüft eine fertige Datei so streng wie die Formatbeschreibung und liefert alle Verstöße. */
export function checkBatch(bytes: Uint8Array): { problems: string[]; rows: string[][]; header: string[] } {
  const text = new TextDecoder('windows-1252').decode(bytes), lines = text.split('\r\n'), problems: string[] = []
  if (lines.pop() !== '' || /[^\r]\n|\r[^\n]/.test(text)) problems.push('Zeilenende')
  const fields = (where: string, f: string[], rules: RegExp[], must: number[]) => {
    if (f.length !== rules.length) problems.push(`${where}: ${f.length} statt ${rules.length} Felder`)
    rules.forEach((r, i) => { const v = f[i] ?? '', empty = v === '' || v === '""'; if (empty ? must.includes(i + 1) : !r.test(v)) problems.push(`${where} Feld ${i + 1}: ${v || 'leer'}`); if (empty && where !== 'Kopf' && isText(r) !== (v === '""')) problems.push(`${where} Feld ${i + 1}: Anführungszeichen`) })
  }
  const header = split(lines[0]), rows = lines.slice(2).map(split), len = Number(header[13])
  fields('Kopf', header, HEAD_RULES, MUST_HEAD)
  if (split(lines[1]).length !== BODY_RULES.length) problems.push('Überschriften')
  rows.forEach((f, i) => {
    fields(`Satz ${i + 1}`, f, BODY_RULES, MUST_BODY)
    if (f[6].length !== len + 1) problems.push(`Satz ${i + 1}: Personenkonto ${f[6]}`)
    if (f[7].length !== len) problems.push(`Satz ${i + 1}: Sachkonto ${f[7]}`)
    const md = f[9].slice(2) + f[9].slice(0, 2), y = Number(header[12].slice(0, 4)) + (md < header[12].slice(4) ? 1 : 0)
    if (`${y}${md}` < header[14] || `${y}${md}` > header[15]) problems.push(`Satz ${i + 1}: Belegdatum ${f[9]} außerhalb des Zeitraums`)
  })
  return { problems, rows, header }
}
