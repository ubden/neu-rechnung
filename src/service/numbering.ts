/** Nummernformate mit {YYYY}, {YY}, {MM} und genau einem Zähler {N…}. */
const COUNTER = /\{(N{1,8})\}/g
export const validFormat = (f: string): boolean => (f.match(COUNTER) ?? []).length === 1 && /^[A-Za-z0-9\-/_.{}]{3,40}$/.test(f) && !/\{(?!YYYY\}|YY\}|MM\}|N{1,8}\})/.test(f)
const dates = (f: string, date: string) => f.replaceAll('{YYYY}', date.slice(0, 4)).replaceAll('{YY}', date.slice(2, 4)).replaceAll('{MM}', date.slice(5, 7))
export const formatNumber = (f: string, date: string, seq: number): string => dates(f, date).replace(COUNTER, (_, n: string) => String(seq).padStart(n.length, '0'))
/** Der Zähler beginnt neu, sobald sich der Teil vor oder nach dem Zähler ändert (z. B. ein neues Jahr). */
export const sequenceKey = (series: string, f: string, date: string): string => `${series}:${dates(f, date).replace(COUNTER, '#')}`
