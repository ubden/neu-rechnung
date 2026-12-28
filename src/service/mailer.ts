import type { DocData } from '../core/types.ts'
import { DOC_TYPES } from '../core/doctypes.ts'
import { AppError } from '../core/errors.ts'
import { fmtDate, fmtEur } from '../core/format.ts'
import { isEmail } from '../core/ids.ts'
import { parseEml } from '../mail/eml.ts'
import { fetchImap, sendMail, testImap, testSmtp, type ImapConfig, type SmtpConfig } from '../mail/transport.ts'
import type { App } from './app.ts'
import { DEFAULT_MAIL } from './defaults.ts'
import { dunningFile } from './dunning.ts'
import { extraFile, getExtras } from './extras.ts'
import { importFiles, type ImportResult } from './incoming.ts'
import type { MailSettings } from './types.ts'

type Passwords = { smtp?: string; imap?: string }
/** Vor der ersten Einrichtung steht die Adresse der Firma schon im Formular. */
const prefill = (mail: string): Partial<MailSettings> => ({ fromAddress: mail, smtp: { ...DEFAULT_MAIL.smtp, user: mail }, imap: { ...DEFAULT_MAIL.imap, user: mail } })
export function mailSettings(app: App): MailSettings {
  const s = app.setting<Partial<MailSettings>>('mail') ?? prefill(app.state().company?.email ?? ''), pw = app.setting<Passwords>('mail_secrets') ?? {}
  return { ...DEFAULT_MAIL, ...s, smtp: { ...DEFAULT_MAIL.smtp, ...s.smtp, hasPassword: !!pw.smtp }, imap: { ...DEFAULT_MAIL.imap, ...s.imap, hasPassword: !!pw.imap } }
}
export async function saveMailSettings(app: App, s: MailSettings, passwords: Passwords = {}): Promise<MailSettings> {
  const pw = app.setting<Passwords>('mail_secrets') ?? {}
  for (const k of ['smtp', 'imap'] as const) if (passwords[k] !== undefined) { if (passwords[k]) pw[k] = await app.opt.secrets.encrypt(passwords[k]); else delete pw[k] }
  app.db.tx(() => {
    const bare = ({ smtp: { hasPassword: _s, ...smtp }, imap: { hasPassword: _i, ...imap }, ...x }: MailSettings) => ({ ...x, smtp, imap })
    app.db.change('mail', null, bare(mailSettings(app)), bare({ ...DEFAULT_MAIL, ...s })); app.setSetting('mail', s); app.setSetting('mail_secrets', pw)
    // Vom Passwort selbst steht nirgends etwas, nur dass es ein neues gibt.
    const given = (['smtp', 'imap'] as const).filter((k) => passwords[k] !== undefined); if (given.length) app.db.audit('password', 'mail', null, { for: given })
  })
  return mailSettings(app)
}
async function password(app: App, k: 'smtp' | 'imap', given?: string): Promise<string> {
  if (given) return given
  const e = (app.setting<Passwords>('mail_secrets') ?? {})[k]
  if (!e) return ''
  // Nach einer Wiederherstellung auf einem anderen Rechner lässt sich das Passwort nicht entschlüsseln.
  try { return await app.opt.secrets.decrypt(e) } catch { throw new AppError('password_reenter') }
}
const smtpCfg = async (app: App, s: MailSettings, pw?: string): Promise<SmtpConfig> => { if (!s.smtp.host || !isEmail(s.fromAddress)) throw new AppError('smtp_missing'); return { ...s.smtp, password: await password(app, 'smtp', pw) } }
const imapCfg = async (app: App, s: MailSettings, pw?: string): Promise<ImapConfig> => { if (!s.imap.host || !s.imap.user) throw new AppError('imap_missing'); return { ...s.imap, password: await password(app, 'imap', pw) } }
const mailError = (e: unknown): never => {
  if (e instanceof AppError) throw e
  const x = e as { code?: string; responseCode?: number; authenticationFailed?: boolean; response?: string; responseText?: string; message: string }
  const text = x.responseText || x.response || x.message
  if (x.code === 'EAUTH' || x.authenticationFailed) throw new AppError('mail_auth', text)
  if (/certificate|self.signed|SSL|TLS/i.test(`${x.code} ${x.message}`)) throw new AppError('mail_tls', text)
  if (['ENOTFOUND', 'EDNS', 'ECONNREFUSED', 'ETIMEDOUT', 'ECONNECTION', 'ESOCKET', 'EHOSTUNREACH'].includes(x.code ?? '')) throw new AppError('mail_connect', text)
  throw new AppError('mail_failed', text)
}
export async function checkSmtp(app: App, s: MailSettings, pw?: string): Promise<void> { try { await testSmtp(await smtpCfg(app, s, pw)) } catch (e) { mailError(e) } }
export async function checkImap(app: App, s: MailSettings, pw?: string): Promise<{ folders: string[] }> { try { return await testImap(await imapCfg(app, s, pw)) } catch (e) { return mailError(e) } }

