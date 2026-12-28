import { useEffect, useRef, useState, type ReactNode } from 'react'
import { BadgeEuro, Check, CircleHelp, ExternalLink, FileDown, FolderOpen, KeyRound, Send, TriangleAlert } from 'lucide-react'
import { localToday } from '../../core/calc.ts'
import type { AppState, ElsterCheck, ElsterOp, ElsterState, ElsterTask, ElsterView } from '../../service/types.ts'
import { api, CallError } from '../api.ts'
import { Button, cx, Field, fmtDate, fmtEur, Modal, Num, Switch, Text, useBusy, useLoad, useToast } from '../ui.tsx'
import { useT, type Key } from '../i18n/index.ts'
import { PdfView } from '../pdf.tsx'
import { CopyText } from './shops.tsx'

const DEVELOPER = 'https://www.elster.de/eportal/infoseite/entwickler', LETTER = 'https://www.idee.bayern.de/datenschutz/Steuer-Informationsschreiben.pdf'
/** Begründung für den Antrag. Sie geht auf Deutsch hinaus, gleich welche Sprache eingestellt ist. */
const REASON = 'Ich nutze das quelloffene Rechnungsprogramm „Neu-Rechnung“ (https://github.com/ubden/neu-rechnung) in meinem Betrieb. Damit möchte ich meine eigenen Umsatzsteuer-Voranmeldungen, Anträge auf Dauerfristverlängerung und Sondervorauszahlungen über ERiC an ELSTER übermitteln. ERiC lade ich selbst herunter, das Programm enthält es nicht.'
const useWhy = () => { const toast = useToast(); return (o: Pick<ElsterOp, 'reason' | 'detail'>) => toast.text(new CallError({ code: o.reason ?? 'elster_unclear', detail: o.detail ?? '' })) }

