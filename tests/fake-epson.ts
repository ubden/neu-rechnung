/** Nachgebaute TSE von Epson auf diesem Rechner. Hält sich an Reihenfolge, Rollen und Fehler der Beschreibung, die Signaturen gelten nicht. */
import { createHash, generateKeyPairSync, randomBytes, sign, verify } from 'node:crypto'
import { createServer, type AddressInfo, type Socket } from 'node:net'

interface Tx { tx: number; client: string; type: string; data: string; time: string; counter: number; signature: string; done: boolean }
/** `down`: nimmt keine Verbindung an, `missing`: Treiber läuft, aber kein Stick, `used`: an eine andere Kasse vergeben */
export interface FakeEpson {
  port: number; mode: 'ok' | 'down' | 'missing' | 'used'; calls: string[]; txs: Tx[]; clients: Set<string>; started: Set<number>; puk?: string; admin?: string; pin?: string; blocked: number
  /** Führt diesen Befehl aus und lässt die Antwort einmal verloren gehen */ lose: string | null
  /** Selbsttest fällig, Uhr und Anmeldungen weg, wie nach 25 Stunden */ morning(): void; /** Als steckte sie an einem anderen Rechner */ move(): void; check(t: Tx): boolean; reset(): void; stop(): Promise<void>
}
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'), un = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&')
const get = (s: string, t: string) => un(new RegExp(`<${t}>([\\s\\S]*?)</${t}>`).exec(s)?.[1] ?? ''), now = () => `${new Date().toISOString().slice(0, 19)}Z`

