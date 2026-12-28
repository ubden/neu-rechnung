/**
 * Voranmeldungen direkt an ELSTER. Aus, bis jemand die eigene Hersteller-ID, den eigenen ERiC-Ordner und ein Zertifikat hinterlegt.
 * Die Zeile in `elster_ops` entsteht vor dem Senden. Bleibt offen, ob eine Meldung ankam, entscheidet ein Mensch: Das Programm sendet nie von selbst ein zweites Mal.
 */
import { basename } from 'node:path'
import { localToday, m2, dec } from '../core/calc.ts'
import { certUntil, elsterXml, judge, notesOf, ustvaType, type ElsterKind, type ElsterReason, type EricAnswer } from '../core/elster.ts'
import { AppError } from '../core/errors.ts'
import { dueOf, isPeriod, whole } from '../core/vat.ts'
import { sha256 } from '../db/db.ts'
import type { EricDone, EricFound, EricHost } from '../elster/eric.ts'
import { OLDEST, type EricJob } from '../elster/job.ts'
import { VERSION, type App } from './app.ts'
import type { ElsterCheck, ElsterOp, ElsterState, ElsterTask, ElsterView, VatReport } from './types.ts'
import { putVatSpecial, vatRecord, vatSnapshot, vatSpecial, vatTaxNo, type Snapshot } from './vat.ts'
import { safeName } from './zip.ts'

interface Store { on: boolean; maker?: string; eric?: Omit<EricFound, 'lib' | 'sha'> & { version: string }; cert?: { name: string; until?: string }; test?: boolean; /** Wer den Hinweis der Steuerverwaltung wann gelesen hat */ read?: Record<string, string> }
interface Data { corrected: boolean; taxNo: string; snap?: Snapshot; amount?: string }
interface Row { id: number; kind: ElsterKind; period: string; test: number; state: 'open' | 'unknown' | 'sent' | 'failed'; data: string; created_at: string; sent_at: string | null; ticket: string | null; reason: string | null; detail: string | null; return_id: number | null; pdf: number }
/** Beides liegt verschlüsselt. So kann eine fremde Sicherung hier weder ein Zertifikat noch eine Bibliothek unterschieben. */
const CERT = 'elster_cert', LIB = 'elster_lib'
const read = (app: App): Store => app.setting<Store>('elster') ?? { on: false }
const put = (app: App, s: Store, detail: unknown): void => { app.setSetting('elster', s); app.db.audit('update', 'elster', null, detail) }
const write = (app: App, s: Store, detail: unknown): void => app.db.tx(() => put(app, s, detail))
const now = () => new Date().toISOString()
const me = (app: App): string => app.opt.user?.()?.id ?? 'local'
/** Auf dem Server legt der Betreiber den Ordner fest. Sonst könnte jemand über das Netz fremden Code laden lassen. */
const possible = (app: App): boolean => (app.opt.elster ? app.opt.elster.can && (!app.opt.server || !!app.opt.elster.folder) : !app.opt.server)
const host = (app: App): EricHost => { const h = app.opt.elster; if (!h || !possible(app)) throw new AppError('elster_here'); return h }