// ---- Einstellungen ----
/** Ein Schritt der Einrichtung. Fertig zeigt er nur noch, was hinterlegt ist. */
function Step({ title, done, children, action }: { title: string; done: ReactNode; children: ReactNode; action: ReactNode }) {
  return <li className={cx(!!done && 'done')}><b>{title}{done && <Check size={16} aria-hidden />}</b>{done ? <p className="muted">{done}</p> : children}{action}</li>
}
export function ElsterSetup() {
  const { t } = useT(), toast = useToast(), { data: s } = useLoad(() => api.elster()), { busy, run } = useBusy(), [no, setNo] = useState(''), [edit, setEdit] = useState(false), [off, setOff] = useState(false)
  if (!s?.here) return null
  const turn = (on: boolean) => void run(async () => { await api.elsterOn(on); setOff(false) }), set = (f: () => Promise<ElsterState | null>) => void run(async () => { if (await f()) toast.ok(t('saved')) }), late = s.cert?.until && s.cert.until < localToday()
  const step1 = <li><b>{t('el_1')}</b><p>{t('el_1b')}</p><CopyText prose value={REASON} /><div className="actions"><Button icon={ExternalLink} onClick={() => void run(() => api.openExternal(DEVELOPER))}>{t('el_1_do')}</Button></div></li>
  return <section className="set"><header><h2>{t('el_t')} <span className="badge">Beta</span></h2><p>{t('el_b')}</p></header><div>
    <Switch checked={s.on} onChange={(v) => (!v && s.cert ? setOff(true) : turn(v))} label={t('el_on')} hint={s.ready ? undefined : t('el_on_h')} />
    {s.on && <>
      {!s.ready && <div className="note warn"><TriangleAlert size={17} aria-hidden /><span>{t('el_warn')}</span></div>}
      {late ? <div className="note bad"><TriangleAlert size={17} aria-hidden /><span>{t('el_expired', { d: fmtDate(s.cert!.until!) })}</span></div> : null}
      <ol className="steps">
        {!s.maker && step1}
        <Step title={t('el_2')} done={!edit && s.maker} action={!edit && s.maker ? <div className="actions"><Button small onClick={() => setEdit(true)}>{t('el_change')}</Button></div> : <form className="inline" onSubmit={(e) => { e.preventDefault(); set(async () => { const x = await api.elsterMaker(no); setNo(''); setEdit(false); return x }) }}><Field label={t('el_2')} hint={edit ? t('el_2b') : undefined}>{(id) => <Text id={id} inputMode="numeric" value={no} onChange={setNo} />}</Field><Button type="submit" kind="primary" busy={busy} disabled={no.replace(/\s/g, '').length !== 5}>{t('save')}</Button></form>}><p>{t('el_2b')}</p></Step>
        <Step title={t('el_3')} done={s.eric && <>{t('el_3_ok', { v: s.eric.version, y: [...new Set([s.eric.years[0], s.eric.years.at(-1)!])].join('–') })}<br />{s.eric.signer ? t('el_signed', { n: s.eric.signer }) : t('el_unsigned')}</>} action={<div className="actions"><Button small={!!s.eric} icon={s.eric ? undefined : FolderOpen} busy={busy} onClick={() => set(() => api.elsterFolder())}>{t(s.server ? (s.eric ? 'el_3_again' : 'el_3_look') : s.eric ? 'el_change' : 'el_3_do')}</Button></div>}><p>{t(s.server ? 'el_3_srv' : 'el_3b')}</p></Step>
        <Step title={t('el_4')} done={s.cert && `${s.cert.name}${s.cert.until ? `, ${t('el_until', { d: fmtDate(s.cert.until) })}` : ''}`} action={<div className="actions"><Button small={!!s.cert} icon={s.cert ? undefined : KeyRound} busy={busy} onClick={() => set(() => api.elsterCert())}>{t(s.cert ? 'el_change' : 'el_4_do')}</Button></div>}><p>{t('el_4b')}</p></Step>
      </ol>
      {s.ready && <Switch checked={s.test} onChange={(v) => void run(() => api.elsterTest(v))} label={t('el_test')} hint={t('el_test_h')} />}
      <p className="muted">{t('el_log')}</p></>}
    {off && <Modal title={t('el_off_t')} onClose={() => setOff(false)} footer={<><Button onClick={() => setOff(false)}>{t('cancel')}</Button><Button kind="danger" busy={busy} onClick={() => turn(false)}>{t('dv_off')}</Button></>}><p>{t('el_off_b')}</p></Modal>}
  </div></section>
}
/** Nur wer mit der Umsatzsteuer arbeitet, sieht den Abschnitt. */
export const showElster = (state: AppState): boolean => state.vat.shown

