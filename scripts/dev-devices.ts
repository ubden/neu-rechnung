/** Nachgebaute Geräte zum Ausprobieren, nur auf diesem Rechner: Kartengerät (ZVT), SumUp und TSE von Epson. Kein Geld, keine echten Signaturen.
 *  Verhalten umstellen: POST http://127.0.0.1:5193/zvt?mode=decline, /sumup?mode=drop, /epson?mode=down (oder pace=<ms>) */
import { createServer } from 'node:http'
import { writeFileSync } from 'node:fs'
import { fakeEpson } from '../tests/fake-epson.ts'
import { fakeSumUp } from '../tests/fake-sumup.ts'
import { fakeZvt } from '../tests/fake-zvt.ts'

const zvt = await fakeZvt(5196), sumup = await fakeSumUp(5195), epson = await fakeEpson(5194), all: Record<string, object> = { zvt, sumup, epson }
zvt.pace = 700
if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify({ key: sumup.key, code: sumup.code }))
createServer((q, a) => {
  const u = new URL(q.url!, 'http://127.0.0.1'), d = all[u.pathname.slice(1)] as Record<string, unknown> | undefined
  if (q.method === 'POST' && d) for (const [k, v] of u.searchParams) d[k] = /^\d+$/.test(v) ? Number(v) : v === 'true' ? true : v
  a.end(JSON.stringify(d ? { mode: d.mode, calls: (d.calls as string[] | undefined)?.slice(-12) } : { devices: Object.keys(all) }))
}).listen(5193, '127.0.0.1')
console.log('Geräte bereit: Kartengerät 5196, SumUp 5195, TSE von Epson 5194, Steuerung 5193')
