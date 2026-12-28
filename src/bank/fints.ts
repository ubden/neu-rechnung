/**
 * Kontoabruf über FinTS 3.0 mit PIN und TAN. Dieses Modul liest nur: anmelden, Konten nennen, Umsätze holen.
 * Aufträge wie Überweisungen gibt es hier nicht, und die Bibliothek dahinter kennt auch keine.
 */
import type { BankAccount, BankingInformation, CustomerMessage, Dialog, FinTSClient, Message } from 'lib-fints'
import { AppError } from '../core/errors.ts'
import { isIban } from '../core/ids.ts'
import { flickerCode } from './flicker.ts'

/** Frage der Bank an den Menschen davor */
export type BankAsk =
  | { ask: 'method'; options: { id: number; name: string; app: boolean }[] }
  | { ask: 'media'; options: string[] }
  | { ask: 'app'; text: string; /** So viele Sekunden will die Bank mindestens bis zur nächsten Nachfrage */ wait: number }
  | { ask: 'tan'; text: string; name: string; media?: string; image?: { mime: string; bytes: Uint8Array }; /** Code für den TAN-Generator, der ihn als Blinken vom Bildschirm liest */ flicker?: string }
export interface BankAnswer { method?: number; media?: string; tan?: string }
/** Ein Gespräch mit der Bank. Jede Frage hält es an, bis die Antwort da ist. */
export type Talk<T> = AsyncGenerator<BankAsk, T, BankAnswer | undefined>
export interface BankAccess { product: string; version: string; url: string; blz: string; login: string; pin: string; /** Stand der letzten Anmeldung */ info?: BankingInformation | null; method?: number; media?: string }
export interface BankDoc { name: string; bytes: Uint8Array }

const WAIT = 45_000
const clean = (s = '') => s.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, '').replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').trim().slice(0, 1500)

// ---- Antworten der Bank ----
interface Reply { success: boolean; requiresTan?: boolean; tanReference?: string; tanChallenge?: string; tanPhoto?: { mimeType: string; image: Uint8Array }; tanChallengeHhdUc?: string; tanMediaName?: string; bankAnswers: { code: number; text: string }[]; error?: { message: string } }
/** Was ein Rückmeldecode bedeutet, das Wichtigste zuerst. Aus der Liste der Deutschen Kreditwirtschaft. */
const MEANING: [string, number[]][] = [
  ['fints_locked', [9930, 9931, 3938]], ['fints_pin', [9942, 9910, 9340]], ['fints_product', [9078]], ['fints_tan', [9941, 9943]], ['fints_late', [9951]],
  ['fints_closed', [9333]], ['fints_method', [9380, 9961, 9991]], ['fints_down', [9997]],
]
const GENERIC = new Set([9000, 9010, 9050, 9800])
/** Der Fehler hinter einer Antwort. Mit derselben falschen PIN darf niemand von selbst noch einmal anfragen, deshalb wird hier genau unterschieden. */
export function bankFault(r: Pick<Reply, 'bankAnswers' | 'error'>): AppError {
  const bad = r.bankAnswers.filter((a) => a.code >= 9000 || a.code === 3938), has = (c: number[]) => bad.find((a) => c.includes(a.code))
  // 9910 steht für beides: falsche PIN und gesperrte PIN. Erst der Text verrät es.
  if (has([9910]) && /gesperrt|sperr/i.test(has([9910])!.text)) return new AppError('fints_locked')
  for (const [code, list] of MEANING) if (has(list)) return new AppError(code)
  if (!bad.length) return new AppError('fints_reply')
  const text = [...new Set((bad.some((a) => !GENERIC.has(a.code)) ? bad.filter((a) => !GENERIC.has(a.code)) : bad).map((a) => clean(a.text)))].join(' ')
  return new AppError('fints_bank', `${text.slice(0, 200)} (${bad.map((a) => a.code).join(', ')})`)
}
const check = (r: Reply): void => { if (!r.success) throw bankFault(r) }