/** Eingerichtet, auch wenn gerade eine Hilfsarbeit ohne ERiC fragt */
export const elsterUsed = (app: App): boolean => { const s = read(app); return s.on && !!s.maker && !!s.eric && !!s.cert }
export const elsterReady = (app: App): boolean => elsterUsed(app) && !!app.opt.elster && possible(app)
export function elsterState(app: App): ElsterState {
  const s = read(app), e = s.eric
  return { here: possible(app), server: !!app.opt.server, on: s.on, ready: elsterReady(app), maker: s.maker ? `…${s.maker.slice(-2)}` : null, eric: e ? { version: e.version, years: e.years, signer: e.signer } : null, cert: s.cert ? { name: s.cert.name, until: s.cert.until ?? null } : null, test: !!s.test }
}
export function elsterOn(app: App, on: boolean): ElsterState {
  const s = read(app); if (s.on === on) return elsterState(app)
  if (on) host(app)
  app.db.tx(() => {
    // Ausschalten entfernt das Zertifikat. Nummer und Ordner bleiben, damit niemand sie noch einmal suchen muss.
    if (!on) app.db.run('DELETE FROM settings WHERE key = ?', CERT)
    put(app, { ...s, on, ...(on ? {} : { cert: undefined, test: false }) }, { on })
  })
  return elsterState(app)
}
export function elsterMaker(app: App, raw: string): ElsterState {
  const maker = raw.replace(/\s/g, ''); if (maker && !/^\d{5}$/.test(maker)) throw new AppError('elster_maker_no')
  // Mit dieser Nummer aus den Beispielen nimmt ELSTER nichts mehr an.
  if (maker === '74931') throw new AppError('elster_maker_test')
  write(app, { ...read(app), maker: maker || undefined }, { maker: maker ? `…${maker.slice(-2)}` : null }); return elsterState(app)
}
const major = (v: string | null): number => Number(v?.split('.')[0] ?? 0)
/** Sieht den Ordner durch, lädt ERiC einmal zur Probe und merkt sich Version und Prüfsumme. */
export async function elsterFolder(app: App, dir: string): Promise<ElsterState> {
  const h = host(app), found = await h.look(app.opt.server ? h.folder! : dir), { answer } = await h.run(found, { do: 'probe' })
  if (answer.code) throw new AppError('elster_eric', judge(answer).detail)
  if (major(answer.version) < OLDEST) throw new AppError('eric_old', answer.version ?? '?')
  // Vorabversionen (Nummer vorn mit .1) nehmen keine echten Meldungen an.
  if (answer.version!.split('.')[1] === '1') throw new AppError('elster_beta')
  const secret = await app.opt.secrets.encrypt(JSON.stringify([found.lib, found.sha]))
  app.db.tx(() => { app.setSetting(LIB, secret); put(app, { ...read(app), eric: { years: found.years, signer: found.signer, version: answer.version! } }, { eric: answer.version, years: found.years, signer: found.signer }) }); return elsterState(app)
}
/** Zertifikatsdatei aus Mein ELSTER. Sie liegt verschlüsselt im Programm, die PIN dazu nirgends. */
export async function elsterCert(app: App, name: string, bytes: Uint8Array): Promise<ElsterState> {
  const hex = Buffer.from(bytes.subarray(0, 400)).toString('hex')
  if (bytes.length < 500 || bytes.length > 200_000 || !hex.startsWith('30') || !hex.includes('06092a864886f70d0107')) throw new AppError('elster_certfile')
  const secret = await app.opt.secrets.encrypt(Buffer.from(bytes).toString('base64'))
  app.db.tx(() => { app.setSetting(CERT, secret); put(app, { ...read(app), cert: { name: basename(name).slice(0, 120) } }, { cert: basename(name).slice(0, 120) }) }); return elsterState(app)
}
export function elsterTest(app: App, test: boolean): ElsterState { write(app, { ...read(app), test }, { test }); return elsterState(app) }
/** Den Hinweis der Steuerverwaltung muss jede Person vor dem ersten Senden gelesen haben. */
export function elsterAgree(app: App): void { const s = read(app); write(app, { ...s, read: { ...s.read, [me(app)]: now() } }, { read: true }) }

