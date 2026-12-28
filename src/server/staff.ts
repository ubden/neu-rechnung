/** Konten, Rollen, Sitzungen und Einladungen der ganzen Installation. Was in einer Firma passiert, steht im Protokoll dieser Firma. */
import { createHash, randomBytes } from 'node:crypto'
import { AppError } from '../core/errors.ts'
import type { Raw } from '../db/db.ts'
import { complete, isRole, RIGHTS, ROLES, type Me, type Right } from '../service/rights.ts'
import type { Secrets } from '../service/app.ts'
import { checkPassword, hashPassword, samePassword } from './password.ts'
import { matchCode, newSecret, otpUri } from './totp.ts'

const STEPS = [
  `
  CREATE TABLE firms (id TEXT PRIMARY KEY, name TEXT NOT NULL, created_at TEXT NOT NULL);
  CREATE TABLE users (
    id TEXT PRIMARY KEY, login TEXT NOT NULL UNIQUE, name TEXT NOT NULL, password TEXT, totp TEXT, totp_step INTEGER NOT NULL DEFAULT 0, codes TEXT NOT NULL DEFAULT '[]',
    admin INTEGER NOT NULL DEFAULT 0, off INTEGER NOT NULL DEFAULT 0, prefs TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL, last_at TEXT
  );
  CREATE TABLE members (user_id TEXT NOT NULL REFERENCES users(id), firm TEXT NOT NULL REFERENCES firms(id), role TEXT NOT NULL, years TEXT, until TEXT, PRIMARY KEY (user_id, firm));
  CREATE TABLE roles (id TEXT PRIMARY KEY, name TEXT NOT NULL, rights TEXT NOT NULL);
  CREATE TABLE sessions (hash TEXT PRIMARY KEY, id TEXT NOT NULL, user_id TEXT NOT NULL REFERENCES users(id), firm TEXT, keep INTEGER NOT NULL, agent TEXT NOT NULL, created_at TEXT NOT NULL, seen_at TEXT NOT NULL, until TEXT NOT NULL);
  CREATE INDEX sessions_user ON sessions(user_id);
  CREATE TABLE links (hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), until TEXT NOT NULL);
  `,
]

export interface User { id: string; login: string; name: string; admin: boolean; off: boolean; /** Hat schon ein Passwort */ active: boolean; totp: boolean; prefs: { uiLanguage?: 'de' | 'en' | 'tr'; theme?: 'system' | 'light' | 'dark' }; lastAt: string | null }
export interface Member { firm: string; role: string; years?: number[]; until?: string }
export interface OwnRole { id: string; name: string; rights: Right[] }
export interface Session { id: string; hash: string; userId: string; firm: string | null; keep: boolean; agent: string; createdAt: string; seenAt: string; until: string }
interface UserRow { id: string; login: string; name: string; password: string | null; totp: string | null; totp_step: number; codes: string; admin: number; off: number; prefs: string; last_at: string | null }

const HOUR = 3_600_000, DAY = 24 * HOUR
const sha = (s: string) => createHash('sha256').update(s).digest('hex'), iso = (ms: number) => new Date(ms).toISOString(), newId = () => randomBytes(4).toString('hex')
const token = () => randomBytes(32).toString('base64url')
const user = (r: UserRow): User => ({ id: r.id, login: r.login, name: r.name, admin: !!r.admin, off: !!r.off, active: !!r.password, totp: !!r.totp, prefs: JSON.parse(r.prefs) as User['prefs'], lastAt: r.last_at })
const session = (r: Record<string, never>): Session => ({ id: r.id, hash: r.hash, userId: r.user_id, firm: r.firm, keep: !!r.keep, agent: r.agent, createdAt: r.created_at, seenAt: r.seen_at, until: r.until })
/** Gut lesbar und ohne Zeichen, die man verwechselt */
export const easyCode = (groups: number): string => Array.from({ length: groups }, () => Array.from(randomBytes(4), (b) => 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[b % 31]).join('')).join('-')
const plainCode = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '')