// ---- Verbindung ----
type Lib = typeof import('lib-fints')
/** Schickt eine Nachricht an die Bank. Nie an eine andere Adresse: Sie enthält die PIN, deshalb wird keiner Weiterleitung gefolgt. */
async function post(lib: Lib, net: typeof fetch, url: string, m: CustomerMessage): Promise<Message> {
  let r: Response, text: string
  try {
    r = await net(url, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: Buffer.from(m.encode(), 'latin1').toString('base64'), redirect: 'error', signal: AbortSignal.timeout(WAIT) })
    text = await r.text()
  } catch (e) {
    if (e instanceof AppError) throw e
    const x = e as Error & { cause?: { code?: string; message?: string } }, why = `${x.message} ${x.cause?.code ?? ''} ${x.cause?.message ?? ''}`
    throw new AppError(/redirect/i.test(why) ? 'fints_address' : /cert|self.signed|SSL|TLS/i.test(why) ? 'fints_tls' : 'fints_offline')
  }
  if (!r.ok) throw new AppError(r.status >= 500 ? 'fints_down' : 'fints_address')
  const plain = Buffer.from(text, 'base64').toString('latin1')
  if (!plain.startsWith('HNHBK')) throw new AppError('fints_address')
  const o = m as CustomerMessage & { supportsPartedResponseSegments?: boolean; orderResponseSegId?: string }
  let reply: Message
  try { reply = lib.Message.decode(plain, o.supportsPartedResponseSegments ? o.orderResponseSegId : undefined) } catch { throw new AppError('fints_reply') }
  if (!reply.getBankAnswers().length) throw new AppError('fints_reply')
  return reply
}
type Order = Parameters<Dialog['addCustomerInteraction']>[0]
/** Was die Bibliothek nur für sich selbst vorsieht. Ihre Version steht deshalb fest in package.json, und die Tests laufen durch jeden dieser Wege. */
type Inner = Pick<Dialog, 'interactions' | 'currentInteractionIndex' | 'addCustomerInteraction' | 'start' | 'continue' | 'httpClient' | 'dialogId' | 'hasEnded'> & { sendAndHandle(m: unknown): Promise<Reply & { dialogId: string }>; createCurrentCustomerMessage(): unknown; checkEnded(r: unknown): void; endAfterFailure(): Promise<void> }
/** Das offene Gespräch eines Zugangs. Darin laufen alle Aufträge, damit eine Freigabe für alle Konten reicht. */
interface Open { d: Inner; end: Order }
const open = new WeakMap<FinTSClient, Open>()
async function client(a: BankAccess, net: typeof fetch): Promise<{ c: FinTSClient; lib: Lib }> {
  const lib = await import('lib-fints'), cfg = a.info?.bpd
    ? lib.FinTSConfig.fromBankingInformation(a.product, a.version, structuredClone(a.info), a.login, a.pin)
    : lib.FinTSConfig.forFirstTimeUse(a.product, a.version, a.url, a.blz, a.login, a.pin)
  const c = new lib.FinTSClient(cfg)
  // Jeder Dialog bringt seinen eigenen Weg ins Netz mit. Er bekommt unseren, damit die Sperren des Servers und die Zertifikate des Systems gelten.
  let dialog: Dialog | undefined
  Object.defineProperty(c, 'currentDialog', {
    get: () => dialog,
    set: (d: Dialog) => {
      d.httpClient = { sendMessage: (m: CustomerMessage) => post(lib, net, a.url, m) } as unknown as typeof d.httpClient
      const o = open.get(c); dialog = o && !o.d.hasEnded ? inside(o.d) : d
    },
  })
  return { c, lib }
}
/** Hängt einen Auftrag an das offene Gespräch, statt für ihn ein neues mit eigener Freigabe zu beginnen. */
function inside(d: Inner): Dialog {
  let order: Order
  const only = (r: unknown) => new Map([[order.segId, r]])
  return {
    addCustomerInteraction(i: Order) { d.addCustomerInteraction(order = i); d.currentInteractionIndex = d.interactions.indexOf(i) },
    async start() {
      const r = await d.sendAndHandle(d.createCurrentCustomerMessage())
      d.checkEnded(r); d.dialogId = r.dialogId; if (r.success && !r.requiresTan) d.currentInteractionIndex++
      return only(r)
    },
    async continue(ref: string, tan?: string) { return only((await d.continue(ref, tan)).get(order.segId)) },
  } as unknown as Dialog
}
/** Beginnt ein Gespräch und wartet, bis die Bank die Anmeldung freigegeben hat. `stay` lässt es für die Aufträge offen. */
async function* enter(c: FinTSClient, lib: Lib, stay: boolean): Talk<Reply> {
  const d = new lib.Dialog(c.config, !stay) as unknown as Inner, login = (r: Map<string, unknown>) => r.get('HKIDN') as Reply
  ;(c as unknown as { currentDialog: Inner }).currentDialog = d
  let end: Order
  if (stay) {
    // Das Ende gehört erst hinter den letzten Auftrag. Einreihen kann die Bibliothek nur davor, deshalb liegt es dafür kurz wieder in der Liste.
    end = d.interactions.pop()!; const add = d.addCustomerInteraction.bind(d)
    d.addCustomerInteraction = (i, after) => { d.interactions.push(end); try { add(i, after) } finally { d.interactions.pop() } }
    // Kann die Bibliothek einen Auszug nicht deuten, gibt sie das Gespräch auf. Hier deutet ihn aber das eigene Einlesen, und das nächste Konto wartet noch.
    d.endAfterFailure = async () => {}
  }
  const r = yield* approve(c, login(await d.start()), async (ref, tan) => login(await d.continue(ref, tan)))
  if (stay && r.success) open.set(c, { d, end: end! })
  return r
}
/** Beendet das Gespräch. Klappt das nicht, beendet es die Bank nach einigen Minuten selbst. */
export async function bankLeave(c: FinTSClient): Promise<void> {
  const o = open.get(c); open.delete(c)
  if (!o || o.d.hasEnded) return
  o.d.interactions.push(o.end); o.d.currentInteractionIndex = o.d.interactions.length - 1
  try { await o.d.sendAndHandle(o.d.createCurrentCustomerMessage()) } catch { /* siehe oben */ }
}

