/** Kleiner XML-Erzeuger. Leere Werte werden weggelassen, Text wird immer maskiert. */
export type Node = string | false | undefined | null | Node[]
// eslint-disable-next-line no-control-regex
const CTRL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g
export const esc = (s: string): string =>
  s.replace(CTRL, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const flat = (n: Node): string => (Array.isArray(n) ? n.map(flat).join('') : n || '')
/** Element mit Kindern, entfällt ohne Inhalt */
export const el = (name: string, ...children: Node[]): string => { const c = flat(children); return c ? `<${name}>${c}</${name}>` : '' }
/** Textelement, entfällt ohne Wert */
export const tx = (name: string, value: string | undefined | null, attrs: Record<string, string | undefined> = {}): string => {
  if (value === undefined || value === null || value === '') return ''
  const a = Object.entries(attrs).filter(([, v]) => v !== undefined).map(([k, v]) => ` ${k}="${esc(v!)}"`).join('')
  return `<${name}${a}>${esc(value)}</${name}>`
}
export function pretty(xml: string): string {
  let depth = 0
  return xml.replace(/></g, '>\n<').split('\n').map((line) => {
    if (/^<\//.test(line)) depth--
    const out = '  '.repeat(Math.max(depth, 0)) + line
    if (/^<[^!?/][^>]*[^/]>$/.test(line) && !/<\//.test(line)) depth++
    return out
  }).join('\n')
}
