/** Nachgebautes Kartengerät auf diesem Rechner. Spricht ZVT wie im Protokoll beschrieben, es fließt kein Geld. */
import { createServer, type Socket } from 'node:net'
import type { AddressInfo } from 'node:net'
import { apdu, fields, split, tlv, type Apdu } from '../src/devices/zvt.ts'

/** `lost`: Verbindung reißt nach der Genehmigung, bevor die Kasse bestätigt. `late`: erst nach der Bestätigung. `mute`: Gerät nimmt den Auftrag an und verstummt, die Zahlung klappt trotzdem. `gone`: verstummt und gibt danach keine Auskunft. */
export type ZvtMode = 'ok' | 'decline' | 'pin' | 'lost' | 'late' | 'mute' | 'muteno' | 'gone' | 'busy' | 'attention' | 'hold'
export interface FakeZvt { port: number; mode: ZvtMode; /** Pause zwischen den Meldungen */ pace: number; calls: string[]; booked: { kind: 'pay' | 'reversal' | 'refund'; amount: number; trace: number; ok: boolean; at: Date }[]; oldTlv: boolean; stop(): Promise<void> }
const bcd = (n: number | string, bytes: number) => Buffer.from(String(n).padStart(bytes * 2, '0'), 'hex')
const two = (n: number) => String(n).padStart(2, '0')