// ---- Senden ----
export interface ElsterJob { task: ElsterTask; name: string }
/** Prüft mit ERiC, zeigt die amtliche Vorschau und sendet nach der PIN. Danach steht hier, was daraus wurde. */
export function ElsterDialog({ task, name, onClose }: ElsterJob & { onClose: () => void }) {
  const { t } = useT(), toast = useToast(), why = useWhy(), { run } = useBusy(), ask = task.kind === 'special', [amount, setAmount] = useState(ask ? task.amount : ''), [c, setC] = useState<ElsterCheck | null>(null), [op, setOp] = useState<ElsterOp | null>(null), [error, setError] = useState(''), [busy, setBusy] = useState<'check' | 'send' | null>(null), [pin, setPin] = useState(''), [read, setRead] = useState(false)
  const gone = useRef(false), now: ElsterTask = ask ? { ...task, amount } : task
  useEffect(() => { gone.current = false; if (!ask) void check(); return () => { gone.current = true } }, [])
  const check = async () => { setBusy('check'); setError(''); setOp(null); setC(null); setPin(''); try { setC(await api.elsterCheck(now)) } catch (e) { setError(toast.text(e)) } finally { setBusy(null) } }
  const send = async () => {
    setBusy('send'); setError('')
    try { if (!c!.read) await api.elsterAgree(); const r = await api.elsterSend(now, pin, c!.key); if (gone.current) { if (r.state === 'sent') toast.ok(t('el_done_t')); else toast.fail(why(r)); return } setPin(''); setC({ ...c!, read: true }); if (r.state === 'failed') setError(why(r)); else setOp(r) } catch (e) { setPin(''); if (gone.current) toast.fail(e); else setError(toast.text(e)) } finally { setBusy(null) }
  }
  const ok = c && !c.errors.length, until = c?.cert.until, today = localToday(), soon = until && until < new Date(Date.parse(today) + 60 * 864e5).toISOString().slice(0, 10)
  const footer = op ? <>{op.pdf && <Button icon={FileDown} onClick={() => void run(async () => { const p = await api.elsterPdf(op.id); if (p) toast.ok(t('file_saved', { p })) })}>{t('el_pdf')}</Button>}<Button kind="primary" onClick={onClose}>{t('close')}</Button></>
    : <><Button onClick={onClose}>{t('cancel')}</Button>{ok ? <Button kind="primary" icon={Send} busy={busy === 'send'} disabled={!pin || (!c.read && !read)} onClick={() => void send()}>{t(c.test ? 'el_go_test' : 'el_go')}</Button> : busy !== 'check' && <Button kind={c || error ? 'plain' : 'primary'} disabled={ask && !amount} onClick={() => void check()}>{t(c || error ? 'el_again' : 'el_check_do')}</Button>}</>
  return <Modal title={name} onClose={onClose} footer={footer}>
    {error && <div className="note bad" role="alert"><TriangleAlert size={17} aria-hidden /><span>{error}</span></div>}
    {op ? op.state === 'sent' ? <div className="note good" role="status"><Check size={17} aria-hidden /><span>{op.test ? t('el_done_test') : <><b>{t('el_done_t')}</b><br />{t('el_done_b', { n: op.ticket ?? '' })}</>}</span></div> : <Unclear op={op} onDone={onClose} /> : <>
      {ask && !ok && <Field label={t('el_special_amount')} hint={t('el_special_h')}>{(id) => <Num id={id} min={0} max={2} value={amount} onChange={(v) => { setAmount(v); setC(null) }} />}</Field>}
      {busy === 'check' && <p className="muted" role="status">{t('el_checking')}</p>}
      {c && !ok && <div className="note bad" role="alert"><TriangleAlert size={17} aria-hidden /><div>{t('el_errors')}<Notes list={c.errors} /></div></div>}
      {c && c.hints.length > 0 && <div className="note warn"><TriangleAlert size={17} aria-hidden /><div>{t('el_hints')}<Notes list={c.hints} /></div></div>}
      {ok && <>
        {c.test && <div className="note"><span>{t('el_is_test')}</span></div>}
        {c.corrected && <p>{t('el_is_corr')}</p>}
        {c.amount !== null && <p className="elster-sum">{t(c.amount.startsWith('-') ? 'vt_back' : 'vt_pay')}: <b>{fmtEur(c.amount.replace('-', ''))}</b></p>}
        {c.pdf && <div className="elster-pdf"><PdfView bytes={c.pdf} maxPages={5} /></div>}
        {!c.read && <div className="note"><CircleHelp size={17} aria-hidden /><div><b>{t('el_read_t')}</b><p>{t('el_read_b')} <button type="button" className="link" onClick={() => void run(() => api.openExternal(LETTER))}>{t('el_read_do')}</button></p><label className="check"><input type="checkbox" checked={read} onChange={(e) => setRead(e.target.checked)} /> {t('el_read_ok')}</label></div></div>}
        {soon && <p className="muted">{t(until < today ? 'el_expired' : 'el_soon', { d: fmtDate(until) })}</p>}
        <Field label={t('el_pin')} hint={t('el_pin_h', { n: c.cert.name })}>{(id) => <input id={id} className="input" type="password" autoComplete="off" autoFocus={c.read} value={pin} onChange={(e) => setPin(e.target.value)} />}</Field>
        {busy === 'send' && <p className="muted" role="status">{t('el_sending')}</p>}</>}</>}
  </Modal>
}
const Notes = ({ list }: { list: ElsterCheck['errors'] }) => <ul className="hints">{list.map((x, i) => <li key={i}>{x.kz && <b>Kz {x.kz}: </b>}{x.text}</li>)}</ul>
/** Niemand weiß, ob es ankam. Das entscheidet ein Mensch nach einem Anruf beim Finanzamt. */
function Unclear({ op, onDone }: { op: ElsterOp; onDone?: () => void }) {
  const { t, locale } = useT(), { busy, run } = useBusy(), say = (ok: boolean) => void run(async () => { await api.elsterAnswer(op.id, ok); onDone?.() })
  return <div className="note warn" role="alert"><TriangleAlert size={17} aria-hidden /><div><b>{t('el_unknown_t')}</b><p>{t('el_unknown_b', { k: t(`el_k_${op.kind}`), d: new Date(op.at).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' }) })}</p><div className="actions"><Button call="elsterAnswer" small busy={busy} onClick={() => say(true)}>{t('el_yes')}</Button><Button call="elsterAnswer" small busy={busy} onClick={() => say(false)}>{t('el_no')}</Button></div></div></div>
}

// ---- Umsatzsteuerseite ----
/** Offene Fragen und die Sondervorauszahlung. Ohne Einrichtung bleibt davon alles unsichtbar. */
export function ElsterNotes({ e, onSend }: { e: ElsterView; onSend: (x: ElsterJob) => void }) {
  const { t } = useT(), x = e.special
  return <>
    {e.ops.filter((o) => o.state === 'unknown').map((o) => <Unclear key={o.id} op={o} />)}
    {e.ops.filter((o) => o.state === 'run').map((o) => <div key={o.id} className="note" role="status"><Send size={17} aria-hidden /><span>{t('el_running', { k: t(`el_k_${o.kind}`) })}</span></div>)}
    {x && !e.ops.some((o) => o.kind === 'special' && (o.state === 'unknown' || o.state === 'run')) && <div className="note"><BadgeEuro size={17} aria-hidden /><div><p>{t('el_special_b', { y: x.year, d: fmtDate(x.due) })}</p><div className="actions"><Button call="elsterSend" small icon={Send} onClick={() => onSend({ task: { kind: 'special', year: x.year, amount: x.amount ?? '' }, name: `${t('el_k_special')} ${x.year}` })}>{t('el_special_do')}</Button></div></div></div>}
  </>
}
/** Alle Sendungen zum Zeitraum, auch die fehlgeschlagenen */
export function ElsterList({ list }: { list: ElsterOp[] }) {
  const { t, locale } = useT(), toast = useToast(), why = useWhy(), { busy, run } = useBusy()
  if (!list.length) return null
  return <details className="more"><summary>{t('el_list')} ({list.length})</summary><div className="table-wrap"><table className="table small"><tbody>{list.map((o) => <tr key={o.id}>
    <td className="tight">{new Date(o.at).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' })}</td><td>{t(`el_k_${o.kind}`)}{o.ticket ? <small className="ticket">{o.ticket}</small> : o.state === 'failed' && <small>{why(o)}</small>}</td>
    <td className="tight"><span className={cx('badge', o.state === 'sent' ? 'good' : o.state === 'failed' ? '' : 'warn')}>{t(`el_s_${o.state}` as Key)}</span>{o.test && <> <span className="badge">{t('el_s_test')}</span></>}</td><td className="num tight">{o.amount !== null && fmtEur(o.amount)}</td>
    <td className="num tight">{o.pdf && <Button small kind="ghost" icon={FileDown} busy={busy} onClick={() => void run(async () => { const p = await api.elsterPdf(o.id); if (p) toast.ok(t('file_saved', { p })) })}>{t('pf_pdf')}</Button>}</td></tr>)}</tbody></table></div></details>
}
