/**
 * Kleiner Datenbankserver für die Tests: Hinter einem echten Netzanschluss steht PGlite. So lassen sich Anmeldung, zwei Benutzer und
 * abgerissene Verbindungen prüfen, ohne dass PostgreSQL installiert ist. PGlite kennt nur eine Sitzung, deshalb schaltet er zwischen den Verbindungen um.
 */
import { createServer, type Socket } from 'node:net'
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads'

interface Conn { id: number; socket: Socket; user: string; path: string; names: Set<string>; open: boolean; /** Nur lesen, so wie es die Verbindung beim Anmelden verlangt */ still: boolean; data: Buffer; ready: boolean }
const msg = (type: string, body: Buffer) => { const h = Buffer.alloc(5); h.write(type); h.writeInt32BE(body.length + 4, 1); return Buffer.concat([h, body]) }
const zero = (...s: string[]) => Buffer.from(s.map((x) => `${x}\0`).join(''))
const refuse = (code: string, text: string) => msg('E', Buffer.concat([zero('SFATAL', 'VFATAL', `C${code}`, `M${text}`), Buffer.from([0])]))

async function run(signal: Int32Array) {
  const { PGlite } = await import('@electric-sql/pglite'), { verifier } = await import('../src/db/pg-worker.ts'), db = await PGlite.create()
  // „besitzer“ darf wie bei den meisten Anbietern Benutzer anlegen, ohne alles zu dürfen. „gast“ darf nur Tabellen anlegen.
  await db.exec(`CREATE ROLE besitzer LOGIN CREATEROLE PASSWORD '${verifier('geheim')}'; CREATE ROLE gast LOGIN PASSWORD '${verifier('geheim')}'; GRANT CREATE ON DATABASE postgres TO besitzer, gast`)
  const all = new Set<Conn>(), log: string[] = []; let active: Conn | undefined, count = 0, busy = false, closed = false, trap: { word: string; after: boolean } | undefined
  const jobs: { c?: Conn; f(): Promise<void> }[] = []
  /** Immer nur eine Verbindung. Steckt eine mitten in einem Vorgang, kommt bis zu dessen Ende nur sie an die Reihe. */
  const next = () => {
    if (busy) return
    const i = active?.open ? jobs.findIndex((j) => j.c === active) : jobs.length ? 0 : -1; if (i < 0) return
    busy = true; jobs.splice(i, 1)[0].f().catch((e: unknown) => { console.error(e) }).finally(() => { busy = false; next() })
  }
  const alone = (f: () => Promise<void>, c?: Conn) => { jobs.push({ c, f }); next() }
  const enter = async (c: Conn) => {
    if (active === c) return
    if (active) { active.path = (await db.query<{ search_path: string }>('SHOW search_path')).rows[0].search_path }
    await db.exec(`RESET ROLE; SELECT set_config('search_path', '${c.path.replaceAll("'", "''")}', false), set_config('default_transaction_read_only', '${c.still ? 'on' : 'off'}', false), set_config('default_transaction_isolation', '${c.still ? 'repeatable read' : 'read committed'}', false); SET ROLE "${c.user}"`); active = c
  }
  const leave = (c: Conn) => { if (!all.delete(c)) return; alone(async () => { if (active === c || c.names.size) { if (c.open) await db.exec('ROLLBACK'); for (const n of c.names) await db.exec(`DEALLOCATE "${n}"`).catch(() => undefined); await db.exec('RESET ROLE'); if (active === c) active = undefined } }, c) }
  /** Jede Verbindung bekommt eigene Namen für ihre vorbereiteten Abfragen. */
  const rename = (c: Conn, m: Buffer): Buffer => {
    const t = String.fromCharCode(m[0]), b = m.subarray(5), end = b.indexOf(0), first = b.toString('utf8', 0, end), own = (n: string) => (n ? `c${c.id}_${n}` : n)
    if (t === 'P') { if (first) c.names.add(own(first)); return msg('P', Buffer.concat([zero(own(first)), b.subarray(end + 1)])) }
    if (t === 'B') { const e2 = b.indexOf(0, end + 1); return msg('B', Buffer.concat([zero(first, own(b.toString('utf8', end + 1, e2))), b.subarray(e2 + 1)])) }
    return m
  }
  const batch = (c: Conn, list: Buffer[]) => { alone(async () => {
    if (!all.has(c)) return
    await enter(c); const text = list[0][0] === 81 ? list[0].toString('utf8', 5, list[0].length - 1) : ''
    if (text) log.push(`${c.user}: ${text.slice(0, 200)}`)
    // Die Falle trennt genau bei diesem Befehl, davor oder nachdem er gewirkt hat.
    if (trap && text.startsWith(trap.word)) { const { after } = trap; trap = undefined; if (after) { await db.exec(text); c.open = false } c.socket.destroy(); leave(c); return }
    if (text === 'DEALLOCATE ALL') { for (const n of c.names) await db.exec(`DEALLOCATE "${n}"`).catch(() => undefined); c.names.clear(); list = [msg('Q', zero('RESET geqo'))] }
    const r = Buffer.from(await db.execProtocolRaw(Buffer.concat(list.map((m) => rename(c, m)))))
    // Die letzte Nachricht sagt, ob ein Vorgang offen ist.
    if (r.length > 5 && r[r.length - 6] === 90) c.open = r[r.length - 1] !== 73
    c.socket.write(r)
  }, c) }
  const server = createServer((socket) => {
    if (closed) { socket.destroy(); return }
    const c: Conn = { id: ++count, socket, user: '', path: '"$user", public', names: new Set(), open: false, still: false, data: Buffer.alloc(0), ready: false }; let pending: Buffer[] = []
    all.add(c); socket.setNoDelay(true); socket.on('error', () => undefined); socket.on('close', () => { leave(c) })
    socket.on('data', (d: Buffer) => {
      c.data = Buffer.concat([c.data, d])
      if (!c.user) { if (c.data.length < 4 || c.data.length < c.data.readInt32BE(0)) return; const f = c.data.toString('utf8', 8, c.data.readInt32BE(0)).split('\0'); c.data = c.data.subarray(c.data.readInt32BE(0)); c.user = f[f.indexOf('user') + 1]; c.still = (f[f.indexOf('options') + 1] ?? '').includes('read_only=on'); socket.write(msg('R', Buffer.from([0, 0, 0, 3]))) }
      while (c.data.length >= 5 && c.data.length > c.data.readInt32BE(1)) {
        const m = c.data.subarray(0, c.data.readInt32BE(1) + 1); c.data = c.data.subarray(m.length); const t = String.fromCharCode(m[0])
        if (t === 'X') { socket.end(); leave(c); return }
        if (t === 'p') { const password = m.toString('utf8', 5, m.length - 1); alone(async () => {
          const had = active
          if (had) { had.path = (await db.query<{ search_path: string }>('SHOW search_path')).rows[0].search_path; active = undefined }
          await db.exec('RESET ROLE'); const v = (await db.query<{ v: string }>('SELECT rolpassword v FROM pg_authid WHERE rolname = $1 AND rolcanlogin', [c.user])).rows[0]?.v, [, rounds, salt] = /^SCRAM-SHA-256\$(\d+):([^$]+)\$/.exec(v ?? '') ?? []
          if (!salt || verifier(password, Buffer.from(salt, 'base64'), Number(rounds)) !== v) { log.push(`${c.user}: abgelehnt`); socket.end(refuse('28P01', `password authentication failed for user "${c.user}"`)); return }
          log.push(`${c.user}: angemeldet`); socket.write(Buffer.concat([msg('R', Buffer.alloc(4)), msg('Z', Buffer.from('I'))]))
        }); continue }
        pending.push(m); if (t === 'Q' || t === 'S') { batch(c, pending); pending = [] }
      }
    })
  })
  const done = () => { Atomics.store(signal, 0, 1); Atomics.notify(signal, 0) }
  parentPort!.on('message', (m: string) => {
    if (m === 'stop') { server.close(); for (const c of [...all]) c.socket.destroy(); alone(async () => { await db.close(); parentPort!.postMessage('zu') }); return }
    if (m.startsWith('trap ')) { const [, when, ...w] = m.split(' '); trap = { word: w.join(' '), after: when === 'after' }; done(); return }
    if (m === 'log') { parentPort!.postMessage(log.splice(0)); return }
    if (m === 'down') closed = true
    if (m === 'up') closed = false
    if (m !== 'up') for (const c of [...all]) { c.socket.destroy(); leave(c) }
    alone(async () => { done() })
  })
  server.listen(0, '127.0.0.1', () => { parentPort!.postMessage((server.address() as { port: number }).port) })
}
if (!isMainThread && (workerData as { wire?: Int32Array } | null)?.wire) void run((workerData as { wire: Int32Array }).wire)