// ---- Sendungen ----
const COLS = 'id, kind, period, test, state, data, created_at, sent_at, ticket, reason, detail, return_id, CASE WHEN sha256 IS NULL THEN 0 ELSE 1 END pdf'
/** Was gerade läuft. ERiC verträgt nur einen Auftrag zur selben Zeit. */
const live = new WeakMap<App, { op?: number; turn: Promise<unknown> }>()
const lane = (app: App) => { let l = live.get(app); if (!l) live.set(app, (l = { turn: Promise.resolve() })); return l }
const inLine = <T>(app: App, fn: () => Promise<T>): Promise<T> => { const l = lane(app), p = l.turn.then(fn); l.turn = p.catch(() => undefined); return p }
const row = (app: App, id: number): Row => { const r = app.db.get<Row & Record<string, never>>(`SELECT ${COLS} FROM elster_ops WHERE id = ?`, id); if (!r) throw new AppError('not_found'); return r }
/** Beim Start: Was noch offen war und nicht mehr läuft, ging entweder nie hinaus oder ist ungeklärt. */
export function elsterSettle(app: App): void {
  const l = live.get(app)
  for (const r of app.db.all<{ id: number; sent_at: string | null; test: number } & Record<string, never>>("SELECT id, sent_at, test FROM elster_ops WHERE state = 'open'")) if (r.id !== l?.op) { if (r.sent_at && !r.test) unclear(app, r.id, 'elster_unclear', null, null); else fail(app, r.id, r.sent_at ? 'elster_unclear' : 'elster_stopped', null, null) }
}
function fail(app: App, id: number, reason: string, detail: string | null, a: EricAnswer | null): void {
  app.db.tx(() => { app.db.run("UPDATE elster_ops SET state = 'failed', reason = ?, detail = ?, code = ?, answer = coalesce(?, answer), done_at = ? WHERE id = ?", reason, detail, a ? String(a.code) : null, a?.server?.raw ?? null, now(), id); app.db.audit('elster_failed', 'elster_op', id, { reason, ...(a?.code ? { code: a.code } : {}) }) })
}
function unclear(app: App, id: number, reason: string, detail: string | null, a: EricAnswer | null): void {
  app.db.tx(() => { app.db.run("UPDATE elster_ops SET state = 'unknown', reason = ?, detail = ?, code = ?, answer = ? WHERE id = ?", reason, detail, a ? String(a.code) : null, a?.server?.raw ?? null, id); app.db.audit('elster_unclear', 'elster_op', id, a?.code ? { code: a.code } : {}) })
}
/** Angekommen. Zeitraum und Sendung ändern sich in einem Zug, danach ist beides fest. */
function arrived(app: App, id: number, x: { ticket: string | null; a?: EricAnswer; pdf?: Uint8Array; manual?: boolean }): void {
  const r = row(app, id), d = JSON.parse(r.data) as Data
  app.db.tx(() => {
    const at = r.sent_at ?? now(), ret = r.kind === 'return' && !r.test ? vatRecord(app, r.period, d.snap!, d.corrected, at) : null
    if (r.kind === 'special' && !r.test) putVatSpecial(app, Number(r.period), d.amount!)
    app.db.run("UPDATE elster_ops SET state = 'sent', ticket = ?, answer = coalesce(?, answer), code = coalesce(?, code), reason = ?, detail = NULL, done_at = ?, return_id = ?, sha256 = ?, bytes = ? WHERE id = ?", x.ticket, x.a?.server?.raw ?? null, x.a ? String(x.a.code) : null, x.manual ? 'manual' : null, now(), ret, x.pdf ? sha256(x.pdf) : null, x.pdf ?? null, id)
    app.db.audit('elster_sent', 'elster_op', id, { kind: r.kind, period: r.period, ...(r.test ? { test: true } : {}), ...(x.manual ? { manual: true } : { ticket: x.ticket }), hash: app.db.elsterHash(id) })
  })
}
const shape = (app: App, r: Row): ElsterOp => { const d = JSON.parse(r.data) as Data; return { id: r.id, kind: r.kind, period: r.period, test: !!r.test, state: r.state === 'open' ? 'run' : r.state, at: r.sent_at ?? r.created_at, ticket: r.ticket, reason: r.reason, detail: r.detail, pdf: !!r.pdf, amount: d.snap?.result ?? d.amount ?? null, corrected: d.corrected, returnId: r.return_id } }