export async function fakeEpson(port = 0): Promise<FakeEpson> {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' }), der = publicKey.export({ type: 'spki', format: 'der' }).subarray(-65), serial = createHash('sha256').update(der).digest('base64'), socks = new Set<Socket>()
  const pem = Buffer.from(`-----BEGIN CERTIFICATE-----\n${Buffer.from(`Testzertifikat ${serial}`.repeat(20)).toString('base64').match(/.{1,64}/g)!.join('\n')}\n-----END CERTIFICATE-----\n-----BEGIN CERTIFICATE-----\nQUJD\n-----END CERTIFICATE-----\n`).toString('base64')
  let tested = true, timed = false, admin = false, counter = 0, no = 0, host = true, chunks: string[] | null = null, holder: Socket | null = null
  const users = new Set<string>(), challenges = new Map<string, string>(), text = (t: Tx) => `${serial}|${t.tx}|${t.client}|${t.type}|${t.data}|${t.counter}`
  const fake: FakeEpson = {
    port: 0, mode: 'ok', calls: [], txs: [], clients: new Set(), started: new Set(), blocked: 0, lose: null, morning: () => { tested = false; timed = false; users.clear(); admin = false }, move: () => { host = false; tested = false; timed = false; users.clear() }, check: (t) => verify('sha256', Buffer.from(text(t)), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(t.signature, 'base64')),
    reset: () => { fake.puk = fake.admin = fake.pin = undefined; fake.clients.clear(); fake.started.clear(); fake.txs.length = 0; fake.blocked = 0; users.clear(); admin = false; timed = false; tested = true; host = true; counter = no = 0 },
    stop: () => new Promise((ok) => { for (const s of socks) s.destroy(); server.close(() => ok()) }),
  }
  let left: number | undefined, tries = 0
  const run = (fn: string, i: Record<string, any>): Record<string, unknown> | string => {
    left = undefined
    if (fake.mode === 'missing') return 'OTHER_ERROR_NO_STORAGE_FOUND'
    if (chunks && !['GetExportData', 'FinalizeExport', 'CancelExport', 'GetStorageInfo', 'LogOutForAdmin'].includes(fn)) return 'OTHER_ERROR_CURRENTLY_EXPORTING'
    const proven = (user: string) => { const c = challenges.get(user); challenges.delete(user); return !!c && createHash('sha256').update(`${c}EPSONKEY`).digest('base64') === i.hash }, setUp = !!fake.puk
    const log = (t: Tx): Tx => { t.counter = ++counter; t.time = now(); t.signature = sign('sha256', Buffer.from(text(t)), { key: privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64'); fake.txs.push({ ...t }); return t }
    const may = (client: string) => !tested ? 'TSE1_ERROR_WRONG_STATE_NEEDS_SELF_TEST_PASSED' : !users.has(client) ? 'OTHER_ERROR_UNAUTHENTICATED_TIME_ADMIN_USER' : !timed ? 'TSE1_ERROR_NO_TIME_SET' : !fake.clients.has(client) ? 'TSE1_ERROR_CLIENT_NOT_REGISTERED' : null
    const role = admin ? null : 'OTHER_ERROR_UNAUTHENTICATED_ADMIN_USER'
    switch (fn) {
      case 'GetStorageInfo': return { vendorType: 'TSE1', tseInformation: { tseInitializationState: setUp ? 'INITIALIZED' : 'UNINITIALIZED', serialNumber: serial, tsePublicKey: der.toString('base64'), signatureAlgorithm: 'ecdsa-plain-SHA256', tseDescription: 'Testgerät BSI-K-TR-0000-2026', certificateExpirationDate: '2031-05-31T23:59:59Z', hasPassedSelfTest: tested, hasValidTime: timed, startedTransactions: String(fake.started.size) }, smartInformation: { isReplacementNeeded: false, tseHealth: 'PASS' } }
      case 'GetLogMessageCertificate': return { logMessageCertificate: pem }
      case 'SetUp': {
        if (setUp) return 'OTHER_ERROR_TSE_ALREADY_SET_UP'
        if (!/^\d{6}$/.test(i.puk) || !/^\d{5}$/.test(i.adminPIN) || !/^\d{5}$/.test(i.timeAdminPIN)) return 'TSE1_ERROR_INVALID_PARAMETER'
        Object.assign(fake, { puk: i.puk, admin: i.adminPIN, pin: i.timeAdminPIN }); fake.clients.add('EPSON_TEST'); tested = true; return {}
      }
      case 'SetUpForPrinter': if (role) return role; host = true; tested = true; timed = false; return {}
      case 'GetChallenge': { const c = randomBytes(8).toString('hex'); challenges.set(i.userId, c); return { challenge: c } }
      case 'AuthenticateUserForAdmin': {
        if (!proven('Administrator')) return 'OTHER_ERROR_HOST_AUTHENTICATION_FAILED'
        if (fake.blocked >= 3) return 'TSE1_ERROR_AUTHENTICATION_PIN_BLOCKED'
        if (i.pin !== fake.admin) { left = 3 - ++fake.blocked; return 'TSE1_ERROR_AUTHENTICATION_FAILED' }
        fake.blocked = 0; admin = true; return {}
      }
      case 'AuthenticateUserForTimeAdmin': if (!tested) return 'TSE1_ERROR_WRONG_STATE_NEEDS_SELF_TEST'; if (!proven(i.clientId)) return 'OTHER_ERROR_HOST_AUTHENTICATION_FAILED'; if (i.pin !== fake.pin) return 'TSE1_ERROR_AUTHENTICATION_FAILED'; users.add(i.clientId); return {}
      case 'AuthenticateHost': return proven(i.userId) ? {} : 'OTHER_ERROR_HOST_AUTHENTICATION_FAILED'
      case 'DeauthenticateHost': return {}
      case 'UnblockUserForAdmin': if (tries >= 3) return 'TSE1_ERROR_AUTHENTICATION_PIN_BLOCKED'; if (i.puk !== fake.puk) { left = 3 - ++tries; return 'TSE1_ERROR_AUTHENTICATION_FAILED' } tries = 0; fake.admin = i.newPin; fake.blocked = 0; return {}
      case 'LogOutForAdmin': admin = false; return {}
      case 'RunTSESelfTest': if (!host || !setUp) return 'TSE1_ERROR_CLIENT_NOT_REGISTERED'; tested = true; timed = false; return {}
      case 'UpdateTimeForFirst': if (!users.has(i.userId) && !(admin && i.userId === 'Administrator')) return 'OTHER_ERROR_UNAUTHENTICATED_USER'; if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(i.newDateTime)) return 'JSON_ERROR_INVALID_TIME_FORMAT'; timed = true; return {}
      case 'GetRegisteredClientList': return role ?? { registeredClientIdList: [...fake.clients] }
      case 'RegisterClient': if (role) return role; if (!/^[A-Za-z0-9'(+,\-/:=? ]+$/.test(i.clientId) || i.clientId.includes('EPSON')) return 'TSE1_ERROR_INVALID_PARAMETER'; fake.clients.add(i.clientId); return {}
      case 'StartTransaction': { const no2 = may(i.clientId); if (no2) return no2; const t = log({ tx: ++no, client: i.clientId, type: i.processType, data: i.processData, time: '', counter: 0, signature: '', done: false }); fake.started.add(no); return { transactionNumber: String(no), logTime: t.time, serialNumber: serial, signatureCounter: String(t.counter), signature: t.signature } }
      case 'FinishTransaction': { const no2 = may(i.clientId); if (no2) return no2; const n = Number(i.transactionNumber); if (!fake.started.delete(n)) return 'TSE1_ERROR_TRANSACTION_NOT_STARTED'; const t = log({ tx: n, client: i.clientId, type: i.processType, data: Buffer.from(i.processData, 'base64').toString(), time: '', counter: 0, signature: '', done: true }); return { logTime: t.time, signatureCounter: String(t.counter), signature: t.signature } }
      case 'GetStartedTransactionList': return { startedTransactionNumberList: [...fake.started] }
      case 'GetLastTransactionResponse': { const t = fake.txs.findLast((x) => x.client === i.clientId); return t ? { logTime: t.time, signatureCounter: t.counter, transactionNumber: t.tx, signature: t.signature, serialNumber: serial } : 'TSE1_ERROR_NO_LAST_TRANSACTION' }
      case 'ArchiveExport': { if (role) return role; if (!timed) return 'OTHER_ERROR_NO_TIME_SET_BEFORE_EXPORT'; const all = Buffer.from(fake.txs.map(text).join('\n').padEnd(1536, '\0')); chunks = [all.subarray(0, 700), all.subarray(700)].map((b) => b.toString('base64')); return { tarExportSize: String(all.length) } }
      case 'GetExportData': if (!chunks) return 'OTHER_ERROR_NO_EXPORT_STARTED'; return { exportData: chunks.shift(), exportStatus: chunks.length ? 'EXPORT_INCOMPLETE' : 'EXPORT_COMPLETE' }
      case 'FinalizeExport': chunks = null; return {}
      case 'CancelExport': if (!chunks) return 'OTHER_ERROR_NO_EXPORT_STARTED'; chunks = null; return {}
      default: return 'JSON_ERROR_UNEXPECTED_FUNCTION'
    }
  }
  const server = createServer((s) => {
    if (fake.mode === 'down') { s.destroy(); return }
    socks.add(s); s.on('close', () => { socks.delete(s); if (holder === s) holder = null }); s.on('error', () => undefined)
    let buf = ''
    const tell = (x: string) => s.write(`${x}\0`)
    tell(`<connect><data><client_id>sock${randomBytes(4).toString('hex')}</client_id><protocol_version>2</protocol_version></data></connect>`)
    s.on('data', (d) => {
      buf += d.toString()
      for (let i = buf.indexOf('\0'); i >= 0; i = buf.indexOf('\0')) {
        const m = buf.slice(0, i), id = get(m, 'device_id'); buf = buf.slice(i + 1)
        if (m.startsWith('<open_device>')) { const ok = id !== 'local_TSE' ? 'DEVICE_NOT_FOUND' : fake.mode === 'used' || (holder && holder !== s) ? 'DEVICE_IN_USE' : 'OK'; if (ok === 'OK') holder = s; tell(`<open_device><device_id>${id}</device_id><code>${ok}</code><data_id>1</data_id></open_device>`) }
        else if (m.startsWith('<close_device>')) { if (holder === s) holder = null; tell(`<close_device><device_id>${id}</device_id><code>OK</code></close_device>`) }
        else if (m.startsWith('<device_data>')) {
          const q = JSON.parse(get(m, 'requestdata')) as { function: string; input: Record<string, any> }, r = holder === s ? run(q.function, q.input) : 'OTHER_ERROR_FATAL'
          fake.calls.push(typeof r === 'string' ? `${q.function} ${r}` : q.function)
          if (fake.lose === q.function) { fake.lose = null; s.destroy(); return }
          tell(`<device_data><device_id>${id}</device_id><data_id>2</data_id><data><type>onoperateresult</type><success>true</success><code>SUCCESS</code><resultdata>${esc(JSON.stringify({ result: typeof r === 'string' ? r : 'EXECUTION_OK', function: q.function, output: typeof r === 'string' ? (left === undefined ? {} : { remainingRetries: left }) : r }))}</resultdata></data></device_data>`)
        }
      }
    })
  })
  await new Promise<void>((ok) => server.listen(port, '127.0.0.1', ok))
  fake.port = (server.address() as AddressInfo).port
  return fake
}
