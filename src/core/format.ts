import { dec } from './calc.ts'
/** Deutsche Schreibweise aus exakten Dezimalwerten */
export function fmtNum(v: string, min = 2, max = min): string {
  const [i, f = ''] = dec(v).toFixed(max).split('.')
  const neg = i.startsWith('-'); const digits = neg ? i.slice(1) : i
  let frac = f; while (frac.length > min && frac.endsWith('0')) frac = frac.slice(0, -1)
  const s = digits.replace(/\B(?=(\d{3})+$)/g, '.') + (frac ? `,${frac}` : '')
  return neg && /[1-9]/.test(s) ? `-${s}` : s
}
export const fmtEur = (v: string): string => `${fmtNum(v)} €`
export const fmtDate = (iso?: string): string => (iso ? iso.split('-').reverse().join('.') : '')