const IMAGE = /^image\/(png|jpeg|jpg|gif|bmp)$/i
/** Läuft so lange, bis die Bank keine Freigabe mehr will. In der Banking-App fragt es nach, sonst wartet es auf die TAN. */
async function* approve<R extends Reply>(c: FinTSClient, first: R, more: (ref: string, tan?: string) => Promise<R>): Talk<R> {
  const m = c.config.selectedTanMethod, d = m?.decoupled
  let r = first, asked = 0
  while (r.requiresTan) {
    const ref = r.tanReference, text = clean(r.tanChallenge)
    if (!ref) throw new AppError('fints_reply')
    if (m?.isDecoupled) {
      if (asked >= (d?.maxStatusRequests || 90)) throw new AppError('fints_late')
      yield { ask: 'app', text, wait: Math.min(60, Math.max(2, (asked++ ? d?.waitingSecondsBetweenStatusRequests : d?.waitingSecondsBeforeFirstStatusRequest) || 3)) }
      r = await more(ref)
    } else {
      const p = r.tanPhoto, image = p && IMAGE.test(p.mimeType) && p.image.length > 50 ? { mime: p.mimeType.toLowerCase(), bytes: p.image } : undefined, code = !image && r.tanChallengeHhdUc ? flickerCode(r.tanChallengeHhdUc) : null
      let tan = ''
      while (!tan) tan = (yield { ask: 'tan', text, name: m?.name ?? '', ...(r.tanMediaName ? { media: r.tanMediaName } : {}), ...(image ? { image } : {}), ...(code ? { flicker: code } : {}) })?.tan?.replace(/\s/g, '') ?? ''
      r = await more(ref, tan)
    }
  }
  return r
}

