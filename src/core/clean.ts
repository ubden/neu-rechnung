/** Nullzeichen und halbe Zeichenpaare nimmt PostgreSQL nicht an. Sie stehen nur in beschädigten oder absichtlich verstümmelten Texten, etwa im Namen eines Mailanhangs. */
export const clean = (s: string): string => (s.includes('\0') ? s.replaceAll('\0', '') : s).toWellFormed()
/** Dasselbe für jeden Text, der in einem Wert steckt */
export function cleanAll<T>(v: T): T {
  if (typeof v === 'string') return clean(v) as T
  if (Array.isArray(v)) return v.map((x) => cleanAll(x)) as T
  if (!v || typeof v !== 'object' || Object.getPrototypeOf(v) !== Object.prototype) return v
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, cleanAll(x)])) as T
}
