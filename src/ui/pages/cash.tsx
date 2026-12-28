import { useState } from 'react'
import { ArrowDownToLine, ArrowUpFromLine, BookOpen, Calculator, FileDown, Landmark, PiggyBank, Receipt, Undo2, Wallet } from 'lucide-react'
import type { AppState, CashInput, CashRow, CashState } from '../../service/types.ts'
import { dec, localToday, m2 } from '../../core/calc.ts'
import { toggled } from '../../core/modules.ts'
import type { MoveKind } from '../../core/till.ts'
import { api } from '../api.ts'
import { Button, Combo, cx, DateInput, Drop, Empty, Field, fmtDate, fmtEur, IconButton, Menu, Modal, Num, Segmented, Select, Text, useBusy, useLoad, useToast } from '../ui.tsx'
import { useMay } from '../may.ts'
import { isPhotoName, photo, type FileIn } from '../files.ts'
import { useT, type Key } from '../i18n/index.ts'
import type { Go } from '../app.tsx'
import { ONLINE } from '../net.ts'

const ICONS = { bank_out: Landmark, bank_in: PiggyBank, expense: Receipt, income: ArrowDownToLine, private_out: ArrowUpFromLine, private_in: ArrowDownToLine } as const
/** Warum Bargeld einen eigenen Platz braucht, und die zwei Wege dorthin */
export function CashChoice({ state, onBook, onTill }: { state: AppState; onBook?: () => void; onTill: () => void }) {
  const { t } = useT(), may = useMay(), { busy, run } = useBusy(), on = state.prefs.modules
  if (!may('prefsSave')) return <p>{t('cb_ask_owner')}</p>
  return <div className="cash-choice"><p>{t('cb_rule')}</p>
    <button type="button" className="choice" disabled={busy} onClick={() => void run(async () => { await api.prefsSave({ modules: toggled(on, 'cashbook', true) }); onBook?.() })}><b>{t('cb_way_book')}</b><small>{t('cb_way_book_h')}</small></button>
    {!ONLINE && <button type="button" className="choice" disabled={busy} onClick={() => void run(async () => { await api.prefsSave({ modules: toggled(on, 'till', true) }); onTill() })}><b>{t('cb_way_till')}</b><small>{t('cb_way_till_h')}</small></button>}
  </div>
}
/** Kassenbuch zu einer offenen Kasse */
export function CashView({ state, go }: { state: AppState; go: Go }) {
  const { t } = useT(), may = useMay(), toast = useToast(), { run } = useBusy(), [month, setMonth] = useState<string | null>(null), { data: s } = useLoad(() => api.cash(month), [month]), [move, setMove] = useState<MoveKind | null>(null), [count, setCount] = useState(false), [undo, setUndo] = useState<CashRow | null>(null)
  if (!s) return null
  if (!s.started) return s.on && may('cashStart') ? <CashStart /> : <Empty icon={Wallet} title={t('cb_none_t')} body={t('cb_none_b')} />
  const kinds: MoveKind[] = ['expense', 'income', 'bank_out', 'bank_in', ...(s.personal ? ['private_out' as const, 'private_in' as const] : [])], sum = (up: boolean) => m2(s.rows.filter((r) => r.kind !== 'opening' && dec(r.amount).gt(0) === up).reduce((a, r) => a.plus(r.amount), dec(0)).abs())
  const label = (m: string) => new Intl.DateTimeFormat(state.prefs.uiLanguage, { month: 'long', year: 'numeric' }).format(new Date(`${m}-15T12:00:00`))
  return <>
    {!s.on && <div className="note"><span>{t(state.till === 'ready' ? 'cb_closed_till' : 'cb_closed')}</span></div>}
    <div className="toolbar">{s.on && <><Menu kind="primary" icon={Wallet} label={t('cb_book')} items={kinds.map((k) => ({ label: t(`tm_${k}`), icon: ICONS[k], call: 'cashMove' as const, onClick: () => setMove(k) }))} /><Button call="cashCount" icon={Calculator} onClick={() => setCount(true)}>{t('cb_count')}</Button></>}
      <Select className="auto" aria-label={t('cb_month')} value={s.month} onChange={setMonth} options={[...new Set([s.month, ...s.months])].map((m) => ({ value: m, label: label(m) }))} /><Button kind="ghost" icon={FileDown} onClick={() => void run(async () => { const p = await api.cashSave(s.month); if (p) toast.ok(t('file_saved', { p })) })}>{t('act_pdf')}</Button><span className="muted cash-sum">{t('cb_sums', { i: fmtEur(sum(true)), o: fmtEur(sum(false)) })}</span></div>
    <div className="table-wrap"><table className="table"><thead><tr><th>{t('ti_nr')}</th><th>{t('date')}</th><th>{t('ti_doc')}</th><th>{t('ti_what')}</th><th className="num">{t('amount')}</th><th className="num">{t('cb_balance')}</th><th /></tr></thead><tbody>
      {[...s.rows].reverse().map((r) => <tr key={r.id} className={cx(r.undone && 'void')}><td className="tight">{r.id}</td><td className="tight">{fmtDate(r.date)}{r.late && <small>{t('cb_late', { d: fmtDate(r.late) })}</small>}</td><td>{r.receipt}</td>
        <td>{r.docId !== null && r.number ? <button type="button" className="link" onClick={() => go({ page: 'doc', id: r.docId! })}>{r.text}</button> : r.plain ? t(`ck_${r.kind}` as Key) : r.text}{(!r.plain || r.bank) && <small>{[!r.plain && t(`ck_${r.kind}` as Key), r.bank && t('bk_from')].filter(Boolean).join(', ')}</small>}</td>
        <td className="num tight"><b className={cx(dec(r.amount).gt(0) && 'plus')}>{dec(r.amount).gt(0) && '+'}{fmtEur(r.amount)}</b></td><td className="num tight">{fmtEur(r.balance)}</td>
        <td className="tight">{r.kind !== 'opening' && !r.storno && !r.undone && !r.bank && s.on && <IconButton call="cashUndo" icon={Undo2} label={t('ti_undo')} onClick={() => setUndo(r)} />}</td></tr>)}
      <tr className="carry"><td /><td /><td /><td>{t('cb_carried')}</td><td /><td className="num tight">{fmtEur(s.carried)}</td><td /></tr></tbody></table></div>
    <p className="muted">{t('cb_foot')}</p>
    {move && <MoveDialog kind={move} s={s} onClose={() => setMove(null)} />}{count && <CountDialog s={s} onClose={() => setCount(false)} />}
    {undo && <Modal title={t('ti_undo')} onClose={() => setUndo(null)} footer={<><Button onClick={() => setUndo(null)}>{t('cancel')}</Button><Button kind="primary" onClick={() => void run(async () => { await api.cashUndo(undo.id); setUndo(null); toast.ok(t('ti_undone')) })}>{t('ti_undo')}</Button></>}><p>{t(undo.kind === 'settle' ? 'cb_undo_doc' : 'cb_undo_b', { n: undo.id })}</p></Modal>}
  </>
}
/** Der Anfang: einmal zählen, dann läuft das Buch. */
function CashStart() {
  const { t } = useT(), { busy, run } = useBusy(), [amount, setAmount] = useState(''), [date, setDate] = useState(localToday())
  return <section className="set"><header><h2>{t('cb_start_t')}</h2><p>{t('cb_start_b')}</p></header><form onSubmit={(e) => { e.preventDefault(); void run(() => api.cashStart(amount || '0', date)) }}>
    <div className="grid g2"><Field label={t('cb_start_a')} hint={t('cb_start_h')}>{(id) => <Num id={id} autoFocus min={2} max={2} value={amount} onChange={setAmount} />}</Field><Field label={t('cb_start_d')}>{(id) => <DateInput id={id} value={date} onChange={setDate} />}</Field></div>
    <div className="actions" style={{ marginTop: 14 }}><Button kind="primary" type="submit" icon={BookOpen} busy={busy}>{t('cb_start')}</Button></div></form></section>
}
function MoveDialog({ kind, s, onClose }: { kind: MoveKind; s: CashState; onClose: () => void }) {
  const { t } = useT(), toast = useToast(), { busy, run } = useBusy(), entry = kind === 'expense' || kind === 'income', out = kind === 'bank_out' || kind === 'private_out' || kind === 'expense', [x, set] = useState<CashInput>({ kind, date: localToday(), amount: '', text: '', receipt: '', rate: '19' }), [file, setFile] = useState<FileIn | null>(null), { data: known } = useLoad(() => (entry ? api.suppliers() : Promise.resolve([])))
  const pick = (files: FileIn[]) => void run(async () => { const f = files[0]; if (f) setFile(isPhotoName(f.name) ? await photo(f) : f) })
  return <Modal title={t(`tm_${kind}`)} onClose={onClose} footer={<><Button onClick={onClose}>{t('cancel')}</Button><Button kind="primary" busy={busy} disabled={!dec(x.amount).gt(0) || !x.date || (entry && !x.text?.trim())} onClick={() => void run(async () => { await api.cashMove({ ...x, files: file ? [file] : undefined }); toast.ok(t('ti_booked')); onClose() })}>{t('ti_book')}</Button></>}>
    <div className="grid g2"><Field label={t('amount')} hint={out ? <>{t('ti_cash')}: {fmtEur(s.balance)}</> : undefined}>{(id) => <Num id={id} autoFocus min={2} max={2} value={x.amount} onChange={(amount) => set({ ...x, amount })} />}</Field><Field label={t('date')}>{(id) => <DateInput id={id} value={x.date} onChange={(date) => set({ ...x, date })} />}</Field>
      {entry && <Field label={t(kind === 'expense' ? 'ti_who' : 'ti_from')} className="span2">{(id) => <Combo id={id} value={x.text ?? ''} onText={(text) => set({ ...x, text })} options={(known ?? []).map((k) => ({ key: k.name, label: k.name, item: k }))} onPick={(k) => set({ ...x, text: k.name, category: k.category, rate: k.taxRate === 'mix' ? x.rate : k.taxRate })} />}</Field>}
      {entry && !s.vatFree && <Field label={t('ti_rate')}>{() => <Segmented label={t('ti_rate')} value={x.rate ?? '19'} onChange={(rate) => set({ ...x, rate })} options={(['19', '7', '0'] as const).map((v) => ({ value: v, label: `${v} %` }))} />}</Field>}
      {entry && <Field label={t('cb_receipt')} optional>{(id) => <Text id={id} value={x.receipt} onChange={(receipt) => set({ ...x, receipt })} />}</Field>}</div>
    {kind === 'expense' && (file ? <div className="till-who"><span>{file.name}</span><IconButton icon={Undo2} label={t('remove')} onClick={() => setFile(null)} /></div> : <Drop compact title={t('ti_file')} body="" accept=".pdf,image/*" onFiles={pick} />)}
  </Modal>
}
function CountDialog({ s, onClose }: { s: CashState; onClose: () => void }) {
  const { t } = useT(), toast = useToast(), { busy, run } = useBusy(), [v, set] = useState(''), diff = dec(v).minus(s.balance)
  return <Modal title={t('cb_count')} onClose={onClose} footer={<><Button onClick={onClose}>{t('cancel')}</Button><Button kind="primary" busy={busy} disabled={!v} onClick={() => void run(async () => { await api.cashCount(v); toast.ok(t('ti_booked')); onClose() })}>{t('ti_book')}</Button></>}>
    <p>{t('ti_should')}</p><p className="huge num">{fmtEur(s.balance)}</p>
    <Field label={t('ti_counted')} hint={v ? (diff.eq(0) ? t('ti_match') : `${t('ti_diff')}: ${fmtEur(m2(diff))}`) : undefined}>{(id) => <Num id={id} autoFocus min={2} max={2} value={v} onChange={set} />}</Field>
  </Modal>
}
