import { accountKey, accountLabel, bankFields, bankNameOf, sameBank, withAccount, type Account, type BankFields } from '../core/accounts.ts'
import { AppError } from '../core/errors.ts'
import { cleanIban, isBic, isIban } from '../core/ids.ts'
import type { Company, DocData } from '../core/types.ts'
import type { App } from './app.ts'

/** Bankkonten der Firma. Das Standardkonto steht zusätzlich in den Firmendaten, denn von dort lesen Rechnung, GiroCode und Mahnung. */
interface Stored { main: string; list: Account[] }
const read = (app: App): Stored => app.setting<Stored>('accounts') ?? { main: '', list: [] }
const write = (app: App, s: Stored): void => app.setSetting('accounts', s)
const nextId = (list: Account[]): string => `k${list.reduce((m, a) => Math.max(m, Number(/^k(\d+)$/.exec(a.id)?.[1] ?? 0)), 0) + 1}`
const tidy = (s?: string) => s?.trim().slice(0, 100) || undefined
const fromFields = (c: BankFields) => ({ iban: cleanIban(c.iban ?? '') || undefined, bic: c.bic?.replace(/\s/g, '').toUpperCase() || undefined, bankName: tidy(c.bankName), holder: tidy(c.accountHolder) })

/** Alle Konten, das Standardkonto zuerst, nicht mehr verwendete zuletzt */
export function accounts(app: App): Account[] { const s = read(app); return [...s.list].sort((a, b) => Number(b.id === s.main) - Number(a.id === s.main) || Number(!!a.off) - Number(!!b.off)) }
export const activeAccounts = (app: App): Account[] => accounts(app).filter((a) => !a.off)
export const mainId = (app: App): string => read(app).main
export const byKey = (list: Account[], key: string): Account | undefined => list.find((a) => accountKey(a) === key)

/** Manche Auszüge nennen nur eine Kontonummer statt der IBAN. */
const numbered = (key: string, name?: string): Account => ({ id: key, kind: 'wallet', name: name || `Konto ${key.slice(-4)}` })
/** Legt beim ersten Start mit dieser Fassung die Konten an: das aus den Firmendaten und alle, von denen schon Umsätze eingelesen sind. */
export function ensureAccounts(app: App): void {
  const c = app.setting<Company>('company')
  if (!c || app.setting('accounts')) return
  const list: Account[] = []
  if (isIban(c.iban)) list.push({ id: 'k1', kind: 'bank', ...fromFields(c) })
  for (const { account } of app.db.all<{ account: string }>("SELECT DISTINCT account FROM bank_tx WHERE account <> '' ORDER BY account")) if (!byKey(list, account)) list.push(isIban(account) ? { id: nextId(list), kind: 'bank', iban: account, bankName: bankNameOf(account) } : numbered(account))
  if (list.length) app.db.tx(() => write(app, { main: list.find((a) => a.iban)?.id ?? '', list }))
}
/** Hält Firmendaten und Standardkonto gleich. Nur in einer Transaktion aufrufen. Gibt die Firmendaten mit der gültigen Bankverbindung zurück. */
export function syncCompany(app: App, before: Company | undefined, c: Company): Company {
  const s = read(app), main = s.list.find((a) => a.id === s.main)
  if (!main) {
    if (!isIban(c.iban)) return c
    const known = byKey(s.list, cleanIban(c.iban)), a: Account = { ...(known ?? { id: nextId(s.list), kind: 'bank' as const }), ...fromFields(c), off: undefined }
    write(app, { main: a.id, list: known ? s.list.map((x) => (x.id === a.id ? a : x)) : [...s.list, a] })
    return c
  }
  if (sameBank(bankFields(before ?? c), bankFields(c))) return c
  const next = { ...main, ...fromFields(c) }
  if (next.iban !== main.iban) { if (!isIban(c.iban)) return withAccount(c, main); guardIban(app, s.list, next, main) }
  write(app, { ...s, list: s.list.map((a) => (a.id === main.id ? next : a)) })
  return c
}
/** Zu eingelesenen Umsätzen gehört die alte IBAN. Ein neues Konto kommt deshalb dazu, statt das alte zu überschreiben. */
function guardIban(app: App, list: Account[], a: Account, old?: Account): void {
  if (a.iban && list.some((x) => x.id !== a.id && accountKey(x) === a.iban)) throw new AppError('account_twice')
  if (old && accountKey(old) !== accountKey(a) && app.db.get('SELECT 1 FROM bank_tx WHERE account = ?', accountKey(old))) throw new AppError('account_used')
}
const mirror = (app: App, s: Stored): void => { const c = app.setting<Company>('company'), a = s.list.find((x) => x.id === s.main); if (c && a) app.setSetting('company', withAccount(c, a)) }

