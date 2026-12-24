/** Prüfungen für IBAN, USt-IdNr. und Leitweg-ID */
const mod97 = (s: string): number => {
  let r = 0
  for (const c of s) r = Number(`${r}${/[A-Z]/.test(c) ? c.charCodeAt(0) - 55 : c}`) % 97
  return r
}
export const cleanIban = (v = ''): string => v.replace(/\s/g, '').toUpperCase()
export const formatIban = (v = ''): string => cleanIban(v).replace(/(.{4})(?=.)/g, '$1 ')
export function isIban(v = ''): boolean {
  const s = cleanIban(v)
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(s)) return false
  if (s.startsWith('DE') && s.length !== 22) return false
  return mod97(s.slice(4) + s.slice(0, 4)) === 1
}
export const isBic = (v = ''): boolean => /^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(v.replace(/\s/g, '').toUpperCase())

export const cleanVatId = (v = ''): string => v.replace(/[\s.\-]/g, '').toUpperCase()
/** Deutsche USt-IdNr. mit Prüfziffer (ISO 7064 MOD 11,10), sonst nur Formatprüfung */
export function isVatId(v = ''): boolean {
  const s = cleanVatId(v)
  if (!/^[A-Z]{2}[A-Z0-9+*]{2,13}$/.test(s)) return false
  if (!s.startsWith('DE')) return true
  if (!/^DE\d{9}$/.test(s)) return false
  let p = 10
  for (const c of s.slice(2, 10)) {
    let q = (Number(c) + p) % 10
    if (q === 0) q = 10
    p = (2 * q) % 11
  }
  return (11 - p) % 10 === Number(s[10])
}

/** Leitweg-ID: Grobadressierung[-Feinadressierung]-Prüfziffer, Prüfung MOD 97-10 */
export function isLeitwegId(v = ''): boolean {
  const s = v.trim().toUpperCase()
  if (!/^\d{2,12}(-[A-Z0-9]{1,30})?-\d{2}$/.test(s)) return false
  return mod97(s.replace(/-/g, '')) === 1
}
export const isEmail = (v = ''): boolean => /^[^@\s,;<>]+@[^@\s,;<>]+\.[^@\s,;<>.]{2,}$/.test(v.trim())
