import { createServer, type Server } from 'node:net'
/** Kleiner IMAP-Server für Tests. Merkt sich alle Befehle, damit geprüft werden kann, dass nur gelesen wird. */
export async function fakeImap(o: { user: string; password: string; mails: string[]; port?: number }): Promise<{ port: number; commands: string[]; server: Server; mails: string[] }> {
  const commands: string[] = [], mails = o.mails
  const structure = (m: string) => {
    const part = (h: string): string => { const n = h.match(/filename="?([^"\r\n]+)/)?.[1], [t, s] = (h.match(/Content-Type: ([\w/-]+)/)?.[1] ?? 'text/plain').split('/'); return `("${t}" "${s}" ${n ? `("name" "${n}")` : 'NIL'} NIL NIL "base64" 100${t === 'text' ? ' 1' : ''} NIL ${n ? `("attachment" ("filename" "${n}"))` : 'NIL'} NIL NIL)` }
    const parts = m.split(/--X\r\n/).slice(1).map((p) => p.split('\r\n\r\n')[0])
    return parts.length ? `(${parts.map(part).join('')} "mixed" ("boundary" "X") NIL NIL NIL)` : part(m)
  }
  const server = createServer((sock) => {
    let buf = ''
    const send = (s: string) => sock.write(`${s}\r\n`, 'latin1')
    send('* OK [CAPABILITY IMAP4rev1] ready')
    sock.on('error', () => undefined)
    sock.on('data', (d) => {
      buf += d.toString('latin1')
      for (let i; (i = buf.indexOf('\r\n')) >= 0;) {
        const l = buf.slice(0, i); buf = buf.slice(i + 2)
        commands.push(l.replace(o.password, '***'))
        const [tag, ...r] = l.split(' '), cmd = r.join(' '), up = cmd.toUpperCase()
        if (up.startsWith('CAPABILITY')) { send('* CAPABILITY IMAP4rev1'); send(`${tag} OK`) }
        else if (up.startsWith('LOGIN')) send(cmd.includes(o.user) && cmd.includes(o.password) ? `${tag} OK [CAPABILITY IMAP4rev1] in` : `${tag} NO [AUTHENTICATIONFAILED] Invalid credentials`)
        else if (up.startsWith('LIST')) { send('* LIST (\\HasNoChildren) "/" "INBOX"'); send(`${tag} OK`) }
        else if (/^(EXAMINE|SELECT)/.test(up)) { send(`* ${mails.length} EXISTS`); send('* FLAGS (\\Seen)'); send('* OK [UIDVALIDITY 7] ok'); send(`* OK [UIDNEXT ${mails.length + 1}] ok`); send(`${tag} OK [READ-ONLY] done`) }
        else if (up.startsWith('UID SEARCH')) { send(`* SEARCH ${mails.map((_, n) => n + 1).join(' ')}`); send(`${tag} OK`) }
        else if (up.startsWith('UID FETCH')) {
          const set = r[2].split(',').flatMap((x) => { const [a, b] = x.split(':').map(Number); return Array.from({ length: (b || a) - a + 1 }, (_, n) => a + n) })
          for (const uid of set) {
            const m = mails[uid - 1]; if (!m) continue
            const bits = [`UID ${uid}`]
            if (up.includes('RFC822.SIZE')) bits.push(`RFC822.SIZE ${m.length}`)
            if (up.includes('BODYSTRUCTURE')) bits.push(`BODYSTRUCTURE ${structure(m)}`)
            if (/BODY(\.PEEK)?\[\]/.test(up)) bits.push(`BODY[] {${Buffer.byteLength(m, 'latin1')}}\r\n${m}`)
            send(`* ${uid} FETCH (${bits.join(' ')})`)
          }
          send(`${tag} OK`)
        } else if (up.startsWith('LOGOUT')) { send('* BYE'); send(`${tag} OK`); sock.end() }
        else send(`${tag} OK`)
      }
    })
  })
  await new Promise<void>((ok) => server.listen(o.port ?? 0, '127.0.0.1', ok))
  return { port: (server.address() as { port: number }).port, commands, server, mails }
}
export const mime = (from: string, id: string, files: { name: string; type: string; bytes: Uint8Array }[]) =>
  `From: ${from}\r\nTo: ich@test.de\r\nSubject: Rechnung\r\nMessage-ID: <${id}@test>\r\nMIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary=X\r\n\r\n--X\r\nContent-Type: text/plain\r\n\r\nGuten Tag\r\n${files.map((f) => `--X\r\nContent-Type: ${f.type}\r\nContent-Disposition: attachment; filename="${f.name}"\r\nContent-Transfer-Encoding: base64\r\n\r\n${Buffer.from(f.bytes).toString('base64').replace(/(.{76})/g, '$1\r\n')}\r\n`).join('')}--X--\r\n`