export class Staff {
  private raw: Raw; private secrets: Secrets; private now: () => number
  /** Einmalcode für das erste Konto. Er steht nur im Protokoll des Servers und gilt bis zum nächsten Start. */
  readonly setupCode: string | null
  constructor(raw: Raw, secrets: Secrets, now: () => number = Date.now) {
    this.raw = raw; this.secrets = secrets; this.now = now
    const v = Number((raw.prepare('PRAGMA user_version').get() as { user_version: number }).user_version)
    if (v > STEPS.length) throw new AppError('db_newer')
    for (let i = v; i < STEPS.length; i++) this.tx(() => { raw.exec(STEPS[i]); raw.exec(`PRAGMA user_version = ${i + 1}`) })
    raw.ready?.()
    this.setupCode = this.empty() ? easyCode(3) : null
  }
  private all<T>(sql: string, ...p: unknown[]): T[] { return this.raw.prepare(sql).all(...p) as T[] }
  private get<T>(sql: string, ...p: unknown[]): T | undefined { return this.raw.prepare(sql).get(...p) as T | undefined }
  private run(sql: string, ...p: unknown[]): void { this.raw.prepare(sql).run(...p) }
  private tx<T>(f: () => T): T { this.raw.exec('BEGIN IMMEDIATE'); try { const r = f(); this.raw.exec('COMMIT'); return r } catch (e) { this.raw.exec('ROLLBACK'); throw e } }

  // ---- Firmen ----
  firms(): { id: string; name: string }[] { return this.all('SELECT id, name FROM firms ORDER BY created_at, id') }
  firmAdd(owner: string): string { const id = newId(); this.tx(() => { this.run('INSERT INTO firms (id, name, created_at) VALUES (?,?,?)', id, '', iso(this.now())); this.run("INSERT INTO members (user_id, firm, role) VALUES (?,?,'owner')", owner, id) }); return id }
  firmName(id: string, name: string): void { this.run('UPDATE firms SET name = ? WHERE id = ? AND name <> ?', name, id, name) }
  firmDrop(id: string): void { this.tx(() => { this.run('DELETE FROM members WHERE firm = ?', id); this.run('UPDATE sessions SET firm = NULL WHERE firm = ?', id); this.run('DELETE FROM firms WHERE id = ?', id) }) }