export async function fakeZvt(port = 0): Promise<FakeZvt> {
  const socks = new Set<Socket>()
  const fake: FakeZvt = { port: 0, mode: 'ok', pace: 5, calls: [], booked: [], oldTlv: false, stop: () => new Promise((ok) => { for (const s of socks) s.destroy(); server.close(() => ok()) }) }
  let trace = 100
  const status = (b: FakeZvt['booked'][number], code = b.ok ? 0 : 5) => {
    const d = b.at, name = Buffer.from('girocard\0', 'latin1')
    return Buffer.concat([Buffer.from([0x27, code, 0x04]), bcd(b.amount, 6), Buffer.from([0x49, 0x09, 0x78, 0x0b]), bcd(b.trace, 3), Buffer.from([0x0c]), bcd(`${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}`, 3), Buffer.from([0x0d]), bcd(`${two(d.getMonth() + 1)}${two(d.getDate())}`, 2), Buffer.from([0x19, 0x70, 0x29]), bcd('62349876', 4), Buffer.from([0x22, 0xf1, 0xf0]), Buffer.from('672700eeeeeeeeee1234', 'hex'), Buffer.from([0x87]), bcd(b.trace % 10000, 2), Buffer.from([0x8a, 5, 0x8b, 0xf0, 0xf0 | name.length]), name])
  }
  const server = createServer((s) => {
    socks.add(s); s.on('close', () => socks.delete(s)); s.on('error', () => undefined)
    let buf: Buffer = Buffer.alloc(0), print = false, block = false, aborted = false, running = false
    const inbox: Apdu[] = []; let wake: (() => void) | undefined
    const nap = (ms = fake.pace) => new Promise((ok) => setTimeout(ok, ms))
    /** Sendet und wartet auf die Bestätigung der Kasse */
    const tell = async (cmd: number, data?: Buffer): Promise<boolean> => { if (s.destroyed) return false; s.write(apdu(cmd, data)); while (!inbox.length && !s.destroyed) await new Promise<void>((ok) => { wake = ok; setTimeout(ok, 50) }); return inbox.shift()?.cmd === 0x8000 }
    const paper = async (b: FakeZvt['booked'][number]) => {
      if (!print) return
      const lines = (kind: string) => [[0x40, `* * ${kind} * *`], [0, ''], [0, 'girocard'], [0, 'Betrag EUR                    ' + (b.amount / 100).toFixed(2).padStart(10)], [0, `Terminal-ID                    62349876`], [0x40, b.ok ? 'Zahlung erfolgt' : 'Vorgang abgebrochen'], [0, 'Bitte aufbewahren, g\x81ltig als Beleg'], [0x81, '']] as [number, string][]
      for (const [type, kind] of [[1, 'H\x84ndlerbeleg'], [2, 'Kundenbeleg']] as const) {
        const l = lines(kind)
        if (block) { const box = Buffer.concat(l.map(([a, t]) => (a === 0x81 ? Buffer.from([0x09, 1, a]) : Buffer.concat([Buffer.from([0x09, 1, a, 0x07, t.length]), Buffer.from(t, 'latin1')])))), all = Buffer.concat([Buffer.from([0x1f, 0x07, 1, type, 0x25, 0x82, box.length >> 8, box.length & 0xff]), box]); await tell(0x06d3, Buffer.concat([Buffer.from([0x06, 0x82, all.length >> 8, all.length & 0xff]), all])) }
        else for (const [a, t] of l) await tell(0x06d1, Buffer.concat([Buffer.from([a]), Buffer.from(t, 'latin1'), Buffer.from([0x06, 4, 0x1f, 0x07, 1, type])]))
      }
    }
    const money = async (kind: 'pay' | 'reversal' | 'refund', amount: number) => {
      const b = { kind, amount, trace: ++trace, ok: true, at: new Date() }, mode = fake.mode
      if (mode === 'gone') { s.destroy(); return }
      if (mode === 'mute' || mode === 'muteno') { b.ok = mode === 'mute'; fake.booked.push(b); s.destroy(); return }
      await tell(0x04ff, Buffer.from([0x0a, 0x02])); await nap()
      for (let i = 0; mode === 'hold' && !aborted && !s.destroyed && i < 6000; i++) await nap(10)
      if (aborted) { await tell(0x061e, Buffer.from([0x6c])); return }
      if (mode === 'pin') { await tell(0x04ff, Buffer.from([0x15])); await nap() }
      await tell(0x04ff, Buffer.from([0x04])); await nap()
      if (mode === 'decline') { b.ok = false; await tell(0x040f, status(b)); await paper(b); await tell(0x061e, Buffer.from([0x05])); return }
      if (mode === 'lost') { s.write(apdu(0x040f, status(b)), () => setTimeout(() => s.destroy(), 10)); return }
      if (!(await tell(0x040f, status(b)))) return
      fake.booked.push(b)
      if (mode === 'late') { s.destroy(); return }
      await tell(0x04ff, Buffer.from([0x0b])); await paper(b); await tell(0x060f)
    }
    const handle = async (m: Apdu) => {
      const name = m.cmd.toString(16).padStart(4, '0'); fake.calls.push(name)
      if (m.cmd === 0x06b0) { s.write(Buffer.from([0x80, 0, 0])); aborted = true; return }
      while (running) await nap(2)
      running = true
      try {
        if (m.cmd === 0x0600) {
          const box = tlv(fields(m.data.subarray(6)).get(0x06))
          if (box.length && fake.oldTlv) { s.write(Buffer.from([0x84, 0x83, 0])); return }
          print = !!(m.data[3] & 0x80); block = !!box.find((x) => x.tag === 0x26)?.value.includes(0xd3)
          s.write(Buffer.from([0x80, 0, 0])); await tell(0x060f, Buffer.concat([Buffer.from([0x19, fake.mode === 'attention' ? 1 : 0, 0x29]), bcd('62349876', 4), Buffer.from([0x49, 0x09, 0x78])])); return
        }
        if (fake.mode === 'busy' || (fake.mode === 'gone' && m.cmd !== 0x0601)) { s.write(Buffer.from([0x84, 0x9c, 0])); return }
        const f = fields(m.cmd === 0x0601 ? m.data : m.data.subarray(3)), amount = Number(f.get(0x04)?.toString('hex') ?? 0)
        if (m.cmd === 0x0630) { const old = fake.booked.find((b) => b.trace % 10000 === Number(f.get(0x87)?.toString('hex')) && b.ok); if (!old) { s.write(Buffer.from([0x84, 0xb5, 0])); return } s.write(Buffer.from([0x80, 0, 0])); await money('reversal', old.amount); return }
        s.write(Buffer.from([0x80, 0, 0]))
        if (m.cmd === 0x0601) await money('pay', amount)
        else if (m.cmd === 0x0631) await money('refund', amount)
        else if (m.cmd === 0x0620) { const b = fake.booked.at(-1); if (b) { await tell(0x040f, status(b)); await tell(0x060f) } else await tell(0x061e, Buffer.from([0x83])) }
        else if (m.cmd === 0x0650) { await tell(0x040f, Buffer.concat([Buffer.from([0x27, 0, 0x04]), bcd(fake.booked.reduce((a, b) => a + (b.kind === 'pay' ? b.amount : -b.amount), 0), 6)])); await tell(0x060f) }
        else await tell(0x061e, Buffer.from([0x83]))
      } finally { running = false; aborted = false }
    }
    s.on('data', (d: Buffer) => { const r = split(Buffer.concat([buf, d])); buf = r.rest; for (const m of r.list) if (m.cmd >> 8 === 0x80 || m.cmd >> 8 === 0x84) { inbox.push(m); wake?.() } else void handle(m) })
  })
  await new Promise<void>((ok) => server.listen(port, '127.0.0.1', ok))
  fake.port = (server.address() as AddressInfo).port
  return fake
}
