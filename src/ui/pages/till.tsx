import { useState } from 'react'
import { ArrowDownToLine, ArrowUpFromLine, Banknote, CircleCheck, Copy, ExternalLink, FileDown, FileOutput, Cloud, KeyRound, Landmark, PiggyBank, Printer, Receipt, RefreshCw, Search, TriangleAlert, Undo2, Usb, Wallet } from 'lucide-react'
import type { AppState, EpsonFound, TillMove, TillState } from '../../service/types.ts'
import { addDays, dec, localToday, m2 } from '../../core/calc.ts'
import { clock, type MoveKind } from '../../core/till.ts'
import { api, CallError } from '../api.ts'
import { isPhotoName, photo, type FileIn } from '../files.ts'
import { usePrint } from '../print.tsx'
import { Button, Combo, cx, DateInput, Drop, Empty, Field, fmtDate, fmtEur, IconButton, Menu, Modal, Num, Page, Segmented, Switch, Text, useBusy, useLoad, useToast } from '../ui.tsx'
import { copyText } from '../clip.ts'
import { isKey, useT, type Key } from '../i18n/index.ts'
import type { Go } from '../app.tsx'

const HUB = 'https://hub.fiskaly.com/', EPSON = 'https://www.epson.de/support/sc/fiscal-tse-for-germany/s/s3557', ELSTER = 'https://www.elster.de/'
type Tab = 'heute' | 'abschluesse' | 'finanzamt'
export function TillPage({ state, go, tab }: { state: AppState; go: Go; tab?: string }) {
  const { t } = useT(), { data: s, reload } = useLoad(() => api.tillState()), at = (['abschluesse', 'finanzamt'].includes(tab ?? '') ? tab : 'heute') as Tab
  if (!s) return null
  const tabs = <Segmented<Tab> label={t('nav_till')} value={at} onChange={(v) => go({ page: 'till', ...(v === 'heute' ? {} : { tab: v }) })} options={[{ value: 'heute', label: t('ti_now') }, { value: 'abschluesse', label: t('ti_closings') }, { value: 'finanzamt', label: t('ti_office') }]} />
  if (!s.ready) return <Page title={t('nav_till')} actions={s.hasData && tabs}>{at === 'heute' || !s.hasData ? <Connect s={s} onDone={() => { reload(); go({ page: 'till', tab: 'finanzamt' }) }} /> : at === 'abschluesse' ? <Closings state={state} /> : <Office s={s} onChange={reload} />}</Page>
  return <Page title={t('nav_till')} actions={tabs}>
    {s.tse?.test && <div className="note warn"><TriangleAlert size={17} aria-hidden /><span>{t('ti_test')}</span></div>}
    {s.outage && <Outage s={s} onDone={reload} />}
    {s.tse?.expires && <div className="note warn"><TriangleAlert size={17} aria-hidden /><span>{t('ti_expires', { d: fmtDate(s.tse.until!) })}</span></div>}
    {s.pins && <PinSheet state={state} />}
    {at === 'heute' ? <Today s={s} state={state} go={go} /> : at === 'abschluesse' ? <Closings state={state} /> : <Office s={s} onChange={reload} />}
  </Page>
}
function Outage({ s, onDone }: { s: TillState; onDone: () => void }) {
  const { t } = useT(), toast = useToast(), { busy, run } = useBusy(), k = s.outage!.reason === 'tse_pin_left' ? 'e_tse_pin' : `e_${s.outage!.reason}`
  return <div className="note bad"><TriangleAlert size={17} aria-hidden /><span>{t('ti_down', { d: clock(s.outage!.since, false) })} {isKey(k) ? t(k) : ''} {t('ti_down_b')}</span><Button small icon={RefreshCw} busy={busy} onClick={() => void run(async () => { await api.tillRetry(); toast.ok(t('ti_up')); onDone() })}>{t('ti_retry')}</Button></div>
}
/** Cloud oder Gerät. Beide Wege enden an derselben Kasse. */
function Connect({ s, again, onDone }: { s: TillState; again?: boolean; onDone: () => void }) {
  const { t } = useT(), [way, setWay] = useState<'cloud' | 'epson' | null>(again ? (s.tse?.device ? 'epson' : 'cloud') : s.started ? 'cloud' : null)
  if (way === 'cloud') return <CloudTse s={s} again={again} onDone={onDone} onBack={again ? undefined : () => setWay(null)} />
  if (way === 'epson') return <EpsonTse again={again} onDone={onDone} onBack={again ? undefined : () => setWay(null)} />
  return <div className="connect"><p>{t('ti_why')}</p>
    <div className="formats"><button type="button" className="choice" onClick={() => setWay('epson')}><b><Usb size={17} aria-hidden /> {t('ti_w_epson')}</b><span className="muted">{t('ti_w_epson_b')}</span></button><button type="button" className="choice" onClick={() => setWay('cloud')}><b><Cloud size={17} aria-hidden /> {t('ti_w_cloud')}</b><span className="muted">{t('ti_w_cloud_b')}</span></button></div>
    <p className="muted">{t('ti_nocash')}</p></div>
}
/** Einstecken, ein Klick, fertig. PINs braucht nur, wer die TSE schon einmal eingerichtet hat. */
function EpsonTse({ again, onDone, onBack }: { again?: boolean; onDone: () => void; onBack?: () => void }) {
  const { t } = useT(), toast = useToast(), { busy, run } = useBusy(), [found, setFound] = useState<EpsonFound[] | null>(null), [pins, setPins] = useState<{ host: string; port: number; admin: string; pin: string } | null>(null), [own, setOwn] = useState<string | null>(null)
  const join = async (x: { host: string; port?: number; admin?: string; pin?: string }) => {
    try { await api.tillEpson(x); toast.ok(t('ti_ready')); onDone() }
    catch (e) { if (e instanceof CallError && ['tse_used', 'tse_need_pins'].includes(e.code)) { setPins({ host: x.host, port: x.port ?? 0, admin: '', pin: '' }); setFound(null) } else throw e }
  }
  const find = () => run(async () => { setFound(null); setPins(null); const l = await api.tillFind(), use = l.filter((x) => x.state === 'new' || x.state === 'ready'); if (use.length === 1) await join(use[0]); else setFound(l) })
  if (pins) return <div className="connect"><p>{t('ti_pins_need')}</p><form className="grid" onSubmit={(e) => { e.preventDefault(); void run(() => join({ ...pins, port: pins.port || undefined })) }}>
    <Field label={t('ti_pin_admin')}>{(id) => <Text id={id} inputMode="numeric" value={pins.admin} onChange={(admin) => setPins({ ...pins, admin })} />}</Field><Field label={t('ti_pin_time')}>{(id) => <Text id={id} inputMode="numeric" value={pins.pin} onChange={(pin) => setPins({ ...pins, pin })} />}</Field>
    <p className="msg warn">{t('ti_pins_three')}</p><div className="actions"><Button kind="primary" type="submit" icon={KeyRound} busy={busy} disabled={!pins.admin.trim() || !pins.pin.trim()}>{t('ti_connect')}</Button><Button disabled={busy} onClick={() => setPins(null)}>{t('cancel')}</Button></div></form></div>
  const sick = found?.find((x) => x.state === 'dead' || x.state === 'missing'), many = (found ?? []).filter((x) => x.state === 'new' || x.state === 'ready')
  return <div className="connect"><ol className="steps">
    <li><b>{t('ti_e1')}</b><p>{t('ti_e1_b')}</p><div><Button icon={ExternalLink} onClick={() => void run(() => api.openExternal(EPSON))}>{t('ti_e_driver')}</Button></div></li>
    <li><b>{t('ti_e2')}</b><p>{t(again ? 'ti_e2_again' : 'ti_e2_b')}</p>
      <div className="actions"><Button kind="primary" icon={Search} busy={busy} onClick={() => void find()}>{t(again ? 'ti_e_find' : 'ti_e_go')}</Button>{busy && <span className="muted" role="status">{t('ti_wait')}</span>}</div>
      {many.length > 1 && <div className="picks">{many.map((f) => <button key={`${f.host}:${f.port}`} type="button" disabled={busy} onClick={() => void run(() => join(f))}><span className="marks"><Usb size={16} aria-hidden /><b>{f.host === '127.0.0.1' ? t('ti_e_here') : f.host}</b></span><span className="muted">{t(f.state === 'new' ? 'ti_e_new' : 'ti_e_used')}</span></button>)}</div>}
      {found && !many.length && <div className="note warn"><TriangleAlert size={17} aria-hidden /><span>{t(sick?.state === 'missing' ? 'e_tse_missing' : sick ? 'e_tse_dead' : 'ti_e_none')}</span></div>}
      {own === null ? <div><button type="button" className="link" onClick={() => setOwn('')}>{t('ti_e_own')}</button></div> : <form className="grid" style={{ gridTemplateColumns: 'minmax(0,1fr) auto', alignItems: 'end' }} onSubmit={(e) => { e.preventDefault(); void run(() => join({ host: own })) }}><Field label={t('dv_host')}>{(id) => <Text id={id} placeholder="192.168.178.50" value={own} onChange={setOwn} />}</Field><Button type="submit" busy={busy} disabled={!own.trim()}>{t('ti_connect')}</Button></form>}
    </li></ol>
    {onBack && <div><button type="button" className="link" onClick={onBack}>{t('ti_other')}</button></div>}</div>
}
/** PUK und PINs gehören dem Betrieb, nicht dem Programm. Sie stehen hier, bis er sie aufbewahrt hat. */
function PinSheet({ state }: { state: AppState }) {
  const { t } = useT(), toast = useToast(), { busy, run } = useBusy(), { data: p } = useLoad(() => api.tillPins()), printer = usePrint(state.prefs.printers.documents), [kept, setKept] = useState(false)
  if (!p) return null
  return <section className="card pins"><h2>{t('ti_sheet_t')}</h2><p>{t('ti_sheet_b')}</p>
    <dl className="dl"><dt>{t('ti_pin_admin')}</dt><dd><b className="num">{p.admin}</b></dd>{p.puk && <><dt>PUK</dt><dd><b className="num">{p.puk}</b></dd></>}<dt>{t('ti_pin_time')}</dt><dd><b className="num">{p.pin}</b></dd></dl>
    <div className="actions"><Button icon={Printer} busy={printer.busy} onClick={() => void printer.print(async (name) => { const ok = await api.tillPinsPrint(name); setKept(true); return ok })}>{t('act_print')}</Button><Button icon={FileDown} onClick={() => void run(async () => { const f = await api.tillPinsSave(); if (f) { setKept(true); toast.ok(t('file_saved', { p: f })) } })}>{t('act_pdf')}</Button><Button kind={kept ? 'primary' : 'plain'} icon={CircleCheck} busy={busy} onClick={() => void run(async () => { await api.tillPinsDone(); toast.ok(t('ti_sheet_ok')) })}>{t('ti_sheet_done')}</Button></div>{printer.dialog}</section>
}
/** Schlüssel holen, zwei Felder einfügen, fertig. Alles andere legt das Programm an. */
function CloudTse({ s, again, onDone, onBack }: { s: TillState; again?: boolean; onDone: () => void; onBack?: () => void }) {
  const { t } = useT(), toast = useToast(), { busy, run } = useBusy(), [key, setKey] = useState(''), [secret, setSecret] = useState('')
  return <div className="connect">
    {!again && <p className="muted">{t('ti_cost')}</p>}
    <ol className="steps">
      <li><b>{t('ti_s1')}</b><p>{t('ti_s1_b')}</p><div><Button icon={ExternalLink} onClick={() => void run(() => api.openExternal(HUB))}>{t('ti_hub')}</Button></div></li>
      <li><b>{t('ti_s2')}</b><p>{t('ti_s2_b')}</p>
        <form className="grid" onSubmit={(e) => { e.preventDefault(); void run(async () => { await api.tillSetup(key, secret); toast.ok(t('ti_ready')); onDone() }) }}>
          <Field label={t('ti_key')}>{(id) => <Text id={id} value={key} onChange={setKey} />}</Field><Field label={t('ti_secret')}>{(id) => <input id={id} className="input" type="password" autoComplete="off" value={secret} onChange={(e) => setSecret(e.target.value)} />}</Field>
          <div className="actions"><Button kind="primary" type="submit" icon={KeyRound} busy={busy} disabled={!key.trim() || !secret.trim()}>{t(s.started && !again ? 'ti_go_on' : 'ti_connect')}</Button>{busy && <span className="muted" role="status">{t('ti_wait')}</span>}</div>
        </form></li>
    </ol>
    {onBack && <div><button type="button" className="link" onClick={onBack}>{t('ti_other')}</button></div>}
  </div>
}
const ICONS = { bank_out: Landmark, bank_in: PiggyBank, expense: Receipt, income: ArrowDownToLine, private_out: ArrowUpFromLine, private_in: ArrowDownToLine } as const
function Today({ s, state, go }: { s: TillState; state: AppState; go: Go }) {
  const { t } = useT(), toast = useToast(), { busy, run } = useBusy(), { data: rows } = useLoad(() => api.tillRows()), [move, setMove] = useState<MoveKind | null>(null), [close, setClose] = useState(false), [undo, setUndo] = useState<number | null>(null), printer = usePrint(state.prefs.printers.receipts)
  const kinds: MoveKind[] = ['bank_out', 'bank_in', ...(s.expenses ? ['expense' as const, 'income' as const] : []), ...(s.personal ? ['private_out' as const, 'private_in' as const] : [])]
  return <>
    <div className="stats three"><div className="stat"><span>{t('ti_cash')}</span><b>{fmtEur(s.cash)}</b><span>{t('ti_cash_h')}</span></div><div className="stat"><span>{t('ti_count')}</span><b>{s.count}</b><span>{s.stale ? t('ti_stale') : !!s.count && t('ti_count_h')}</span></div><div className="stat"><span>{t('ti_tse')}</span><b className={cx(!s.outage && 'plus')}>{t(s.outage ? 'ti_tse_down' : 'ti_tse_ok')}</b><span>{t('ti_register')} {s.register}</span></div></div>
    <div className="toolbar"><Button kind="primary" icon={CircleCheck} disabled={!s.count} onClick={() => setClose(true)}>{t('ti_close')}</Button><Menu icon={Wallet} label={t('ti_move')} items={kinds.map((k) => ({ label: t(`tm_${k}`), icon: ICONS[k], onClick: () => setMove(k) }))} />{state.prefs.drawer.on && <Button icon={Banknote} onClick={() => void run(() => api.drawerOpen())}>{t('dv_open')}</Button>}<Button kind="ghost" onClick={() => go({ page: 'sale' })}>{t('nav_sale')}</Button></div>
    {rows && !rows.length ? <Empty icon={Banknote} title={t('ti_none_t')} body={t('ti_none_b')} /> : <div className="table-wrap"><table className="table"><thead><tr><th>{t('ti_nr')}</th><th>{t('ti_time')}</th><th>{t('ti_what')}</th><th>{t('ti_doc')}</th><th className="num">{t('total')}</th><th className="num">{t('ti_ofcash')}</th><th /></tr></thead><tbody>{(rows ?? []).map((r) => <tr key={r.nr} className={cx(r.undone && 'void')}>
      <td className="tight">{r.nr}</td><td className="tight">{clock(r.at, false).slice(11)}</td><td>{t(`tk_${r.kind}`)}{!r.signed && <small className="warn">{t('ti_unsigned')}</small>}</td><td>{r.docId !== null && r.number ? <button type="button" className="link" onClick={() => go({ page: 'doc', id: r.docId! })}>{r.number}</button> : r.text}</td><td className="num tight">{r.kind === 'abort' ? '' : fmtEur(r.gross)}</td><td className="num tight">{dec(r.cash).eq(0) ? '' : fmtEur(r.cash)}</td>
      <td className="tight">{r.docId === null && r.kind !== 'abort' && <IconButton icon={Printer} label={t('act_print')} onClick={() => void printer.print((name) => api.tillSlipPrint(r.nr, name))} />}{r.undo && <IconButton icon={Undo2} label={t('ti_undo')} onClick={() => setUndo(r.nr)} />}</td></tr>)}</tbody></table></div>}
    {printer.dialog}
    {undo !== null && <Modal title={t('ti_undo')} onClose={() => setUndo(null)} footer={<><Button onClick={() => setUndo(null)}>{t('cancel')}</Button><Button kind="primary" busy={busy} onClick={() => void run(async () => { await api.tillUndo(undo); setUndo(null); toast.ok(t('ti_undone')) })}>{t('ti_undo')}</Button></>}><p>{t('ti_undo_b', { n: undo })}</p></Modal>}
    {move && <MoveDialog kind={move} s={s} onClose={() => setMove(null)} />}
    {close && <CloseDialog s={s} state={state} onClose={() => setClose(false)} />}
  </>
}
function MoveDialog({ kind, s, onClose }: { kind: MoveKind; s: TillState; onClose: () => void }) {
  const { t } = useT(), toast = useToast(), { busy, run } = useBusy(), entry = kind === 'expense' || kind === 'income', [x, set] = useState<TillMove>({ kind, amount: kind === 'bank_out' ? s.cash : '', text: '', rate: '19' }), [file, setFile] = useState<FileIn | null>(null), { data: known } = useLoad(() => (kind === 'expense' ? api.suppliers() : Promise.resolve([])))
  const pick = (files: FileIn[]) => void run(async () => { const f = files[0]; if (f) setFile(isPhotoName(f.name) ? await photo(f) : f) })
  return <Modal title={t(`tm_${kind}`)} onClose={onClose} footer={<><Button onClick={onClose}>{t('cancel')}</Button><Button kind="primary" busy={busy} disabled={!dec(x.amount).gt(0) || (entry && !x.text?.trim())} onClick={() => void run(async () => { await api.tillMove({ ...x, files: file ? [file] : undefined }); toast.ok(t('ti_booked')); onClose() })}>{t('ti_book')}</Button></>}>
    <div className="grid g2"><Field label={t('amount')} hint={kind === 'bank_out' || kind === 'private_out' ? <>{t('ti_cash')}: {fmtEur(s.cash)}</> : undefined}>{(id) => <Num id={id} autoFocus min={2} max={2} value={x.amount} onChange={(amount) => set({ ...x, amount })} />}</Field>
      {entry && !s.vatFree && <Field label={t('ti_rate')}>{() => <Segmented label={t('ti_rate')} value={x.rate ?? '19'} onChange={(rate) => set({ ...x, rate })} options={(['19', '7', '0'] as const).map((v) => ({ value: v, label: `${v} %` }))} />}</Field>}
      {entry && <Field label={t(kind === 'expense' ? 'ti_who' : 'ti_from')} className="span2">{(id) => <Combo id={id} value={x.text ?? ''} onText={(text) => set({ ...x, text })} options={(known ?? []).map((k) => ({ key: k.name, label: k.name, item: k }))} onPick={(k) => set({ ...x, text: k.name, category: k.category, rate: k.taxRate === 'mix' ? x.rate : k.taxRate })} />}</Field>}</div>
    {kind === 'expense' && (file ? <div className="till-who"><span>{file.name}</span><IconButton icon={Undo2} label={t('remove')} onClick={() => setFile(null)} /></div> : <Drop compact title={t('ti_file')} body="" accept=".pdf,image/*" onFiles={pick} />)}
  </Modal>
}
/** Abschließen geht mit einem Klick. Zählen und Geld entnehmen sind freiwillig. */
function CloseDialog({ s, state, onClose }: { s: TillState; state: AppState; onClose: () => void }) {
  const { t } = useT(), toast = useToast(), { busy, run } = useBusy(), [counted, setCounted] = useState(''), [out, setOut] = useState(''), [to, setTo] = useState<'bank_out' | 'private_out'>('bank_out'), [nr, setNr] = useState<number | null>(null), printer = usePrint(state.prefs.printers.documents), diff = counted ? dec(counted).minus(s.cash) : dec(0)
  if (nr !== null) return <Modal title={t('ti_closed', { n: nr })} onClose={onClose} footer={<Button kind="primary" onClick={onClose}>{t('close')}</Button>}><p>{t('ti_closed_b')}</p><div className="actions"><Button icon={Printer} busy={printer.busy} onClick={() => void printer.print((name) => api.tillClosingPrint(nr, name))}>{t('act_print')}</Button><Button icon={FileDown} onClick={() => void run(async () => { const p = await api.tillClosingSave(nr); if (p) toast.ok(t('file_saved', { p })) })}>{t('act_pdf')}</Button></div>{printer.dialog}</Modal>
  return <Modal title={t('ti_close')} onClose={onClose} footer={<><Button onClick={onClose}>{t('cancel')}</Button><Button kind="primary" icon={CircleCheck} busy={busy} onClick={() => void run(async () => { setNr(await api.tillClose({ counted: counted || null, withdraw: out || null, to })); if (state.card) void api.cardClose(true).then((ok) => { if (ok) toast.ok(t('cd_closed')) }, () => toast.fail(t('cd_close_fail'))) })}>{t('ti_close')}</Button></>}>
    <p>{t('ti_should')}</p><p className="huge num">{fmtEur(s.cash)}</p>
    <div className="grid g2"><Field label={t('ti_counted')} optional hint={counted ? (diff.eq(0) ? t('ti_match') : `${t('ti_diff')}: ${fmtEur(m2(diff))}`) : t('ti_counted_h')}>{(id) => <Num id={id} min={2} max={2} value={counted} onChange={setCounted} />}</Field><Field label={t('ti_take')} optional hint={out && dec(out).gt(0) ? `${t('ti_stays')}: ${fmtEur(m2(dec(counted || s.cash).minus(out)))}` : t('ti_take_h')}>{(id) => <Num id={id} min={2} max={2} value={out} onChange={setOut} />}</Field></div>
    {s.personal && dec(out).gt(0) && <Segmented label={t('ti_take')} value={to} onChange={setTo} options={[{ value: 'bank_out', label: t('tm_bank_out') }, { value: 'private_out', label: t('tm_private_out') }]} />}
  </Modal>
}
function Closings({ state }: { state: AppState }) {
  const { t } = useT(), toast = useToast(), { run } = useBusy(), { data } = useLoad(() => api.tillClosings()), printer = usePrint(state.prefs.printers.documents)
  if (!data) return null
  return data.length ? <><div className="table-wrap"><table className="table"><thead><tr><th>{t('ti_nr')}</th><th>{t('ti_day')}</th><th>{t('ti_receipts')}</th><th className="num">{t('ti_turnover')}</th><th className="num">{t('ti_diff')}</th><th className="num">{t('ti_cash')}</th><th /></tr></thead><tbody>{data.map((z) => <tr key={z.nr}><td className="tight"><b>{z.nr}</b></td><td>{fmtDate(z.day)}{z.auto && <small>{t('ti_auto')}</small>}</td><td>{z.first}–{z.last}</td><td className="num">{fmtEur(z.turnover)}</td><td className="num">{dec(z.difference).eq(0) ? '' : fmtEur(z.difference)}</td><td className="num">{fmtEur(z.cash)}</td><td className="tight"><IconButton icon={Printer} label={t('act_print')} onClick={() => void printer.print((name) => api.tillClosingPrint(z.nr, name))} /><IconButton icon={FileDown} label={t('act_pdf')} onClick={() => void run(async () => { const p = await api.tillClosingSave(z.nr); if (p) toast.ok(t('file_saved', { p })) })} /></td></tr>)}</tbody></table></div>{printer.dialog}</> : <Empty icon={CircleCheck} title={t('ti_noclose_t')} body={t('ti_noclose_b')} />
}
function Office({ s, onChange }: { s: TillState; onChange: () => void }) {
  const { t } = useT(), toast = useToast(), { busy, run } = useBusy(), { data: notice } = useLoad(() => api.tillNotice()), today = localToday(), [r, setR] = useState({ from: `${today.slice(0, 7)}-01`, to: today }), [tse, setTse] = useState(true), [again, setAgain] = useState(false), [stop, setStop] = useState(false), [pin, setPin] = useState(''), [puk, setPuk] = useState<string | null>(null), ask = !!s.tse?.device && s.ready && tse && !s.pins
  const send = async () => {
    try { const x = await api.tillExport(r.from, r.to, s.ready && tse, pin || undefined); setPin(''); if (x.path) toast.ok(t('file_saved', { p: x.path })); if (s.ready && tse && !x.tse) toast.fail(t('tx_notse')) }
    catch (e) { if (e instanceof CallError && /^tse_(pin|blocked)/.test(e.code)) { setPin(''); if (e.code === 'tse_blocked') setPuk('') } throw e }
  }
  const y = Number(today.slice(0, 4)), quick: { k: Key; from: string; to: string }[] = [{ k: 'ti_now', from: today, to: today }, { k: 'pr_month', from: `${addDays(`${today.slice(0, 7)}-01`, -1).slice(0, 7)}-01`, to: addDays(`${today.slice(0, 7)}-01`, -1) }, { k: 'pr_year', from: `${y}-01-01`, to: `${y}-12-31` }, { k: 'pr_lastyear', from: `${y - 1}-01-01`, to: `${y - 1}-12-31` }]
  const copy = (v: string) => void run(async () => { await copyText(v); toast.ok(t('ti_copied')) })
  return <div>
    {(notice ?? []).map((n) => <section key={n.register} className="set"><header><h2>{t(n.until ? 'tn_off_t' : 'tn_t')}</h2><p>{t(n.until ? 'tn_off_b' : 'tn_b')}</p></header><div>
      {n.test ? <p className="muted">{t('tn_test')}</p> : <><div className="rows">{n.rows.map(([k, v]) => <div key={k}><span className="muted">{t(k)}</span><span className="copy">{v}</span><IconButton icon={Copy} label={`${t('ti_copy')}: ${t(k)}`} onClick={() => copy(v)} /></div>)}</div><div><Button icon={ExternalLink} onClick={() => void run(() => api.openExternal(ELSTER))}>{t('tn_open')}</Button></div></>}
    </div></section>)}
    <section className="set"><header><h2>{t('tx_t')}</h2><p>{t('tx_b')}</p></header><div>
      <div className="checks">{quick.map((x) => <button key={x.k} type="button" className={cx('chip', r.from === x.from && r.to === x.to && 'on')} onClick={() => setR({ from: x.from, to: x.to })}>{t(x.k)}</button>)}</div>
      <div className="grid g2"><Field label={t('from')}>{(id) => <DateInput id={id} value={r.from} onChange={(from) => setR({ ...r, from })} />}</Field><Field label={t('to')}>{(id) => <DateInput id={id} value={r.to} onChange={(to) => setR({ ...r, to })} />}</Field></div>
      {s.ready && <Switch checked={tse} onChange={setTse} label={t('tx_tse')} hint={s.tse?.device ? (s.pins ? undefined : t('tx_tse_dev')) : t('tx_tse_h')} />}
      {ask && puk === null && <Field label={t('ti_pin_admin')} hint={t('ti_pins_three')} className="short">{(id) => <Text id={id} inputMode="numeric" value={pin} onChange={setPin} />}</Field>}
      {ask && puk !== null && <form className="grid" onSubmit={(e) => { e.preventDefault(); void run(async () => { await api.tillUnblock(puk); setPuk(null); onChange() }) }}><Field label="PUK" hint={t('ti_puk_h')}>{(id) => <Text id={id} inputMode="numeric" value={puk} onChange={setPuk} />}</Field><div><Button kind="primary" type="submit" icon={KeyRound} busy={busy} disabled={!puk.trim()}>{t('ti_unblock')}</Button></div></form>}
      {!(ask && puk !== null) && <div className="actions"><Button kind="primary" icon={FileOutput} busy={busy} disabled={ask && !pin.trim()} onClick={() => void run(send)}>{t('ex_go')}</Button>{busy && tse && <span className="muted" role="status">{t('tx_wait')}</span>}</div>}
      {!!s.count && <p className="muted">{t('tx_open')}</p>}
    </div></section>
    {s.ready && <section className="set"><header><h2>{t('ti_tse')}</h2><p>{t(s.tse?.device ? 'ti_tse_dev' : 'ti_tse_b')}{s.tse?.until && `. ${t('ti_until', { d: fmtDate(s.tse.until) })}`}</p></header><div>{again ? <Connect s={s} again onDone={() => { setAgain(false); onChange() }} /> : <div className="actions"><Button icon={KeyRound} onClick={() => setAgain(true)}>{t(s.tse?.device ? 'ti_rejoin' : 'ti_rekey')}</Button><Button kind="ghost" onClick={() => setStop(true)}>{t('ti_stop')}</Button></div>}</div></section>}
    {stop && <Modal title={t('ti_stop')} onClose={() => setStop(false)} footer={<><Button onClick={() => setStop(false)}>{t('cancel')}</Button><Button kind="danger" busy={busy} onClick={() => void run(async () => { await api.tillRetire(); setStop(false); onChange() })}>{t('ti_stop')}</Button></>}><p>{t('ti_stop_b')}</p></Modal>}
  </div>
}