const fill = (t: string, v: Record<string, string>) => t.replace(/\{([A-ZÄÖÜ]+)\}/g, (m, k: string) => v[k] ?? m)
const list = (s?: string) => (s ?? '').split(/[;,]/).map((x) => x.trim()).filter(Boolean)
export interface MailDraft { to: string; cc: string; bcc: string; subject: string; body: string; files: { name: string; size: number }[]; extras: { id: number; name: string; size: number; send: boolean }[] }
export function mailDraft(app: App, ref: { docId?: number; dunningId?: number }): MailDraft {
  const s = mailSettings(app), firma = app.company().name, copies = (contactId?: number) => ({ cc: app.listContacts().find((c) => c.id === contactId)?.cc ?? '', bcc: s.bcc ?? '' })
  if (ref.dunningId !== undefined) {
    const d = dunningFile(app, ref.dunningId), first = app.getDoc((JSON.parse(d.doc_ids) as number[])[0])
    return { ...copies(first.data.contactId), extras: [], to: first.data.partner.email ?? '', subject: `${d.title} ${d.number}`, body: `Guten Tag,\n\nanbei erhalten Sie unser Schreiben ${d.number} zu offenen Rechnungen über ${fmtEur(d.total)}.\n\nMit freundlichen Grüßen\n${firma}`, files: [{ name: d.name, size: d.bytes.length }] }
  }
  const d = app.getDoc(ref.docId!)
  if (d.status !== 'final') throw new AppError('not_final')
  const v = { BELEGART: DOC_TYPES[d.kind].titleDe, NUMMER: d.number!, DATUM: fmtDate(d.date), BETRAG: fmtEur(d.gross), KUNDE: d.partner, FIRMA: firma, FÄLLIG: fmtDate(d.dueDate ?? '') }
  // Ein Lieferschein nennt keinen Betrag, auch nicht im Anschreiben.
  const body = d.kind === 'delivery' ? s.body.replace(/ (über|in Höhe von) \{BETRAG\}/g, '').replaceAll('{BETRAG}', '') : s.body
  return { ...copies(d.data.contactId), to: d.data.partner.email ?? '', subject: fill(s.subject, v), body: fill(body, v), files: d.artifacts.map((a) => ({ name: a.name, size: a.size })), extras: getExtras(app, d.id).files.map((f) => ({ id: f.id, name: f.name, size: f.size, send: !!f.send })) }
}
export async function sendDocument(app: App, m: { docId?: number; dunningId?: number; to: string; cc?: string; bcc?: string; subject: string; body: string; extras?: number[] }): Promise<{ response: string }> {
  const s = mailSettings(app), to = list(m.to), cc = list(m.cc), bcc = list(m.bcc)
  if (!to.length || [...to, ...cc, ...bcc].some((x) => !isEmail(x))) throw new AppError('email_invalid')
  let files: { name: string; mime: string; bytes: Uint8Array }[]
  if (m.dunningId !== undefined) files = [dunningFile(app, m.dunningId)]
  else { const d = app.getDoc(m.docId!); if (d.status !== 'final') throw new AppError('not_final'); files = d.artifacts.map((a) => app.artifact(a.id)) }
  const own = m.docId === undefined ? [] : getExtras(app, m.docId).files.filter((f) => m.extras?.includes(f.id))
  files.push(...own.map((f) => extraFile(app, f.id)))
  try {
    const r = await sendMail(await smtpCfg(app, s), { from: { name: s.fromName || app.company().name, address: s.fromAddress }, to: to.join(', '), cc: cc.join(', '), bcc: bcc.join(', '), subject: m.subject, text: m.body, attachments: files.map((f) => ({ filename: f.name, content: f.bytes, contentType: f.mime })) })
    app.db.tx(() => {
      const now = new Date().toISOString()
      app.db.run('INSERT INTO mail_log (doc_id, dunning_id, to_addr, cc, subject, files, message_id, response, sent_at) VALUES (?,?,?,?,?,?,?,?,?)', m.docId ?? null, m.dunningId ?? null, to.join(', '), [...cc, ...bcc].join(', ') || null, m.subject, JSON.stringify(files.map((f) => f.name)), r.messageId, r.response, now)
      for (const f of own) app.db.run('UPDATE doc_files SET sent_at = ? WHERE id = ?', now, f.id)
      app.db.audit('send', m.dunningId !== undefined ? 'dunning' : 'document', m.dunningId ?? m.docId!, { to, cc, bcc, files: files.map((f) => f.name), messageId: r.messageId })
    })
    return { response: r.response }
  } catch (e) { return mailError(e) }
}

const running = new WeakMap<App, Promise<FetchResult>>()
export interface FetchResult { mails: number; imported: number; duplicates: number; results: ImportResult[] }
export function fetchMail(app: App): Promise<FetchResult> {
  const cur = running.get(app)
  if (cur) return cur
  const p = doFetch(app).finally(() => running.delete(app))
  running.set(app, p)
  return p
}
async function doFetch(app: App): Promise<FetchResult> {
  const s = mailSettings(app), account = `${s.imap.user}@${s.imap.host}/${s.imap.folder}`, results: ImportResult[] = []
  try {
    const mails = await fetchImap(await imapCfg(app, s), (v, uid) => !!app.db.get('SELECT 1 FROM mail_seen WHERE account = ? AND uidvalidity = ? AND uid = ?', account, v, uid), async (m) => {
      if (m.raw) {
        const mail = await parseEml(m.raw)
        const r = await importFiles(app, mail.files.map((f) => ({ ...f, source: 'imap', sender: mail.from, messageId: mail.messageId })), !s.imap.plainPdf)
        results.push(...r.filter((x) => x.status !== 'skipped'))
      }
      app.db.run('INSERT INTO mail_seen (account, uidvalidity, uid) VALUES (?,?,?) ON CONFLICT DO NOTHING', account, m.uidValidity, m.uid)
    })
    app.setSetting('mail_last_fetch', new Date().toISOString())
    return { mails, imported: results.filter((r) => r.status === 'imported').length, duplicates: results.filter((r) => r.status === 'duplicate').length, results }
  } catch (e) { return mailError(e) }
}
export type { DocData }
