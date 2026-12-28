/** Alles rund um Anmeldung, eigenes Konto und Benutzer. Die Oberfläche erreicht es unter `/auth/<Name>`. */
import QRCode from 'qrcode'
import { AppError } from '../core/errors.ts'
import { type Right } from '../service/rights.ts'
import type { Firms } from './firms.ts'
import { Brake, checkPassword } from './password.ts'
import type { Member, OwnRole, Session, Staff, User } from './staff.ts'

/** Von wem eine Anfrage kommt und wie die Antwort das Cookie setzt */
export interface Visit { ip: string; agent: string; /** Öffentliche Adresse, unter der die Person den Server sieht */ base: string; who?: { user: User; session: Session; token: string }; cookie(token: string | null, keep: boolean): void }
export interface TeamRow { user: Pick<User, 'id' | 'name' | 'login' | 'admin' | 'off' | 'active' | 'totp' | 'lastAt'>; role: string; years?: number[]; until?: string; /** Darf die angemeldete Person Passwort und Sperre dieses Kontos ändern? */ mine: boolean }
export interface MemberInput { role: string; years?: number[] | null; until?: string | null }
export interface SessionRow { id: string; agent: string; seenAt: string; keep: boolean; current: boolean }

export function createAdmin(staff: Staff, firms: Firms, brake = { login: new Brake(5), ip: new Brake(20) }) {
  const signed = (v: Visit) => { if (!v.who) throw new AppError('signed_out'); return v.who }
  const enter = (v: Visit, u: User, keep: boolean) => { v.cookie(staff.open(u.id, keep, v.agent), keep) }
  const slow = (v: Visit, login: string) => { const s = Math.max(brake.login.wait(login), brake.ip.wait(v.ip)); if (s) throw new AppError('login_wait', { seconds: s }) }
  /** Zählt Fehlversuche mit. Alles andere, etwa ein zu kurzes Passwort, ist kein Rateversuch. */
  const guess = async <T>(v: Visit, key: string, f: () => Promise<T>): Promise<T> => {
    slow(v, key)
    try { const r = await f(); brake.login.ok(key); return r } catch (e) { if (e instanceof AppError && ['login_wrong', 'code_wrong', 'pw_wrong', 'setup_code', 'link_gone'].includes(e.code)) { brake.login.fail(key); brake.ip.fail(v.ip) } throw e }
  }

  // ---- Wer wen verwalten darf ----
  const can = (userId: string, firm: string, r: Right) => { const m = staff.access(userId, firm); return !!m && staff.rightsOf(m.role).includes(r) && !m.years }
  /** Verwaltet die Benutzer der Firma, in der die Person gerade arbeitet */
  const lead = (v: Visit): { user: User; firm: string } => { const { user, session } = signed(v); if (!session.firm || !can(user.id, session.firm, 'users')) throw new AppError('no_right'); return { user, firm: session.firm } }
  const chief = (v: Visit): User => { const { user } = signed(v); if (!user.admin) throw new AppError('no_right'); return user }
  /** Reichen die eigenen Rechte in dieser Firma für alles, was die Rolle darf? */
  const covers = (by: User, firm: string, role: string): boolean => { const own = new Set(staff.rightsOf(staff.access(by.id, firm)?.role ?? '')); return staff.rightsOf(role).every((r) => own.has(r)) }
  /** Ein neues Passwort öffnet das ganze Konto. Setzen darf es nur, wer in allen Firmen dieses Kontos die Benutzer verwaltet und selbst mindestens so viel darf. */
  const owns = (by: User, id: string): boolean => { if (by.id === id) return false; if (by.admin) return true; const u = staff.user(id); return !u.admin && staff.members(id).every((m) => can(by.id, m.firm, 'users') && covers(by, m.firm, m.role)) }
  const log = (firm: string, action: string, id: string, detail: object) => { const { app } = firms.load(firm); app.db.tx(() => app.db.audit(action, 'user', id, detail)) }
  const input = (firm: string, x: MemberInput): Member => ({ firm, role: x.role, ...(x.years?.length ? { years: x.years } : {}), ...(x.until ? { until: x.until } : {}) })
  /** Niemand gibt mehr weiter, als er selbst hat. */
  const grant = (by: User, firm: string, role: string) => { if (!covers(by, firm, role)) throw new AppError('no_right') }
  /** Auch keinen längeren Zugang */
  const within = (by: User, firm: string, until?: string | null) => { const own = staff.access(by.id, firm)?.until; if (own && (!until || until > own)) throw new AppError('no_right') }
  const linkOf = (v: Visit, id: string) => `${v.base}/#/zugang/${staff.link(id)}`

  return {
    // ---- Ohne Anmeldung ----
    info: async (v: Visit) => ({ setup: staff.empty(), signedIn: !!v.who }),
    setup: async (v: Visit, x: { code: string; name: string; login: string; password: string }) => {
      const u = await guess(v, 'setup', () => staff.setup(x)); firms.create(u); enter(v, u, false)
    },
    login: async (v: Visit, x: { login: string; password: string; code?: string; keep?: boolean }) => {
      const u = await guess(v, x.login.trim().toLowerCase().slice(0, 120), () => staff.login(x.login, x.password, x.code)); enter(v, u, !!x.keep)
    },
    logout: async (v: Visit) => { if (v.who) staff.end(v.who.session.hash); v.cookie(null, false) },
    linkInfo: async (v: Visit, token: string) => guess(v, 'link', async () => { const u = staff.linkUser(token); return { name: u.name, login: u.login, fresh: !u.active } }),
    linkUse: async (v: Visit, token: string, password: string) => {
      const u = await guess(v, 'link', () => staff.linkUse(token, password))
      // Mit zweitem Faktor reicht der Link allein nicht, um hineinzukommen.
      if (u.totp) return { signedIn: false }
      enter(v, u, false); return { signedIn: true }
    },

    // ---- Eigenes Konto ----
    account: async (v: Visit) => { const { user, session } = signed(v); return { user, sessions: staff.sessions(user.id).map((s): SessionRow => ({ id: s.id, agent: s.agent, seenAt: s.seenAt, keep: s.keep, current: s.id === session.id })) } },
    rename: async (v: Visit, name: string) => { staff.rename(signed(v).user.id, name) },
    password: async (v: Visit, old: string, next: string) => { const { user, session } = signed(v); checkPassword(next, user.login, user.name); await guess(v, `u:${user.id}`, () => staff.setPassword(user.id, old, next, session.hash)) },
    totpNew: async (v: Visit) => { const x = staff.totpNew(signed(v).user.id); return { secret: x.secret, qr: await QRCode.toString(x.uri, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' }) } },
    totpOn: async (v: Visit, secret: string, code: string, password: string) => { const { user } = signed(v); return guess(v, `u:${user.id}`, async () => { await staff.confirm(user.id, password); return staff.totpOn(user.id, secret, code) }) },
    totpOff: async (v: Visit, password: string) => { const { user } = signed(v); await guess(v, `u:${user.id}`, () => staff.confirm(user.id, password)); staff.totpOff(user.id) },
    sessionEnd: async (v: Visit, id: string) => { staff.endOne(signed(v).user.id, id) },

    /** Adresse zum Abscannen mit dem Telefon. Ohne eigenen Namen führte sie auf das Telefon selbst. */
    phone: async (v: Visit) => { signed(v); return { qr: v.base.startsWith('https://') ? await QRCode.toString(v.base, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' }) : null } },

    // ---- Benutzer dieser Firma ----
    team: async (v: Visit) => {
      const { user, firm } = lead(v), rows = staff.inFirm(firm).map((m): TeamRow => { const { id, name, login, admin, off, active, totp, lastAt } = staff.user(m.userId); return { user: { id, name, login, admin, off, active, totp, lastAt }, role: m.role, ...(m.years ? { years: m.years } : {}), ...(m.until ? { until: m.until } : {}), mine: owns(user, id) } })
      return { rows: rows.sort((a, b) => a.user.name.localeCompare(b.user.name, 'de')), roles: staff.roles(), self: user.id, admin: user.admin }
    },
    /** Neues Konto oder Zugang für ein vorhandenes. Nur ein neues braucht einen Link. */
    memberAdd: async (v: Visit, x: MemberInput & { name: string; login: string }) => {
      const { user, firm } = lead(v), known = staff.byLogin(x.login)
      grant(user, firm, x.role); within(user, firm, x.until)
      // Wartet das Konto noch auf sein erstes Passwort, gehört der Link dazu der Firma, die es angelegt hat.
      const fresh = !known || (!known.active && !known.off && owns(user, known.id))
      if (known && staff.members(known.id).some((m) => m.firm === firm)) throw new AppError('login_taken')
      // Erst prüfen, dann anlegen: Ein Fehler soll kein leeres Konto zurücklassen.
      const u = known ?? staff.add(x.login, x.name)
      try { staff.setMember(u.id, input(firm, x)) } catch (e) { if (!known) staff.forget(u.id); throw e }
      log(firm, 'member_add', u.id, { name: u.name, login: u.login, role: x.role, ...(x.years?.length ? { years: x.years } : {}), ...(x.until ? { until: x.until } : {}) })
      return { id: u.id, known: !fresh, link: fresh ? linkOf(v, u.id) : null }
    },
    memberSet: async (v: Visit, id: string, x: MemberInput) => {
      const { user, firm } = lead(v), was = staff.members(id).find((m) => m.firm === firm); if (!was) throw new AppError('not_found')
      grant(user, firm, x.role); grant(user, firm, was.role); within(user, firm, x.until); staff.setMember(id, input(firm, x))
      log(firm, 'member_set', id, { from: was.role, to: x.role, ...(x.years?.length ? { years: x.years } : {}), ...(x.until ? { until: x.until } : {}) })
    },
    memberDrop: async (v: Visit, id: string) => { const { user, firm } = lead(v), was = staff.members(id).find((m) => m.firm === firm); if (!was) throw new AppError('not_found'); grant(user, firm, was.role); staff.dropMember(id, firm); log(firm, 'member_drop', id, { role: was.role }) },
    /** Link für ein neues Passwort, auf Wunsch auch ohne den zweiten Faktor, wenn das Telefon weg ist */
    memberLink: async (v: Visit, id: string, dropTotp = false) => {
      const { user, firm } = lead(v); if (!staff.members(id).some((m) => m.firm === firm) || !owns(user, id)) throw new AppError('no_right')
      if (dropTotp) staff.totpOff(id)
      log(firm, 'member_link', id, dropTotp ? { totp: 'off' } : {}); return linkOf(v, id)
    },
    memberOff: async (v: Visit, id: string, off: boolean) => { const { user, firm } = lead(v); if (!staff.members(id).some((m) => m.firm === firm) || !owns(user, id)) throw new AppError('no_right'); staff.setOff(id, off); log(firm, off ? 'member_off' : 'member_on', id, {}) },

    // ---- Ganze Installation ----
    memberAdmin: async (v: Visit, id: string, on: boolean) => { chief(v); const { firm } = lead(v); staff.user(id); staff.setAdmin(id, on === true); log(firm, 'member_admin', id, { on: on === true }) },
    roleSave: async (v: Visit, x: Partial<OwnRole> & { name: string; rights: Right[] }) => { chief(v); const { firm } = lead(v), id = staff.saveRole(x); log(firm, 'role_save', id, { name: x.name, rights: staff.rightsOf(id) }); return id },
    roleDrop: async (v: Visit, id: string) => { chief(v); const { firm } = lead(v); staff.dropRole(id); log(firm, 'role_drop', id, {}) },
  }
}
export type Admin = ReturnType<typeof createAdmin>