  // ---- Konten ----
  empty(): boolean { return !this.get('SELECT 1 AS x FROM users LIMIT 1') }
  private row(id: string): UserRow { const r = this.get<UserRow>('SELECT * FROM users WHERE id = ?', id); if (!r) throw new AppError('not_found'); return r }
  user(id: string): User { return user(this.row(id)) }
  byLogin(login: string): User | undefined { const r = this.get<UserRow>('SELECT * FROM users WHERE login = ?', login.trim().toLowerCase()); return r && user(r) }
  users(): User[] { return this.all<UserRow>('SELECT * FROM users ORDER BY lower(name), id').map(user) }
  private insert(login: string, name: string, password: string | null, admin: boolean): string {
    const l = login.trim().toLowerCase(), n = name.trim().replace(/\s+/g, ' ')
    if (!n || n.length > 80) throw new AppError('required', 'name')
    if (!/^[^\s"'<>\\]{2,120}$/.test(l)) throw new AppError('login_invalid')
    if (this.byLogin(l)) throw new AppError('login_taken')
    const id = newId(); this.run('INSERT INTO users (id, login, name, password, admin, created_at) VALUES (?,?,?,?,?,?)', id, l, n, password, admin ? 1 : 0, iso(this.now())); return id
  }
  /** Legt das erste Konto an. Es verwaltet die ganze Installation. */
  async setup(x: { code: string; name: string; login: string; password: string }): Promise<User> {
    if (!this.setupCode || !this.empty()) throw new AppError('setup_done')
    if (plainCode(x.code) !== plainCode(this.setupCode)) throw new AppError('setup_code')
    checkPassword(x.password, x.login, x.name); const hash = await hashPassword(x.password)
    return this.tx(() => { if (!this.empty()) throw new AppError('setup_done'); return this.user(this.insert(x.login, x.name, hash, true)) })
  }
  /** Neues Konto ohne Passwort. Das vergibt die Person über ihren Link selbst. */
  add(login: string, name: string): User { return this.tx(() => this.user(this.insert(login, name, null, false))) }
  /** Nimmt ein eben angelegtes, noch nie benutztes Konto zurück. */
  forget(id: string): void { if (!this.user(id).active && !this.members(id).length) this.tx(() => { this.run('DELETE FROM links WHERE user_id = ?', id); this.run('DELETE FROM users WHERE id = ?', id) }) }
  rename(id: string, name: string): void { const n = name.trim().replace(/\s+/g, ' '); if (!n || n.length > 80) throw new AppError('required', 'name'); this.run('UPDATE users SET name = ? WHERE id = ?', n, id) }
  prefs(id: string, p: User['prefs']): void { this.run('UPDATE users SET prefs = ? WHERE id = ?', JSON.stringify({ ...this.user(id).prefs, ...p }), id) }
  /** Mindestens ein nutzbares Verwalterkonto bleibt immer übrig. */
  private keepAdmin(id: string): void { if (!this.get('SELECT 1 AS x FROM users WHERE admin = 1 AND off = 0 AND password IS NOT NULL AND id <> ?', id)) throw new AppError('last_admin') }
  setAdmin(id: string, on: boolean): void { if (!on) this.keepAdmin(id); this.run('UPDATE users SET admin = ? WHERE id = ?', on ? 1 : 0, id) }
  /** Sperrt ein Konto. Gelöscht wird es nicht, sonst wüsste im Protokoll niemand mehr, wer gemeint ist. */
  setOff(id: string, off: boolean): void { if (off && this.user(id).admin) this.keepAdmin(id); this.tx(() => { this.run('UPDATE users SET off = ? WHERE id = ?', off ? 1 : 0, id); if (off) { this.run('DELETE FROM sessions WHERE user_id = ?', id); this.run('DELETE FROM links WHERE user_id = ?', id) } }) }

  // ---- Zugang zu Firmen ----
  members(userId: string): Member[] { return this.all<Record<string, never>>('SELECT * FROM members WHERE user_id = ?', userId).map((r) => this.member(r)) }
  inFirm(firm: string): (Member & { userId: string })[] { return this.all<Record<string, never>>('SELECT * FROM members WHERE firm = ?', firm).map((r) => ({ ...this.member(r), userId: r.user_id })) }
  private member(r: Record<string, never>): Member { return { firm: r.firm, role: r.role, ...(r.years ? { years: JSON.parse(r.years) as number[] } : {}), ...(r.until ? { until: r.until } : {}) } }
  /** Der Zugang einer Person zu einer Firma, solange er gilt */
  access(userId: string, firm: string): Member | undefined { const m = this.members(userId).find((x) => x.firm === firm); return m && (!m.until || m.until >= iso(this.now()).slice(0, 10)) ? m : undefined }
  private owners(firm: string, without: string): boolean { return this.inFirm(firm).some((m) => m.role === 'owner' && m.userId !== without && !m.until && !this.user(m.userId).off && this.user(m.userId).active) }
  setMember(userId: string, m: Member): void {
    this.user(userId)
    if (!isRole(m.role) && !this.roles().some((r) => r.id === m.role)) throw new AppError('not_found')
    if (m.until && !/^\d{4}-\d\d-\d\d$/.test(m.until)) throw new AppError('required', 'until')
    // Eine Prüfung sieht nur ihren Zeitraum, und ihr Zugang endet von selbst.
    if (m.role === 'auditor' && (!m.years?.length || !m.until)) throw new AppError('auditor_limits')
    if (m.years?.some((y) => !Number.isInteger(y) || y < 1990 || y > 2100)) throw new AppError('auditor_limits')
    if ((m.role !== 'owner' || m.until) && this.members(userId).some((x) => x.firm === m.firm && x.role === 'owner') && !this.owners(m.firm, userId)) throw new AppError('last_owner')
    this.run('INSERT INTO members (user_id, firm, role, years, until) VALUES (?,?,?,?,?) ON CONFLICT (user_id, firm) DO UPDATE SET role = excluded.role, years = excluded.years, until = excluded.until', userId, m.firm, m.role, m.years?.length ? JSON.stringify([...new Set(m.years)].sort()) : null, m.until ?? null)
  }
  dropMember(userId: string, firm: string): void { if (this.members(userId).some((x) => x.firm === firm && x.role === 'owner') && !this.owners(firm, userId)) throw new AppError('last_owner'); this.tx(() => { this.run('DELETE FROM members WHERE user_id = ? AND firm = ?', userId, firm); this.run('UPDATE sessions SET firm = NULL WHERE user_id = ? AND firm = ?', userId, firm) }) }

  // ---- Rollen ----
  roles(): OwnRole[] { return this.all<{ id: string; name: string; rights: string }>('SELECT * FROM roles ORDER BY lower(name), id').map((r) => ({ id: r.id, name: r.name, rights: complete((JSON.parse(r.rights) as Right[]).filter((x) => RIGHTS.includes(x))) })) }
  rightsOf(role: string): Right[] { return isRole(role) ? [...ROLES[role]] : this.roles().find((r) => r.id === role)?.rights ?? [] }
  saveRole(x: { id?: string; name: string; rights: Right[] }): string {
    const name = x.name.trim(), rights = complete(x.rights.filter((r) => RIGHTS.includes(r)))
    if (!name || name.length > 60) throw new AppError('required', 'name')
    if (!rights.length) throw new AppError('role_empty')
    if (x.id !== undefined && !this.roles().some((r) => r.id === x.id)) throw new AppError('not_found')
    const id = x.id ?? `r${newId()}`; this.run('INSERT INTO roles (id, name, rights) VALUES (?,?,?) ON CONFLICT (id) DO UPDATE SET name = excluded.name, rights = excluded.rights', id, name, JSON.stringify(rights)); return id
  }
  dropRole(id: string): void { if (this.get('SELECT 1 AS x FROM members WHERE role = ? LIMIT 1', id)) throw new AppError('role_used'); this.run('DELETE FROM roles WHERE id = ?', id) }
  me(u: User, m: Member | undefined): Me { return { id: u.id, name: u.name, login: u.login, admin: u.admin, role: m?.role ?? '', rights: m ? this.rightsOf(m.role) : [], ...(m?.years || m?.role === 'auditor' ? { years: m.years ?? [] } : {}), ...(m?.until ? { until: m.until } : {}) } }

  // ---- Links für Einladung und neues Passwort ----
  /** Ein Link gilt eine Woche und einmal. Ein neuer macht den alten ungültig. */
  link(userId: string): string { const t = token(); if (this.user(userId).off) throw new AppError('not_found'); this.tx(() => { this.run('DELETE FROM links WHERE user_id = ?', userId); this.run('INSERT INTO links (hash, user_id, until) VALUES (?,?,?)', sha(t), userId, iso(this.now() + 7 * DAY)) }); return t }
  linkUser(t: string): User { const r = this.get<{ user_id: string }>('SELECT user_id FROM links WHERE hash = ? AND until > ?', sha(t), iso(this.now())); if (!r) throw new AppError('link_gone'); const u = this.user(r.user_id); if (u.off) throw new AppError('link_gone'); return u }
  /** Setzt das Passwort. Alle Sitzungen enden, der zweite Faktor bleibt. */
  async linkUse(t: string, password: string): Promise<User> {
    const u = this.linkUser(t); checkPassword(password, u.login, u.name); const hash = await hashPassword(password)
    return this.tx(() => { this.linkUser(t); this.run('DELETE FROM links WHERE user_id = ?', u.id); this.run('DELETE FROM sessions WHERE user_id = ?', u.id); this.run('UPDATE users SET password = ? WHERE id = ?', hash, u.id); return this.user(u.id) })
  }

  // ---- Anmelden ----
  /** Prüft Name, Passwort und, wenn eingerichtet, den Code. Welches davon falsch war, erfährt nur, wer das Passwort kennt. */
  async login(login: string, password: string, code?: string): Promise<User> {
    const r = this.get<UserRow>('SELECT * FROM users WHERE login = ?', login.trim().toLowerCase())
    if (!(await samePassword(password.slice(0, 200), r && !r.off ? r.password : null)) || !r) throw new AppError('login_wrong')
    if (r.totp) { if (!code?.trim()) throw new AppError('login_code'); await this.second(r.id, code) }
    return this.user(r.id)
  }
  private async second(id: string, code: string): Promise<void> {
    const secret = await this.secrets.decrypt(this.row(id).totp!)
    // Ab hier ohne Pause: Zwei Anmeldungen zugleich dürfen denselben Code nicht beide verbrauchen.
    const r = this.row(id), step = matchCode(secret, code, r.totp_step, this.now())
    if (step !== null) { this.run('UPDATE users SET totp_step = ? WHERE id = ?', step, id); return }
    const list = JSON.parse(r.codes) as string[], h = sha(plainCode(code)); if (!list.includes(h)) throw new AppError('code_wrong')
    this.run('UPDATE users SET codes = ? WHERE id = ?', JSON.stringify(list.filter((x) => x !== h)), id)
  }
  async confirm(id: string, password: string): Promise<void> { if (!(await samePassword(password.slice(0, 200), this.row(id).password))) throw new AppError('pw_wrong') }
  async setPassword(id: string, old: string, next: string, keep: string): Promise<void> { await this.confirm(id, old); const u = this.user(id); checkPassword(next, u.login, u.name); const hash = await hashPassword(next); this.tx(() => { this.run('UPDATE users SET password = ? WHERE id = ?', hash, id); this.run('DELETE FROM sessions WHERE user_id = ? AND hash <> ?', id, keep) }) }

  // ---- Zweiter Faktor ----
  totpNew(id: string): { secret: string; uri: string } { const secret = newSecret(); return { secret, uri: otpUri(secret, this.user(id).login) } }
  /** Gilt erst, wenn die App einmal den richtigen Code gezeigt hat. Gibt Ersatzcodes zurück, falls das Telefon verloren geht. */
  async totpOn(id: string, secret: string, code: string): Promise<string[]> {
    const step = matchCode(secret, code, 0, this.now()); if (step === null) throw new AppError('code_wrong')
    const list = Array.from({ length: 8 }, () => easyCode(2)), sealed = await this.secrets.encrypt(secret)
    this.run('UPDATE users SET totp = ?, totp_step = ?, codes = ? WHERE id = ?', sealed, step, JSON.stringify(list.map((c) => sha(plainCode(c)))), id); return list
  }
  totpOff(id: string): void { this.run("UPDATE users SET totp = NULL, totp_step = 0, codes = '[]' WHERE id = ?", id) }

  // ---- Sitzungen ----
  open(userId: string, keep: boolean, agent: string): string {
    const t = token(), now = this.now(), first = this.members(userId).find((m) => this.access(userId, m.firm))?.firm ?? null
    this.run('DELETE FROM sessions WHERE until < ?', iso(now)); this.run('UPDATE users SET last_at = ? WHERE id = ?', iso(now), userId)
    this.run('INSERT INTO sessions (hash, id, user_id, firm, keep, agent, created_at, seen_at, until) VALUES (?,?,?,?,?,?,?,?,?)', sha(t), newId(), userId, first, keep ? 1 : 0, agent.slice(0, 80), iso(now), iso(now), iso(now + (keep ? 30 * DAY : 12 * HOUR))); return t
  }
  /** `touch`: Zählt als Arbeit und verlängert die Sitzung. Eine offene Seite allein tut das nicht. */
  find(t: string, touch = true): { user: User; session: Session } | undefined {
    if (!/^[\w-]{43}$/.test(t)) return undefined
    const r = this.get<Record<string, never>>('SELECT * FROM sessions WHERE hash = ? AND until > ?', sha(t), iso(this.now())); if (!r) return undefined
    const s = session(r), u = this.user(s.userId); if (u.off) return undefined
    // Wer arbeitet, bleibt angemeldet. Geschrieben wird das höchstens alle zehn Minuten.
    if (touch && Date.parse(s.seenAt) < this.now() - 600_000) this.run('UPDATE sessions SET seen_at = ?, until = ? WHERE hash = ?', iso(this.now()), iso(this.now() + (s.keep ? 30 * DAY : 12 * HOUR)), s.hash)
    return { user: u, session: s }
  }
  setFirm(hash: string, firm: string | null): void { this.run('UPDATE sessions SET firm = ? WHERE hash = ?', firm, hash) }
  sessions(userId: string): Session[] { return this.all<Record<string, never>>('SELECT * FROM sessions WHERE user_id = ? AND until > ? ORDER BY seen_at DESC', userId, iso(this.now())).map(session) }
  end(hash: string): void { this.run('DELETE FROM sessions WHERE hash = ?', hash) }
  endOne(userId: string, id: string): void { this.run('DELETE FROM sessions WHERE user_id = ? AND id = ?', userId, id) }
  close(): void { this.raw.close() }
}
