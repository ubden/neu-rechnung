/** Nachgebaute Cloud-TSE auf diesem Rechner. Hält sich an Reihenfolge und Antworten der Schnittstelle SIGN DE V2, die Signaturen gelten nicht. */
import { createHash, generateKeyPairSync, randomBytes, randomUUID, sign, verify, type KeyObject } from 'node:crypto'
import { createServer, type IncomingMessage } from 'node:http'
import type { AddressInfo } from 'node:net'
import { PATIENT } from './fake-http.ts'

interface Tx { id: string; number: number; state: string; revision: number; start: number; end?: number; client: string; type?: string; data?: string; counter: number; signature: string; body: string }
interface Tss { id: string; state: string; puk: string; pin?: string; admin: boolean; key: KeyObject; pub: KeyObject; serial: string; publicKey: string; counter: number; txNo: number; clients: Map<string, string>; txs: Map<string, Tx>; exports: Map<string, number>; log: string[] }
export interface FakeTse { url: string; key: string; secret: string; tss: Map<string, Tss>; calls: string[]; /** `down`: keine Antwort, `lost`: ausgeführt, aber Antwort geht verloren, `broken`: TSE defekt */ mode: 'ok' | 'down' | 'lost' | 'broken' | 'denied'; tokens: Set<string>; stop(): Promise<void>; check(tx: Tx, tss: Tss): boolean }

const now = () => Math.floor(Date.now() / 1000)
const message = (t: Tss, x: Tx, op: string) => `${t.serial}|${op}|${x.number}|${x.type ?? ''}|${x.data ?? ''}|${x.counter}`
const iso = (s: number) => new Date(s * 1000).toISOString()
function tar(files: { name: string; data: string }[]): Buffer {
  const out: Buffer[] = []
  for (const f of files) {
    const data = Buffer.from(f.data), h = Buffer.alloc(512), oct = (n: number, l: number) => `${n.toString(8).padStart(l - 1, '0')}\0`
    h.write(f.name, 0); h.write(oct(0o644, 8), 100); h.write(oct(0, 8), 108); h.write(oct(0, 8), 116); h.write(oct(data.length, 12), 124); h.write(oct(now(), 12), 136); h.write('        ', 148); h.write('0', 156); h.write('ustar\x0000', 257)
    h.write(`${[...h].reduce((s, b) => s + b, 0).toString(8).padStart(6, '0')}\0 `, 148); out.push(h, data, Buffer.alloc((512 - (data.length % 512)) % 512))
  }
  return Buffer.concat([...out, Buffer.alloc(1024)])
}