interface Plan { kind: ElsterKind; period: string; year: number; data: Data; test: boolean; xml: string; /** Ändern sich danach die Zahlen, passt das nicht mehr */ key: string }
/** Baut die Meldung aus den Zahlen von jetzt */
function plan(app: App, t: ElsterTask): Plan {
  if (!elsterReady(app)) throw new AppError('elster_off')
  const s = read(app), test = !!s.test, c = app.company(), taxNo = vatTaxNo(app), before = (kind: ElsterKind, period: string) => app.db.all<Row & Record<string, never>>(`SELECT ${COLS} FROM elster_ops WHERE kind = ? AND period = ? AND test = 0 AND state = 'sent' ORDER BY id`, kind, period).at(-1)
  let data: Data, period: string, year: number
  if (t.kind === 'return') {
    if (!isPeriod(t.period)) throw new AppError('not_found')
    const v = vatSnapshot(app, t.period); if (v.same && !test) throw new AppError('elster_same')
    period = t.period; year = Number(period.slice(0, 4)); data = { corrected: v.corrected, taxNo, snap: v.snap }
  } else {
    if (!Number.isInteger(t.year)) throw new AppError('not_found')
    year = t.year; period = String(year)
    const { rule } = vatSpecial(app, year), last = before(t.kind, period)
    if (!rule.extended || (rule.period === 'month') !== (t.kind === 'special')) throw new AppError('elster_rule')
    if (t.kind === 'special') {
      const amount = whole(dec(t.amount || 0)); if (amount.lt(0)) throw new AppError('elster_amount')
      data = { corrected: !!last, taxNo, amount: m2(amount) }; if (last && (JSON.parse(last.data) as Data).amount === data.amount && !test) throw new AppError('elster_same')
    } else { if (app.db.get("SELECT 1 FROM elster_ops WHERE kind = 'extension' AND test = 0 AND state = 'sent'") && !test) throw new AppError('elster_same'); data = { corrected: false, taxNo } }
  }
  if (!s.eric!.years.includes(year)) throw new AppError('elster_year', String(year))
  const xml = elsterXml({ kind: t.kind, year, period: t.kind === 'return' ? period : undefined, taxNo, maker: s.maker!, test, made: localToday(), version: VERSION, from: { name: c.name, street: c.street ?? '', zip: c.zip ?? '', city: c.city ?? '', phone: c.phone, email: c.email }, corrected: data.corrected, kz: data.snap?.kz, result: data.snap?.result, special: data.amount && whole(dec(data.amount)).toFixed(0) })
  return { kind: t.kind, period, year, data, test, xml, key: sha256(xml).slice(0, 32) }
}
async function eric(app: App, job: EricJob, x?: Parameters<EricHost['run']>[2]): Promise<EricDone> {
  let lib: string, sha: string; try { [lib, sha] = JSON.parse(await app.opt.secrets.decrypt(app.setting<string>(LIB)!)) as [string, string] } catch { throw new AppError('eric_none') }
  const r = await host(app).run({ lib, sha }, job, x)
  if (r.answer.at === 'start' && !r.answer.code) throw new AppError('eric_old', r.answer.version ?? '?')
  return r
}
/** Amtliche Prüfung und Vorschau. Gesendet wird dabei nichts, auch das Zertifikat ist nicht nötig. */
export function elsterCheck(app: App, t: ElsterTask): Promise<ElsterCheck> {
  return inLine(app, async () => {
    const p = plan(app, t), { answer, pdf } = await eric(app, { do: 'check', xml: p.xml, type: ustvaType(p.year) }), v = judge(answer), notes = notesOf(answer.result), s = read(app)
    if (v.is !== 'ok' && v.reason !== 'elster_rules') throw new AppError(v.reason!, v.detail)
    return { key: p.key, errors: v.is === 'ok' ? [] : notes.errors.length ? notes.errors : [{ kz: null, text: v.detail ?? '' }], hints: notes.hints, ...(pdf ? { pdf } : {}), corrected: p.data.corrected, test: p.test, amount: p.data.snap?.result ?? p.data.amount ?? null, read: !!s.read?.[me(app)], cert: { name: s.cert!.name, until: s.cert!.until ?? null } }
  })
}
/** Sendet genau das, was eben geprüft wurde. Kommt erst zurück, wenn es eine Antwort gibt oder klar ist, dass keine kommt. */
export function elsterSend(app: App, t: ElsterTask, pin: string, key: string): Promise<ElsterOp> {
  return inLine(app, async () => {
    elsterSettle(app)
    const p = plan(app, t), s = read(app); if (p.key !== key) throw new AppError('elster_changed')
    if (!s.read?.[me(app)]) throw new AppError('elster_read')
    if (!pin || pin.length > 100) throw new AppError('elster_pin')
    if (app.db.get("SELECT 1 FROM elster_ops WHERE kind = ? AND period = ? AND test = ? AND state IN ('open','unknown')", p.kind, p.period, p.test ? 1 : 0)) throw new AppError('elster_open')
    const secret = app.setting<string>(CERT); let cert: Uint8Array
    try { cert = new Uint8Array(Buffer.from(await app.opt.secrets.decrypt(secret!), 'base64')) } catch { throw new AppError('elster_cert_gone') }
    const id = app.db.tx(() => { const n = app.db.run("INSERT INTO elster_ops (kind, period, test, state, data, xml, created_at) VALUES (?,?,?,'open',?,?,?)", p.kind, p.period, p.test ? 1 : 0, JSON.stringify(p.data), p.xml, now()); app.db.audit('create', 'elster_op', n, { kind: p.kind, period: p.period, ...(p.test ? { test: true } : {}) }); return n }), l = lane(app)
    l.op = id
    try {
      const { answer, pdf } = await eric(app, { do: 'send', xml: p.xml, type: ustvaType(p.year), pin }, { cert, sending: () => { app.db.run('UPDATE elster_ops SET sent_at = ? WHERE id = ?', now(), id) } }), v = judge(answer), until = answer.cert && certUntil(answer.cert)
      if (until && until !== s.cert!.until) { const cur = read(app); if (cur.cert) app.setSetting('elster', { ...cur, cert: { ...cur.cert, until } }) }
      if (v.is === 'ok' && answer.at === 'send') arrived(app, id, { ticket: v.ticket!, a: answer, pdf })
      else if (v.is === 'unknown' && !p.test) unclear(app, id, v.reason!, v.detail ?? null, answer)
      else fail(app, id, v.reason ?? 'elster_eric', (v.reason === 'elster_rules' && notesOf(answer.result).errors.map((x) => x.text).join(' ').slice(0, 900)) || v.detail || null, answer)
    } catch (e) {
      const x = e instanceof AppError ? e : new AppError('elster_crash', (e as Error).message), detail = typeof x.detail === 'string' ? x.detail : null
      if (row(app, id).state !== 'open') throw e
      if (row(app, id).sent_at && !p.test) unclear(app, id, 'elster_unclear', detail, null); else fail(app, id, x.code === 'eric_lost' ? 'elster_unclear' : x.code, detail, null)
    } finally { l.op = undefined }
    return shape(app, row(app, id))
  })
}
/** Jemand hat beim Finanzamt nachgefragt, ob die Meldung angekommen ist. */
export function elsterAnswer(app: App, id: number, ok: boolean): ElsterOp {
  elsterSettle(app); const r = row(app, id); if (r.state !== 'unknown') return shape(app, r)
  app.db.tx(() => app.db.audit('elster_answer', 'elster_op', id, { arrived: ok }))
  if (ok) arrived(app, id, { ticket: null, manual: true }); else fail(app, id, 'elster_missing', null, null)
  return shape(app, row(app, id))
}
const TITLE: Record<ElsterKind, string> = { return: 'UStVA', special: 'Sondervorauszahlung', extension: 'Dauerfristverlaengerung' }
/** Übertragungsprotokoll von ERiC */
export function elsterPdf(app: App, id: number): { name: string; bytes: Uint8Array } {
  const r = row(app, id), b = app.db.get<{ bytes: Uint8Array | null } & Record<string, never>>('SELECT bytes FROM elster_ops WHERE id = ?', id)?.bytes; if (!b) throw new AppError('not_found')
  return { name: safeName(`ELSTER_${TITLE[r.kind]}_${r.period}${r.test ? '_Test' : ''}_${r.ticket ?? r.id}.pdf`), bytes: b }
}
/** Dateien einer Sendung für das Archiv: was hinausging, was zurückkam und das Protokoll */
export function elsterFiles(app: App, id: number): { name: string; bytes: Uint8Array }[] {
  const r = row(app, id), x = app.db.get<{ xml: string; answer: string | null } & Record<string, never>>('SELECT xml, answer FROM elster_ops WHERE id = ?', id)!, base = safeName(`${TITLE[r.kind]}_${r.period}_${r.id}`), enc = new TextEncoder()
  return [{ name: `${base}.xml`, bytes: enc.encode(x.xml) }, ...(x.answer ? [{ name: `${base}_Antwort.xml`, bytes: enc.encode(x.answer) }] : []), ...(r.pdf ? [{ name: `${base}.pdf`, bytes: elsterPdf(app, id).bytes }] : [])]
}
/** Alles, was die Umsatzsteuerseite zu einem Zeitraum wissen muss. \`null\`, solange niemand etwas damit zu tun hat. */
export function elsterView(app: App, r: VatReport | null): ElsterView | null {
  const s = read(app), ready = elsterReady(app); if (!r || (!ready && !app.db.get('SELECT 1 FROM elster_ops LIMIT 1'))) return null
  const ops = app.db.all<Row & Record<string, never>>(`SELECT ${COLS} FROM elster_ops WHERE (kind = 'return' AND period = ?) OR (kind <> 'return' AND period = ?) ORDER BY id DESC LIMIT 20`, r.period, String(r.year)).map((x) => shape(app, x))
  const today = localToday(), y = Number(today.slice(0, 4)), done = (kind: ElsterKind) => !!app.db.get("SELECT 1 FROM elster_ops WHERE kind = ? AND test = 0 AND state = 'sent' AND (kind = 'extension' OR period = ?)", kind, String(y))
  const v = ready ? vatSpecial(app, y) : null, due = dueOf(`${y}-01`, false), on = !!v?.rule.extended && !!s.eric?.years.includes(y)
  return {
    ready, year: !!s.eric?.years.includes(r.year), test: !!s.test, ops,
    // Steht der Betrag schon da oder kam das Programm erst später im Jahr dazu, ist er meist auch gemeldet. Dann erinnert es nur bis zur Frist.
    special: on && v!.rule.period === 'month' && !done('special') && ((!v!.own && v!.whole) || today <= due) ? { year: y, amount: v!.amount, due } : null,
    ask: on && v!.rule.period === 'quarter' && !done('extension') ? y : null,
  }
}
export type { ElsterReason }
