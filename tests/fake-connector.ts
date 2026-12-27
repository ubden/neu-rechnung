/** Webspace mit Shop auf diesem Rechner. Antwortet wie die Verbindungsdatei, aus denselben Zeilen, die in der echten Datenbank stünden. */
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { PATIENT } from './fake-http.ts'
import { FILES } from './classic-files.ts'
import type { Cell, Shop } from './classic-data.ts'

export interface FakeConnector { url: string; shop: Shop; /** Inhalt der hochgeladenen Datei und ihr Name */ file?: { name: string; text: string }; mode: 'ok' | 'html' | 'blocked' | 'down' | 'db'; asked: string[]; stop(): Promise<void> }
export type Rows = Record<string, Cell>[]
export const rowsOf = (s: Shop, name: string): Rows => (s.tables[name]?.rows ?? []).map((r) => Object.fromEntries(s.tables[name].cols.map((c, i) => [c, r[i] ?? null])))
/** Ändert Zellen einer Zeile, wie es der Shop beim Bearbeiten einer Bestellung tut. */
export const edit = (s: Shop, name: string, key: string, id: string, x: Record<string, Cell>): void => { const t = s.tables[name]; for (const r of t.rows) if (r[t.cols.indexOf(key)] === id) for (const [k, v] of Object.entries(x)) r[t.cols.indexOf(k)] = v }
export const pick = (rows: Rows, cols: readonly string[]): Rows => rows.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => cols.includes(k))))

export async function fakeConnector(shop: Shop, port = 0): Promise<FakeConnector> {
  const server = createServer(PATIENT, async (q, r) => {
    const me = out, parts: Buffer[] = []
    for await (const b of q) parts.push(b as Buffer)
    const p = new URLSearchParams(Buffer.concat(parts).toString()), send = (code: number, x: unknown) => { r.writeHead(code, { 'content-type': typeof x === 'string' ? 'text/html' : 'application/json' }); r.end(typeof x === 'string' ? x : JSON.stringify(x)) }
    if (me.mode === 'down') return void r.writeHead(503).end()
    if (me.mode === 'blocked') return void send(403, '<html>Forbidden</html>')
    if (!me.file || q.url !== `/${me.file.name}` || me.mode === 'html') return void send(me.mode === 'html' ? 200 : 404, '<!DOCTYPE html><html>Seite nicht gefunden</html>')
    if (q.method !== 'POST' || !me.file.text.includes(createHash('sha256').update(p.get('key') ?? '').digest('hex'))) return void send(403, { error: 'key' })
    if (me.mode === 'db') return void send(500, { error: 'db' })
    const s = me.shop, head = { v: 1, kind: s.kind }
    me.asked.push(p.get('do')!)
    if (p.get('do') === 'hello') {
      const names = s.kind === 'xt' ? rowsOf(s, 'system_status_description').filter((d) => rowsOf(s, 'system_status').some((x) => x.status_id === d.status_id && x.status_class === 'order_status')).map((d) => ({ id: d.status_id, name: d.status_name, code: d.language_code })) : rowsOf(s, 'orders_status').map((d) => ({ id: d.orders_status_id, name: d.orders_status_name, code: rowsOf(s, 'languages').find((l) => l.languages_id === d.language_id)?.code ?? null }))
      return void send(200, { ...head, base: s.config.DEFAULT_CURRENCY ?? '', statuses: names })
    }
    const from = p.get('from')!, since = p.get('since')!, after = Number(p.get('after')), size = Number(p.get('size')), past = rowsOf(s, 'orders_status_history'), changed = (o: Rows[number]) => [o.date_purchased!, o.last_modified ?? '', ...past.filter((h) => h.orders_id === o.orders_id).map((h) => h.date_added ?? '')].sort().at(-1)!
    const all = rowsOf(s, 'orders').filter((o) => o.date_purchased! >= from && (changed(o) > since || (changed(o) === since && Number(o.orders_id) > after))).sort((a, b) => changed(a).localeCompare(changed(b)) || Number(a.orders_id) - Number(b.orders_id)), part = all.slice(0, size), of = (name: string) => rowsOf(s, name).filter((x) => part.some((o) => o.orders_id === x.orders_id))
    send(200, {
      ...head, more: all.length > size, orders: part.map((o) => ({ ...pick([o], FILES.orders)[0], nr_changed: changed(o) })), products: pick(of('orders_products'), FILES.products), attributes: pick(of('orders_products_attributes'), FILES.attributes), totals: pick(of('orders_total'), FILES.totals), history: pick(of('orders_status_history'), FILES.history), stats: pick(of('orders_stats'), FILES.stats),
      lands: s.kind === 'xt' ? [] : rowsOf(s, 'countries').filter((c) => part.some((o) => [o.billing_country, o.delivery_country, o.customers_country].includes(c.countries_name))).map((c) => ({ name: c.countries_name, code: c.countries_iso_code_2 })),
    })
  })
  await new Promise<void>((ok) => { server.listen(port, '127.0.0.1', ok) })
  const out: FakeConnector = { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, shop, mode: 'ok', asked: [], stop: () => new Promise((ok) => { server.closeAllConnections(); server.close(() => ok()) }) }
  return out
}