export interface AccountInput { id?: string; kind?: Account['kind']; name?: string; iban?: string; bic?: string; bankName?: string; holder?: string }
export function accountSave(app: App, x: AccountInput, main = false): string {
  const s = read(app), old = x.id ? s.list.find((a) => a.id === x.id) : undefined
  if (x.id && !old) throw new AppError('not_found')
  const kind = old?.kind ?? x.kind ?? 'bank', a: Account = { id: old?.id ?? nextId(s.list), kind, name: tidy(x.name), ...(kind === 'bank' ? fromFields({ iban: x.iban, bic: x.bic, bankName: x.bankName, accountHolder: x.holder }) : {}) }
  if (kind === 'bank' && !isIban(a.iban)) throw new AppError('account_iban')
  if (a.bic && !isBic(a.bic)) throw new AppError('account_bic')
  if (kind === 'wallet' && !a.name) throw new AppError('required', 'name')
  if (!old && !a.iban && s.list.some((y) => !y.iban && y.name?.toLowerCase() === a.name?.toLowerCase())) throw new AppError('account_twice')
  guardIban(app, s.list, a, old)
  app.db.tx(() => {
    const next: Stored = { main: kind === 'bank' && (main || !s.main) ? a.id : s.main, list: old ? s.list.map((y) => (y.id === a.id ? a : y)) : [...s.list, a] }
    write(app, next); mirror(app, next); app.db.audit(old ? 'update' : 'create', 'account', a.id, { ...a, ...(old && old.iban !== a.iban ? { was: old.iban } : {}), ...(next.main === s.main ? {} : { main: true }) })
  })
  return a.id
}
export function accountMain(app: App, id: string): void {
  const s = read(app), a = s.list.find((x) => x.id === id)
  if (!a?.iban) throw new AppError('not_found')
  const next = { main: id, list: s.list.map((x) => (x.id === id ? { ...x, off: undefined } : x)) }
  app.db.tx(() => { write(app, next); mirror(app, next); app.db.audit('update', 'account', id, { main: true, iban: a.iban }) })
}
/** Entfernt ein Konto. Gibt es dazu schon Umsätze, Zahlungen oder Belege, wird es nur ausgeblendet. */
export function accountDrop(app: App, id: string): 'gone' | 'off' {
  const s = read(app), a = s.list.find((x) => x.id === id)
  if (!a) throw new AppError('not_found')
  if (id === s.main) throw new AppError('account_main')
  const used = !!app.db.get("SELECT 1 FROM bank_tx WHERE account = ?1 UNION ALL SELECT 1 FROM payments WHERE account = ?2 UNION ALL SELECT 1 FROM documents WHERE json_extract(data, '$.accountId') = ?2 LIMIT 1", accountKey(a), id)
  app.db.tx(() => { write(app, { ...s, list: used ? s.list.map((x) => (x.id === id ? { ...x, off: true } : x)) : s.list.filter((x) => x.id !== id) }); app.db.audit(used ? 'update' : 'delete', 'account', id, used ? { off: true } : { ...a }) })
  return used ? 'off' : 'gone'
}
export function accountBack(app: App, id: string): void { const s = read(app); app.db.tx(() => { write(app, { ...s, list: s.list.map((x) => (x.id === id ? { ...x, off: undefined } : x)) }); app.db.audit('update', 'account', id, { off: false }) }) }
/** Ein Kontoauszug nennt ein Konto, das hier noch fehlt. Nur in einer Transaktion aufrufen. */
export function accountFromFile(app: App, x: { key: string; bic?: string; bankName?: string; holder?: string }): void {
  const s = read(app); if (!x.key || byKey(s.list, x.key)) return
  const a: Account = isIban(x.key) ? { id: nextId(s.list), kind: 'bank', ...fromFields({ iban: x.key, bic: x.bic, bankName: x.bankName || bankNameOf(x.key), accountHolder: x.holder }) } : numbered(x.key, x.bankName)
  const next = { main: s.main || (a.iban ? a.id : ''), list: [...s.list, a] }
  write(app, next); if (!s.main) mirror(app, next); app.db.audit('create', 'account', a.id, { ...a, from: 'file' })
}

/** Firmendaten für einen Beleg: mit dem Konto, das für ihn gewählt ist, sonst mit dem Standardkonto */
export const payee = (app: App, d?: Pick<DocData, 'accountId'> | null, c = app.company()): Company => (d?.accountId ? withAccount(c, activeAccounts(app).find((a) => a.id === d.accountId)) : c)
/** Konto, das auf einem Beleg steht. Festgeschriebene Belege tragen ihre Bankverbindung selbst. */
export function docAccount(app: App, id: number): Account | undefined {
  const r = app.db.get<{ company: string | null; pick: string | null }>("SELECT company, json_extract(data, '$.accountId') pick FROM documents WHERE id = ?", id), list = accounts(app)
  return (r?.company ? byKey(list, cleanIban((JSON.parse(r.company) as Company).iban ?? '')) : undefined) ?? list.find((a) => a.id === r?.pick) ?? list[0]
}
/** Firmendaten für alles, was nach der Rechnung kommt: Mahnung und QR-Code am Tresen nennen das Konto der Rechnung, solange es noch besteht. */
export const payeeOf = (app: App, id: number): Company => { const a = docAccount(app, id); return withAccount(app.company(), a?.off ? undefined : a) }
/** Prüft, ob es das Konto gibt, bevor eine Zahlung darauf verweist. */
export const knownAccount = (app: App, id?: string | null): string | undefined => { if (!id) return undefined; if (!read(app).list.some((a) => a.id === id)) throw new AppError('not_found'); return id }
/** Namen für Zahlungslisten: aus dem Kontoumsatz, sonst aus der Angabe an der Zahlung */
export function accountNames(app: App): (p: { account: string | null; tx?: string | null }) => { id: string; label: string } | null {
  const list = accounts(app)
  return (p) => { const a = p.tx ? byKey(list, p.tx) : list.find((x) => x.id === p.account); return a ? { id: a.id, label: accountLabel(a) } : null }
}
