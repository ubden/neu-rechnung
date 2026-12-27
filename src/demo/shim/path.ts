const tidy = (p: string) => { const root = p.startsWith('/'), out: string[] = []; for (const s of p.split('/')) { if (s === '..') out.pop(); else if (s && s !== '.') out.push(s) } return (root ? '/' : '') + out.join('/') }
export const join = (...p: string[]): string => tidy(p.filter(Boolean).join('/')) || '.'
export const basename = (p: string): string => p.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? ''
export const dirname = (p: string): string => { const i = p.lastIndexOf('/'); return i > 0 ? p.slice(0, i) : i === 0 ? '/' : '.' }
