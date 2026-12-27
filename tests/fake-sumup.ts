/** Nachgebaute Cloud-Schnittstelle von SumUp auf diesem Rechner. Es fließt kein Geld. */
import { randomBytes, randomUUID } from 'node:crypto'
import { createServer, type IncomingMessage } from 'node:http'
import type { AddressInfo } from 'node:net'
import { PATIENT } from './fake-http.ts'

interface Tx { id: string; client_transaction_id: string; transaction_code: string; amount: number; currency: string; timestamp: string; status: string; product_summary: string; refunded_amount: number; card: { last_4_digits: string; type: string } }
/** `silent`: der Kunde geht, es entsteht kein Vorgang. `drop`: Auftrag angekommen, Antwort verloren. */
export type SumUpMode = 'ok' | 'decline' | 'silent' | 'drop' | 'dropno' | 'busy' | 'offline' | 'hold'
export interface FakeSumUp { url: string; key: string; code: string; mode: SumUpMode; txs: Tx[]; calls: string[]; paired: boolean; stop(): Promise<void> }
export async function fakeSumUp(port = 0): Promise<FakeSumUp> {
  const read = async (q: IncomingMessage) => { const b: Buffer[] = []; for await (const c of q) b.push(c as Buffer); return b.length ? JSON.parse(Buffer.concat(b).toString()) as Record<string, any> : {} }
  const fake: FakeSumUp = { url: '', key: `sup_sk_${randomBytes(12).toString('hex')}`, code: randomBytes(4).toString('hex').toUpperCase(), mode: 'ok', txs: [], calls: [], paired: false, stop: () => new Promise((ok) => { server.close(() => ok()); server.closeAllConnections() }) }
  let state = 'IDLE', polls = 0, open: { ref: string; amount: number; tag: string } | undefined
  const reader = () => ({ id: 'rdr_3MSAFM23CK82VSTT4BN6RWSQ65', name: 'Neu-Rechnung', status: fake.paired ? 'paired' : 'processing', device: { identifier: 'U1DT3NA00-CN', model: 'solo' } })
  const finish = (status: string) => { if (!open) return; fake.txs.unshift({ id: randomUUID(), client_transaction_id: open.ref, transaction_code: randomBytes(5).toString('hex').toUpperCase(), amount: open.amount / 100, currency: 'EUR', timestamp: new Date().toISOString(), status, product_summary: open.tag, refunded_amount: 0, card: { last_4_digits: '4242', type: 'MASTERCARD' } }); open = undefined; state = 'IDLE' }
  const server = createServer(PATIENT, async (q, r) => {
    const u = new URL(q.url!, 'http://x'), p = u.pathname, body = await read(q), send = (s: number, b: unknown = {}) => { r.statusCode = s; r.setHeader('content-type', 'application/json'); r.end(JSON.stringify(b)) }
    fake.calls.push(`${q.method} ${p.replace(/rdr_\w+/, ':r').replace(/[0-9a-f-]{36}/, ':id')}`)
    if (q.headers.authorization !== `Bearer ${fake.key}`) return send(401, { title: 'Unauthorized' })
    if (p === '/v0.1/memberships') return send(200, { items: [{ resource_id: 'MTEST123', type: 'merchant', status: 'accepted', resource: { name: 'Test' } }], total_count: 1 })
    const m = /^\/v[\d.]+\/merchants\/MTEST123(.*)$/.exec(p)?.[1]
    if (m === '/readers' && q.method === 'GET') return send(200, { items: fake.paired ? [reader()] : [] })
    if (m === '/readers') { if (body.pairing_code !== fake.code) return send(404); setTimeout(() => { fake.paired = true }, 60); return send(201, reader()) }
    if (m?.startsWith('/readers/')) {
      const what = m.split('/')[3]
      if (!what) return send(200, reader())
      if (what === 'status') { if (open && fake.mode !== 'hold') { polls++; state = polls < 3 ? 'WAITING_FOR_CARD' : 'WAITING_FOR_PIN'; if (polls > 5) { if (fake.mode === 'silent') { open = undefined; state = 'IDLE' } else finish(fake.mode === 'decline' ? 'FAILED' : 'SUCCESSFUL') } } return send(200, { data: { status: fake.mode === 'offline' ? 'OFFLINE' : 'ONLINE', state } }) }
      if (what === 'terminate') { open = undefined; state = 'IDLE'; return send(202) }
      if (fake.mode === 'offline') return send(422, { errors: { type: 'READER_OFFLINE', detail: 'The device is offline.' } })
      if (fake.mode === 'busy' || open) return send(422, { errors: { type: 'READER_BUSY' } })
      if (fake.mode === 'dropno') { r.destroy(); return }
      open = { ref: randomUUID(), amount: body.total_amount.value, tag: body.description }; polls = 0; state = 'WAITING_FOR_CARD'
      if (fake.mode === 'drop') { finish('SUCCESSFUL'); r.destroy(); return }
      return send(201, { data: { client_transaction_id: open.ref } })
    }
    if (m === '/transactions') { const t = fake.txs.find((x) => x.client_transaction_id === u.searchParams.get('client_transaction_id')); return t ? send(200, t) : send(404) }
    if (m === '/transactions/history') { const c = u.searchParams.get('transaction_code'); return send(200, { items: fake.txs.filter((t) => !c || t.transaction_code === c).map(({ id, card, ...t }) => ({ ...t, transaction_id: id, card_type: card.type })) }) }
    const id = /^\/payments\/([^/]+)\/refunds$/.exec(m ?? '')?.[1], t = fake.txs.find((x) => x.id === id)
    if (t) { const a = (body.amount ?? t.amount * 100) / 100; if (t.refunded_amount + a > t.amount + 0.001) return send(422); t.refunded_amount += a; if (fake.mode === 'drop') { r.destroy(); return } return send(201) }
    send(404)
  })
  await new Promise<void>((ok) => server.listen(port, '127.0.0.1', ok))
  fake.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  return fake
}
