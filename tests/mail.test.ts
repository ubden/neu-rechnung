import { simpleParser, type ParsedMail } from 'mailparser'
import { SMTPServer } from 'smtp-server'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { AppError } from '../src/core/errors.ts'
import { checkImap, checkSmtp, fetchMail, mailDraft, mailSettings, saveMailSettings, sendDocument } from '../src/service/mailer.ts'
import { addFiles, getExtras } from '../src/service/extras.ts'
import { listIncoming } from '../src/service/incoming.ts'
import { doc, newValidator, partner } from './helpers.ts'
import { fakeImap, mime } from './fake-imap.ts'
import { newApp } from './service-helpers.ts'

const user = 'rechnung@test.de', password = `pw-${Math.random().toString(36).slice(2)}`
const got: ParsedMail[] = []
const smtp = new SMTPServer({
  authOptional: false, allowInsecureAuth: true, disabledCommands: ['STARTTLS'],
  onAuth: (a, _s, cb) => (a.username === user && a.password === password ? cb(null, { user }) : cb(new Error('Invalid login'))),
  onData: (s, _x, cb) => { void simpleParser(s).then((m) => { got.push(m); cb() }) },
})
let port = 0
beforeAll(() => new Promise<void>((ok) => { smtp.listen(0, '127.0.0.1', () => { port = (smtp.server.address() as { port: number }).port; ok() }) }))
afterAll(() => new Promise<void>((ok) => { smtp.close(() => ok()) }))
const code = async (p: Promise<unknown>) => p.then(() => 'ok', (e: AppError) => e.code)

describe('SMTP', () => {
  it('testet Zugang, sendet das unveränderte Original und protokolliert', async () => {
    const app = newApp(), s = { ...mailSettings(app), fromAddress: user, smtp: { host: '127.0.0.1', port, secure: false, user, hasPassword: false } }
    expect(await code(checkSmtp(app, s, 'falsch'))).toBe('mail_auth')
    expect(await code(checkSmtp(app, s, password))).toBe('ok')
    await saveMailSettings(app, s, { smtp: password })
    expect(JSON.stringify(app.db.all('SELECT * FROM settings'))).not.toContain(password)
    expect(mailSettings(app).smtp.hasPassword).toBe(true)
    const id = await app.finalize(app.saveDraft(doc({ eformat: 'zugferd' }))), d = mailDraft(app, { docId: id })
    expect(d).toMatchObject({ to: partner.email, subject: 'Rechnung RE-2027-0001' })
    expect(d.body).toContain('340,94 €')
    await sendDocument(app, { docId: id, to: d.to, subject: d.subject, body: d.body })
    expect(got).toHaveLength(1)
    const att = new Uint8Array(got[0].attachments[0].content)
    expect((await newValidator().validate(att)).report).toMatchObject({ isEInvoice: true, sha256: app.getDoc(id).artifacts[0].sha256 })
    expect(app.getDoc(id).sentAt).not.toBeNull()
    expect(await code(sendDocument(app, { docId: id, to: 'kaputt', subject: '', body: '' }))).toBe('email_invalid')
    expect(await code(checkSmtp(app, { ...s, smtp: { ...s.smtp, port: 1 } }, 'x'))).toBe('mail_connect')
  })
})

