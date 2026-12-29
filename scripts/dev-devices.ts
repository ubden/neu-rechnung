/** Nachgebaute Geräte zum Ausprobieren, nur auf diesem Rechner: Kartengerät (ZVT) und SumUp. Es fließt kein Geld.
 *  Verhalten umstellen: POST http://127.0.0.1:5193/zvt?mode=decline, /sumup?mode=drop (oder pace=<ms>) */
import { createServer } from 'node:http'
import { writeFileSync } from 'node:fs'
import { fakeSumUp } from '../tests/fake-sumup.ts'
import { fakeZvt } from '../tests/fake-zvt.ts'

const zvt = await fakeZvt(5196), sumup = await fakeSumUp(5195), all: Record<string, object> = { zvt, sumup }
zvt.pace = 700
if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify({ key: sumup.key, code: sumup.code }))
createServer((q, a) => {
  const u = new URL(q.url!, 'http://127.0.0.1'), d = all[u.pathname.slice(1)] as Record<string, unknown> | undefined
  if (q.method === 'POST' && d) for (const [k, v] of u.searchParams) d[k] = /^\d+$/.test(v) ? Number(v) : v === 'true' ? true : v
  a.end(JSON.stringify(d ? { mode: d.mode, calls: (d.calls as string[] | undefined)?.slice(-12) } : { devices: Object.keys(all) }))
}).listen(5193, '127.0.0.1')
console.log('Geräte bereit: Kartengerät 5196, SumUp 5195, Steuerung 5193')
