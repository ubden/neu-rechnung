/** Passwörter stehen nur als scrypt-Prüfsumme in der Datenbank. */
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { AppError } from '../core/errors.ts'

/** Rund 32 MB und einige Zehntelsekunden je Versuch. Raten wird damit teuer, Anmelden bleibt schnell. */
const N = 2 ** 15, R = 8, P = 3
let line: Promise<unknown> = Promise.resolve(), waiting = 0
/** Immer nur eine Berechnung zugleich, sonst ließe sich der Speicher mit vielen Anmeldungen füllen. */
async function derive(pw: string, salt: Buffer, n: number, r: number, p: number): Promise<Buffer> {
  if (waiting >= 40) throw new AppError('server_busy')
  waiting++
  const work = () => new Promise<Buffer>((ok, no) => { scrypt(pw.normalize('NFKC'), salt, 32, { N: n, r, p, maxmem: 256 * n * r }, (e, k) => { if (e) no(e); else ok(k) }) })
  const run = line.then(work)
  line = run.catch(() => undefined)
  try { return await run } finally { waiting-- }
}
export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16)
  return ['scrypt', N, R, P, salt.toString('base64'), (await derive(pw, salt, N, R, P)).toString('base64')].join('$')
}
const NOBODY = ['scrypt', N, R, P, Buffer.alloc(16).toString('base64'), Buffer.alloc(32).toString('base64')].join('$')
/** Ohne Konto wird genauso lange gerechnet. Die Antwortzeit verrät also nicht, ob es den Namen gibt. */
export async function samePassword(pw: string, stored: string | null): Promise<boolean> {
  const [, n, r, p, salt, hash] = (stored ?? NOBODY).split('$')
  const k = await derive(pw, Buffer.from(salt, 'base64'), Number(n), Number(r), Number(p))
  return timingSafeEqual(k, Buffer.from(hash, 'base64')) && stored !== null
}
const COMMON = /^(pass?wor[dt]|kennwort|rechnung|neu-?rechnung|qwert[zy]|admin|hallo|willkommen|geheim|12345|abcde|iloveyou|sifre|parola)/i
/** Länge zählt mehr als Sonderzeichen. Abgelehnt wird nur, was jeder zuerst versucht. */
export function checkPassword(pw: string, login: string, name: string): void {
  if (pw.length < 10) throw new AppError('pw_short')
  if (pw.length > 200) throw new AppError('pw_long')
  const low = pw.toLowerCase(), own = [login.split('@')[0], ...name.split(/\s+/)].filter((x) => x.length >= 4).map((x) => x.toLowerCase())
  if (new Set(low).size < 5 || (COMMON.test(pw) && pw.length < 16) || own.some((x) => low.includes(x) && low.length - x.length < 8)) throw new AppError('pw_easy')
}
/** Bremst Rateversuche. Nach einigen Fehlern verdoppelt sich die Wartezeit bis zu einer Viertelstunde. */
export class Brake {
  private seen = new Map<string, { n: number; until: number; last: number }>()
  private free: number; private now: () => number
  constructor(free = 5, now: () => number = Date.now) { this.free = free; this.now = now }
  /** Sekunden, die noch zu warten sind */
  wait(key: string): number { const x = this.seen.get(key); return x && x.until > this.now() ? Math.ceil((x.until - this.now()) / 1000) : 0 }
  fail(key: string): void {
    const t = this.now()
    if (this.seen.size > 5000) for (const [k, x] of this.seen) if (x.last < t - 3_600_000) this.seen.delete(k)
    const x = this.seen.get(key), n = x && x.last > t - 3_600_000 ? x.n + 1 : 1
    this.seen.set(key, { n, last: t, until: n < this.free ? 0 : t + Math.min(900_000, 5_000 * 2 ** (n - this.free)) })
  }
  ok(key: string): void { this.seen.delete(key) }
}