describe('Kopien und Anlagen', () => {
  it('schlägt CC und BCC vor, hängt nur Gewähltes an und nennt im Lieferschein keinen Betrag', async () => {
    const app = newApp(), s = { ...mailSettings(app), fromAddress: user, bcc: 'archiv@test.de', smtp: { host: '127.0.0.1', port, secure: false, user, hasPassword: false } }
    await saveMailSettings(app, s, { smtp: password })
    const c = app.saveContact({ ...partner, cc: 'buchhaltung@test.de; chef@test.de' })
    const id = await app.finalize(app.saveDraft(doc({ kind: 'delivery', eformat: 'pdf', contactId: c.id })))
    addFiles(app, id, [{ name: 'Plan.pdf', bytes: new Uint8Array([1, 2]) }, { name: 'intern.txt', bytes: new Uint8Array([3]) }])
    const d = mailDraft(app, { docId: id }), plan = d.extras[0].id
    expect(d).toMatchObject({ cc: 'buchhaltung@test.de; chef@test.de', bcc: 'archiv@test.de' }); expect(d.body).toContain('Lieferschein'); expect(d.body).not.toMatch(/€|BETRAG|über/)
    got.length = 0
    expect(await code(sendDocument(app, { ...d, docId: id, cc: 'falsch', extras: [] }))).toBe('email_invalid'); expect(got).toHaveLength(0)
    await sendDocument(app, { docId: id, to: d.to, cc: d.cc, bcc: d.bcc, subject: d.subject, body: d.body, extras: [plan] })
    expect(got[0].cc && [got[0].cc].flat()[0].text).toBe('buchhaltung@test.de, chef@test.de'); expect(got[0].headers.has('bcc')).toBe(false)
    expect(got[0].attachments.map((a) => a.filename)).toEqual(['Lieferschein_LS-2027-0001.pdf', 'Plan.pdf'])
    expect(getExtras(app, id).files.map((f) => !!f.sent_at)).toEqual([true, false])
    expect(app.getDoc(id).mails[0]).toMatchObject({ cc: 'buchhaltung@test.de, chef@test.de, archiv@test.de', files: '["Lieferschein_LS-2027-0001.pdf","Plan.pdf"]' })
  })
})

describe('IMAP', () => {
  it('holt E-Rechnungen nur lesend, einmalig und ohne anderes zu übernehmen', async () => {
    const src = newApp()
    const file = async (e: 'zugferd' | 'xrechnung-ubl') => src.artifact(src.getDoc(await src.finalize(src.saveDraft(doc({ eformat: e })))).artifacts[0].id)
    const pdf = await file('zugferd'), xml = await file('xrechnung-ubl')
    const im = await fakeImap({ user, password, mails: [
      mime('lieferant@test.de', 'a', [{ name: 'rechnung.pdf', type: 'application/pdf', bytes: pdf.bytes }]),
      mime('news@test.de', 'b', [{ name: 'bild.png', type: 'image/png', bytes: new Uint8Array([1, 2, 3]) }]),
      mime('amt@test.de', 'c', [{ name: 'xrechnung.xml', type: 'text/xml', bytes: xml.bytes }, { name: 'agb.pdf', type: 'application/pdf', bytes: new TextEncoder().encode('%PDF-1.4 kaputt') }]),
    ] })
    const app = newApp(), s = { ...mailSettings(app), imap: { ...mailSettings(app).imap, host: '127.0.0.1', port: im.port, secure: false, user, enabled: true } }
    expect(await code(checkImap(app, s, 'falsch'))).toBe('mail_auth')
    expect(await checkImap(app, s, password)).toEqual({ folders: ['INBOX'] })
    await saveMailSettings(app, s, { imap: password })
    expect(await fetchMail(app)).toMatchObject({ mails: 3, imported: 2, duplicates: 0 })
    expect(listIncoming(app).map((i) => [i.number, i.sender])).toEqual([['RE-2027-0002', 'amt@test.de'], ['RE-2027-0001', 'lieferant@test.de']])
    expect(await fetchMail(app)).toMatchObject({ mails: 0, imported: 0 })
    im.mails.push(mime('lieferant@test.de', 'd', [{ name: 'nochmal.pdf', type: 'application/pdf', bytes: pdf.bytes }]))
    expect(await fetchMail(app)).toMatchObject({ mails: 1, imported: 0, duplicates: 1 })
    expect(im.commands.some((c) => /EXAMINE/i.test(c))).toBe(true)
    expect(im.commands.filter((c) => /\b(SELECT|STORE|EXPUNGE|MOVE|COPY|DELETE|APPEND)\b/i.test(c))).toEqual([])
    im.server.close()
  })
})