export async function fakeFiskaly(port = 0): Promise<FakeTse> {
  const read = async (q: IncomingMessage) => { const b: Buffer[] = []; for await (const c of q) b.push(c as Buffer); return b.length ? JSON.parse(Buffer.concat(b).toString()) as Record<string, never> : {} }
  const fake: FakeTse = { url: '', key: `test_${randomBytes(8).toString('hex')}`, secret: randomBytes(16).toString('hex'), tss: new Map(), calls: [], mode: 'ok', tokens: new Set(), stop: () => new Promise((ok) => { server.close(() => ok()); server.closeAllConnections() }), check: (x, t) => verify('sha256', Buffer.from(message(t, x, 'Finish')), { key: t.pub, dsaEncoding: 'ieee-p1363' }, Buffer.from(x.signature, 'base64')) }
  const view = (t: Tss) => ({ _id: t.id, _type: 'TSS', _env: 'TEST', state: t.state, serial_number: t.serial, public_key: t.publicKey, certificate: Buffer.from(`Testzertifikat ${t.serial}`.repeat(20)).toString('base64'), signature_algorithm: 'ecdsa-plain-SHA256', signature_timestamp_format: 'unixTime', transaction_data_encoding: 'UTF-8', bsi_certification_id: 'BSI-K-TR-0000-2026', signature_counter: t.counter, transaction_counter: t.txNo })
  const server = createServer(PATIENT, async (q, r) => {
    const url = new URL(q.url!, 'http://x'), path = url.pathname.replace(/^\/api\/v2/, ''), body = await read(q) as Record<string, any>
    fake.calls.push(`${q.method} ${path.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, ':id')}${body.state ? ` ${body.state}` : ''}`)
    if (fake.mode === 'down') { q.socket.destroy(); return }
    const reply = (code: number, x: unknown) => { if (fake.mode === 'lost') { q.socket.destroy(); return } r.writeHead(code, { 'content-type': 'application/json' }); r.end(JSON.stringify(x)) }
    const bad = (code: number, c: string) => reply(code, { status_code: code, error: 'Error', code: c, message: c })
    if (path === '/auth') {
      if (fake.mode === 'denied' || body.api_key !== fake.key || body.api_secret !== fake.secret) return bad(401, 'E_UNAUTHORIZED')
      const t = randomUUID(); fake.tokens.add(t)
      return reply(200, { access_token: t, access_token_expires_at: now() + 86400, refresh_token: randomUUID(), refresh_token_expires_at: now() + 172800, access_token_claims: { env: 'TEST', organization_id: randomUUID() } })
    }
    if (!fake.tokens.has((q.headers.authorization ?? '').replace('Bearer ', ''))) return bad(401, 'E_UNAUTHORIZED')
    const m = /^\/tss\/([^/]+)(?:\/(.*))?$/.exec(path)
    if (!m) return bad(404, 'E_NOT_FOUND')
    const [, id, rest = ''] = m, uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
    let t = fake.tss.get(id)
    if (!rest && q.method === 'PUT') {
      if (!uuid.test(id)) return bad(400, 'E_FAILED_SCHEMA_VALIDATION')
      if (t) return bad(409, 'E_TSS_CONFLICT')
      const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' }), raw = publicKey.export({ format: 'der', type: 'spki' }).subarray(-65)
      t = { id, state: 'CREATED', puk: randomBytes(8).toString('hex'), admin: false, key: privateKey, pub: publicKey, serial: createHash('sha256').update(raw).digest('hex'), publicKey: raw.toString('base64'), counter: 0, txNo: 0, clients: new Map(), txs: new Map(), exports: new Map(), log: [] }
      fake.tss.set(id, t); return reply(200, { ...view(t), admin_puk: t.puk })
    }
    if (!t) return bad(404, 'E_TSS_NOT_FOUND')
    if (!rest && q.method === 'GET') return reply(200, view(t))
    if (fake.mode === 'broken') return bad(423, 'E_TSS_DEFECTIVE')
    if (!rest && q.method === 'PATCH') {
      const ok = (t.state === 'CREATED' && body.state === 'UNINITIALIZED') || (t.state === 'UNINITIALIZED' && body.state === 'INITIALIZED' && t.admin)
      if (!ok) return bad(t.admin ? 400 : 401, 'E_TSS_CONFLICT')
      t.state = body.state; return reply(200, view(t))
    }
    if (rest === 'admin' && q.method === 'PATCH') { if (t.state === 'CREATED') return bad(400, 'E_TSS_CONFLICT'); if (body.admin_puk !== t.puk || String(body.new_admin_pin).length < 6) return bad(400, 'E_FAILED_SCHEMA_VALIDATION'); t.pin = body.new_admin_pin; return reply(200, {}) }
    if (rest === 'admin/auth') { if (!t.pin || body.admin_pin !== t.pin) return bad(401, 'E_UNAUTHORIZED'); t.admin = true; return reply(200, {}) }
    if (rest === 'admin/logout') { t.admin = false; return reply(200, {}) }
    const [kind, sub, file] = rest.split('/')
    if (kind === 'client' && q.method === 'PUT') { if (!t.admin || t.state !== 'INITIALIZED') return bad(401, 'E_UNAUTHORIZED'); if (!/^(?!\s)[A-Za-z0-9 '()+,-.:=?]{1,70}(?<!\s)$/.test(body.serial_number) || /[/_]/.test(body.serial_number)) return bad(400, 'E_FAILED_SCHEMA_VALIDATION'); t.clients.set(sub, body.serial_number); return reply(200, { _id: sub, serial_number: body.serial_number, state: 'REGISTERED' }) }
    if (kind === 'tx' && q.method === 'PUT') {
      const rev = Number(url.searchParams.get('tx_revision')), serial = t.clients.get(body.client_id); let x = t.txs.get(sub)
      if (t.state !== 'INITIALIZED' || !serial) return bad(400, 'E_CLIENT_NOT_FOUND')
      const out = (y: Tx) => ({ _id: y.id, _type: 'TRANSACTION', _env: 'TEST', number: y.number, state: y.state, revision: y.revision, latest_revision: y.revision, time_start: y.start, ...(y.end ? { time_end: y.end } : {}), client_id: y.client, client_serial_number: serial, tss_serial_number: t!.serial, log: { operation: y.end ? 'Finish' : 'Start', timestamp: y.end ?? y.start, timestamp_format: 'unixTime' }, signature: { value: y.signature, algorithm: 'ecdsa-plain-SHA256', counter: String(y.counter), public_key: t!.publicKey },
        ...(y.end ? { qr_code_data: ['V0', serial, y.type, y.data, y.number, y.counter, iso(y.start), iso(y.end), 'ecdsa-plain-SHA256', 'unixTime', y.signature, t!.publicKey].join(';') } : {}) })
      // Dieselbe Anfrage noch einmal liefert dieselbe Antwort.
      if (x && x.revision === rev && x.body === JSON.stringify(body)) return reply(200, out(x))
      if (rev !== (x?.revision ?? 0) + 1 || (x && x.state !== 'ACTIVE') || (!x && body.state !== 'ACTIVE')) return bad(409, 'E_TX_CONFLICT')
      x = x ? { ...x } : { id: sub, number: ++t.txNo, state: 'ACTIVE', revision: 0, start: now(), client: body.client_id, counter: 0, signature: '', body: '' }
      Object.assign(x, { revision: rev, state: body.state, counter: ++t.counter, body: JSON.stringify(body) })
      if (body.state !== 'ACTIVE') { x.end = now(); x.type = body.schema?.raw?.process_type; x.data = Buffer.from(body.schema?.raw?.process_data ?? '', 'base64').toString() }
      x.signature = sign('sha256', Buffer.from(message(t, x, x.end ? 'Finish' : 'Start')), { key: t.key, dsaEncoding: 'ieee-p1363' }).toString('base64')
      t.txs.set(sub, x); t.log.push(message(t, x, x.end ? 'Finish' : 'Start')); return reply(200, out(x))
    }
    if (kind === 'tx' && q.method === 'GET') { const x = t.txs.get(sub); return x ? reply(200, { ...x, latest_revision: x.revision }) : bad(404, 'E_TX_NOT_FOUND') }
    if (kind === 'export') {
      if (q.method === 'PUT') { t.exports.set(sub, 0); return reply(200, { state: 'PENDING' }) }
      const n = t.exports.get(sub); if (n === undefined) return bad(404, 'E_EXPORT_NOT_FOUND')
      if (file) { if (n < 2) return bad(404, 'E_EXPORT_NOT_COMPLETED'); const b = tar([{ name: 'info.csv', data: `"description:","Test"\n` }, ...t.log.map((s, i) => ({ name: `Unixt_${i}_Sig-${i + 1}_Log.log`, data: s }))]); r.writeHead(200, { 'content-type': 'application/x-tar' }); r.end(b); return }
      t.exports.set(sub, n + 1); return reply(200, { state: n + 1 < 2 ? 'WORKING' : 'COMPLETED' })
    }
    bad(404, 'E_NOT_FOUND')
  })
  await new Promise<void>((ok) => server.listen(port, '127.0.0.1', () => ok()))
  fake.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  return fake
}