/** Meldet sich an und lässt das Gespräch offen, bis `bankLeave` es beendet. Beim ersten Mal fragt sie nach dem Verfahren, wenn die Bank mehrere anbietet. */
export async function* bankLogin(a: BankAccess, net: typeof fetch): Talk<FinTSClient> {
  try { return yield* signIn(a, net) } catch (e) { if (a.method === undefined || !(e instanceof AppError) || e.code !== 'fints_method') throw e }
  // Das gemerkte Verfahren gilt nicht mehr, etwa nach einem Wechsel im Online-Banking. Die PIN stimmt, also gleich nach dem neuen fragen.
  return yield* signIn({ ...a, info: null, method: undefined, media: undefined }, net)
}
async function* signIn(a: BankAccess, net: typeof fetch): Talk<FinTSClient> {
  const { c, lib } = await client(a, net), cfg = c.config, usable = () => cfg.availableTanMethods.filter((m) => m.version >= 6)
  if (!usable().some((m) => m.id === a.method)) {
    check(await c.synchronize())
    const list = usable()
    if (!list.length) throw new AppError('fints_method')
    let id = list.length === 1 ? list[0].id : undefined
    while (!list.some((m) => m.id === id)) id = (yield { ask: 'method', options: list.map((m) => ({ id: m.id, name: m.name, app: m.isDecoupled })) })?.method
    c.selectTanMethod(id!)
  } else c.selectTanMethod(a.method!)
  const m = cfg.selectedTanMethod!
  if (a.media && m.activeTanMedia.includes(a.media)) c.selectTanMedia(a.media)
  else if ((m.tanMediaRequirement ?? 0) > 0 && c.canGetTanMedia()) {
    const r = await c.getTanMedia()
    // Manche Banken geben die Namen nicht heraus. Das hält nur auf, wenn die Anmeldung selbst falsch war.
    if (!r.success) { const f = bankFault(r); if (f.code === 'fints_pin' || f.code === 'fints_locked' || f.code === 'fints_product') throw f }
    const l = r.success && !r.requiresTan ? r.tanMediaList ?? [] : []
    let name = l.length === 1 ? l[0] : undefined
    while (l.length && !l.includes(name!)) name = (yield { ask: 'media', options: l })?.media
    if (name) c.selectTanMedia(name)
  }
  // Eine Kennung für dieses Programm vergeben die meisten Banken schon bei der ersten Anfrage, manche erst nach einer Freigabe.
  const known = () => cfg.bankingInformation.systemId !== '0'
  if (!known()) check(yield* enter(c, lib, false))
  let r = yield* enter(c, lib, true)
  // Die Bank kennt die gespeicherte Kennung nicht mehr und vergibt eine neue.
  if (!r.success && known() && r.bankAnswers.some((x) => x.code === 9391)) { cfg.bankingInformation.systemId = '0'; check(yield* enter(c, lib, false)); r = yield* enter(c, lib, true) }
  check(r)
  return c
}

export interface FoundAccount { iban: string; bic: string; holder: string; name: string }
const ibanOf = (a: BankAccount, blz: string): string => {
  if (isIban(a.iban)) return a.iban!
  const n = /^\d{1,10}$/.test(a.accountNumber) && /^\d{8}$/.test(blz) ? blz + a.accountNumber.padStart(10, '0') : ''
  return n ? `DE${String(98n - (BigInt(`${n}131400`) % 97n)).padStart(2, '0')}${n}` : ''
}
const readable = (c: FinTSClient): BankAccount[] => (c.config.bankingInformation.upd?.bankAccounts ?? []).filter((a) => (!a.currency || a.currency === 'EUR') && c.canGetAccountStatements(a))
/** Konten, deren Umsätze die Bank herausgibt. Depots, Kreditkarten und Fremdwährungen gehören nicht dazu. */
export function bankAccounts(c: FinTSClient): FoundAccount[] {
  const seen = new Set<string>(), blz = c.config.bankId
  return readable(c).flatMap((a) => { const iban = ibanOf(a, blz); if (!iban || seen.has(iban)) return []; seen.add(iban); return [{ iban, bic: a.bic ?? '', holder: a.holder1 ?? '', name: a.product ?? '' }] })
}
/** So viele Tage reichen die Umsätze bei dieser Bank zurück */
export function bankDays(c: FinTSClient, iban: string): number {
  const a = readable(c).find((x) => ibanOf(x, c.config.bankId) === iban), camt = !!a && c.config.isAccountTransactionSupported(a, 'HKCAZ')
  return c.config.getTransactionParameters<{ maxDays?: number }>(camt ? 'HKCAZ' : 'HKKAZ')?.maxDays || 90
}
/** Holt die gebuchten Umsätze eines Kontos ab diesem Tag, so wie die Bank sie schickt */
export async function* bankStatements(c: FinTSClient, iban: string, from: string): Talk<BankDoc[]> {
  const a = readable(c).find((x) => ibanOf(x, c.config.bankId) === iban)
  if (!a) throw new AppError('fints_account')
  const r = yield* approve(c, await c.getAccountStatements(a, new Date(`${from}T00:00:00Z`)), (ref, tan) => c.getAccountStatementsWithTan(ref, tan))
  const docs = (r.rawDocuments ?? []).map((d, i) => ({ name: `${i + 1}.${d.format === 'camt' ? 'xml' : 'sta'}`, bytes: d.bytes }))
  if (r.success) return docs
  // Kein Auszug für dieses Konto ist keine Störung.
  if (r.bankAnswers.some((x) => x.code === 9998)) return []
  // Die Auszüge sind da, nur die Bibliothek konnte sie nicht deuten. Das übernimmt ohnehin das eigene Einlesen.
  if (docs.length && !r.bankAnswers.some((x) => x.code >= 9000)) return docs
  throw bankFault(r)
}