/** `trap` trennt beim nächsten Befehl, der so beginnt. `cut` trennt alle Verbindungen, `down` lässt auch keine neuen zu. Beide wirken, bevor der Aufruf zurückkehrt, also auch mitten in einem Vorgang. */
export async function wireServer() {
  const signal = new Int32Array(new SharedArrayBuffer(4)), w = new Worker(new URL('./pg-wire.ts', import.meta.url), { workerData: { wire: signal }, execArgv: [] })
  const next = <T>() => new Promise<T>((ok, no) => { w.once('message', ok); w.once('error', no) }), port = await next<number>()
  const tell = (m: string) => { Atomics.store(signal, 0, 0); w.postMessage(m); while (Atomics.load(signal, 0) === 0) if (Atomics.wait(signal, 0, 0, 10_000) === 'timed-out') throw new Error('Testserver antwortet nicht') }
  return { url: (user = 'besitzer', password = 'geheim') => `postgres://${user}:${password}@127.0.0.1:${port}/postgres`, cut: () => { tell('cut') }, trap: (word: string, after = false) => { tell(`trap ${after ? 'after' : 'before'} ${word}`) }, down: () => { tell('down') }, up: () => { tell('up') }, log: () => { w.postMessage('log'); return next<string[]>() }, stop: async () => { w.postMessage('stop'); await next(); return w.terminate() } }
}