/** Bar kassieren: ein Tipp auf den Schein genügt, das Rückgeld rechnet das Programm. Enter ohne Betrag heißt passend. */
export function CashDialog({ total, notes, busy, onClose, onPay }: { total: string; notes: string[]; busy: boolean; onClose: () => void; onPay: (given?: string) => void }) {
  const { t } = useT(), [own, setOwn] = useState(''), back = dec(own || total).minus(total)
  return <Modal title={t('sa_cash')} onClose={onClose}>
    <p className="huge num">{fmtEur(total)}</p><p>{t('sa_cash_b')}</p>
    <div className="cash"><Button kind="primary" className="big" busy={busy} onClick={() => onPay()}>{t('sa_exact')}</Button>{notes.map((n) => <Button key={n} className="big" disabled={busy} onClick={() => onPay(n)}><span className="num">{fmtEur(n)}</span></Button>)}</div>
    <form className="cash-own" onSubmit={(e) => { e.preventDefault(); if (busy) return; if (!own) onPay(); else if (back.gte(0)) onPay(m2(dec(own))) }}><Field label={t('sa_given')} hint={own ? (back.gte(0) ? `${t('sa_change')}: ${fmtEur(m2(back))}` : t('sa_less_than')) : undefined}>{(id) => <Num id={id} min={2} max={2} value={own} onChange={setOwn} />}</Field><Button type="submit" disabled={busy || back.lt(0)}>{t('sa_cash_ok')}</Button></form>
  </Modal>
}
/** Nach einer Barzahlung zu einer Rechnung bekommt der Kunde einen Beleg. */
export function SlipDialog({ nr, state, onClose }: { nr: number; state: AppState; onClose: () => void }) {
  const { t } = useT(), toast = useToast(), { run } = useBusy(), printer = usePrint(state.prefs.printers.receipts)
  return <Modal title={t('ti_slip', { n: nr })} onClose={onClose} footer={<Button kind="primary" onClick={onClose}>{t('close')}</Button>}><p>{t('ti_slip_b')}</p><div className="actions"><Button icon={Printer} busy={printer.busy} onClick={() => void printer.print((name) => api.tillSlipPrint(nr, name))}>{t('act_print')}</Button><Button icon={FileDown} onClick={() => void run(async () => { const p = await api.tillSlipSave(nr); if (p) toast.ok(t('file_saved', { p })) })}>{t('act_pdf')}</Button></div>{printer.dialog}</Modal>
}
