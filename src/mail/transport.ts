// Die Bibliotheken laden erst beim ersten Gebrauch, damit das Programm schnell startet.
import type { MessageStructureObject } from 'imapflow'

export interface SmtpConfig { host: string; port: number; secure: boolean; user: string; password: string }
export interface OutMail { from: { name: string; address: string }; to: string; cc?: string; bcc?: string; subject: string; text: string; attachments: { filename: string; content: Uint8Array; contentType: string }[] }
const isLocal = (h: string) => ['127.0.0.1', 'localhost', '::1'].includes(h)

async function smtp(c: SmtpConfig) {
  const { default: nodemailer } = await import('nodemailer')
  return nodemailer.createTransport({
    host: c.host, port: c.port, secure: c.secure, auth: c.user ? { user: c.user, pass: c.password } : undefined,
    // Ohne TLS wird nie gesendet, ausgenommen ein Testserver auf diesem Rechner.
    requireTLS: !c.secure && !isLocal(c.host), connectionTimeout: 15_000, greetingTimeout: 15_000, socketTimeout: 60_000, disableFileAccess: true, disableUrlAccess: true,
  })
}
export async function testSmtp(c: SmtpConfig): Promise<void> { const t = await smtp(c); try { await t.verify() } finally { t.close() } }
export async function sendMail(c: SmtpConfig, m: OutMail): Promise<{ messageId: string; response: string }> {
  const t = await smtp(c)
  try {
    const r = await t.sendMail({ from: m.from, to: m.to, cc: m.cc || undefined, bcc: m.bcc || undefined, subject: m.subject, text: m.text, attachments: m.attachments.map((a) => ({ ...a, content: Buffer.from(a.content) })) })
    return { messageId: r.messageId, response: r.response }
  } finally { t.close() }
}

export interface ImapConfig extends SmtpConfig { folder: string; sinceDays: number }
export interface FetchedMail { uid: number; uidValidity: string; raw: Uint8Array | null }
const client = async (c: ImapConfig) => {
  const { ImapFlow } = await import('imapflow')
  const im = new ImapFlow({ host: c.host, port: c.port, secure: c.secure, auth: { user: c.user, pass: c.password }, logger: false, doSTARTTLS: !c.secure && !isLocal(c.host) ? true : undefined, connectionTimeout: 15_000, greetingTimeout: 15_000, socketTimeout: 120_000 })
  // Abbrüche nach dem Verbindungsaufbau kommen als Ereignis und nicht als abgelehnter Aufruf.
  im.on('error', () => undefined)
  return im
}
const interesting = (n?: MessageStructureObject): boolean => !!n && (/^(application\/(pdf|xml|octet-stream)|text\/xml|application\/zip)$/i.test(n.type) && /\.(pdf|xml)$/i.test(n.dispositionParameters?.filename ?? n.parameters?.name ?? (/(pdf|xml)$/i.test(n.type) ? 'x.xml' : '')) || (n.childNodes ?? []).some(interesting))

export async function testImap(c: ImapConfig): Promise<{ folders: string[] }> {
  const im = await client(c)
  await im.connect()
  try { return { folders: (await im.list()).filter((b) => !b.flags.has('\\Noselect')).map((b) => b.path) } } finally { await im.logout().catch(() => im.close()) }
}
/** Liest neue Nachrichten im Nur-Lesen-Modus (EXAMINE). Nichts wird gelöscht, verschoben oder als gelesen markiert. */
export async function fetchImap(c: ImapConfig, seen: (uidValidity: string, uid: number) => boolean, onMail: (m: FetchedMail) => Promise<void>): Promise<number> {
  const im = await client(c)
  await im.connect()
  try {
    const box = await im.mailboxOpen(c.folder || 'INBOX', { readOnly: true })
    const since = new Date(Date.now() - c.sinceDays * 86_400_000), v = String(box.uidValidity)
    const uids = ((await im.search({ since }, { uid: true })) || []).filter((u) => !seen(v, u))
    if (!uids.length) return 0
    const heads: { uid: number; hit: boolean; size: number }[] = []
    for await (const m of im.fetch(uids.join(','), { uid: true, bodyStructure: true, size: true }, { uid: true })) heads.push({ uid: m.uid, hit: interesting(m.bodyStructure), size: m.size ?? 0 })
    for (const h of heads) {
      let raw: Uint8Array | null = null
      if (h.hit && h.size < 40 * 1024 * 1024) { const m = await im.fetchOne(String(h.uid), { source: true }, { uid: true }); if (m && m.source) raw = new Uint8Array(m.source) }
      await onMail({ uid: h.uid, uidValidity: v, raw })
    }
    return heads.length
  } finally { await im.logout().catch(() => im.close()) }
}
