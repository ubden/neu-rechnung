/** Lokaler Mailserver zum Ausprobieren: SMTP 2525, IMAP 1143, nur 127.0.0.1. Zugang steht in <Ordner>/mail.json, Gesendetes in <Ordner>/mails. */
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { randomBytes } from 'node:crypto'
import { SMTPServer } from 'smtp-server'
import { fakeImap, mime } from '../tests/fake-imap.ts'

const dir = resolve(process.argv[2] ?? '.dev-data'), out = join(dir, 'mails'), pick = join(dir, 'pick'), user = 'rechnung@example.com', password = `test-${randomBytes(4).toString('hex')}`
mkdirSync(out, { recursive: true })
const smtp = new SMTPServer({
  authOptional: false, allowInsecureAuth: true, disabledCommands: ['STARTTLS'],
  onAuth: (a, _s, cb) => (a.username === user && a.password === password ? cb(null, { user }) : cb(new Error('Invalid login'))),
  onData: (s, _x, cb) => { const c: Buffer[] = []; s.on('data', (d: Buffer) => c.push(d)); s.on('end', () => { writeFileSync(join(out, `${Date.now()}.eml`), Buffer.concat(c)); cb() }) },
})
smtp.listen(2525, '127.0.0.1')
const files = readdirSync(pick).filter((f) => f.endsWith('.xml'))
await fakeImap({ user, password, port: 1143, mails: files.map((f) => mime('faktura@egn.example', f, [{ name: f, type: 'text/xml', bytes: new Uint8Array(readFileSync(join(pick, f))) }])) })
writeFileSync(join(dir, 'mail.json'), JSON.stringify({ user, password, smtp: '127.0.0.1:2525', imap: '127.0.0.1:1143' }, null, 2))
console.log(`SMTP 2525, IMAP 1143, ${files.length} Mails. Zugang: ${join(dir, 'mail.json')}`)
