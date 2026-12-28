import { useState } from 'react'
import { Ban, BellRing, ClipboardCheck, Copy, FileCheck2, FileCode2, FileDown, HandCoins, Lock, Mail, PencilLine, Printer, Repeat, RotateCcw, Ruler, ShieldCheck, Truck, Undo2, Wallet } from 'lucide-react'
import type { DocKind } from '../../core/types.ts'
import type { AppState, DocDetail, DocSummary } from '../../service/types.ts'
import { DOC_TYPES } from '../../core/doctypes.ts'
import { addDays, dec, localToday, m2 } from '../../core/calc.ts'
import { kindOn } from '../../core/modules.ts'
import { api } from '../api.ts'
import { Badge, Button, DateInput, Field, fmtDate, fmtEur, IconButton, Menu, Modal, Num, Segmented, Select, Switch, Text, useBusy, useLoad, useToast } from '../ui.tsx'
import { useMay } from '../may.ts'
import { PdfView } from '../pdf.tsx'
import { usePrint } from '../print.tsx'
import { useT, type Key } from '../i18n/index.ts'
import type { Go } from '../app.tsx'
import { AccountSelect, liveAccounts } from '../accounts.tsx'
import { CashChoice } from './cash.tsx'
import { Internal } from './internal.tsx'
import { Report } from './report.tsx'
import { ReturnDialog, useCancel } from './sale.tsx'
import { CardDialog } from '../card.tsx'
import { SlipDialog } from './till.tsx'
import { SendDialog } from './send.tsx'

export function Detail({ d, state, go }: { d: DocDetail; state: AppState; go: Go }) {
  const { t, locale } = useT(), may = useMay(), toast = useToast(), { busy, run } = useBusy(), [dlg, setDlg] = useState<null | 'send' | 'pay' | 'refund' | 'report' | 'repeat' | 'return' | { pick: DocKind } | 'bundle'>(null)
  const pdf = d.artifacts.find((a) => a.role === 'pdf')!, xml = d.artifacts.find((a) => a.role === 'xml'), sheets = d.artifacts.filter((a) => a.role === 'sheet'), [shown, setShown] = useState(pdf.id), { data: file } = useLoad(() => api.artifactBytes(shown), [shown])
  const use = d.data.paper ? 'receipts' : 'documents', printer = usePrint(state.prefs.printers[use]), undo = useCancel(state, (id) => go({ page: 'doc', id }))
  const inv = DOC_TYPES[d.kind].isInvoice, live = ['open', 'overdue', 'partial', 'paid'].includes(d.payStatus) && !['cancellation', 'credit_note'].includes(d.kind), owed = ['open', 'overdue', 'partial'].includes(d.payStatus)
  const { data: others } = useLoad(() => (d.kind === 'delivery' && may('docDeliveries') ? api.docDeliveries(d.id) : Promise.resolve([])), [d.id]), choices = d.kind === 'quote' && d.data.lines.some((l) => l.optional)
  const follow = (k: DocKind | 'copy', more?: number[], pick?: string[]) => void run(async () => go({ page: 'doc', id: await api.docFollowUp(d.id, k, more, pick) }))
  // Fragt nur nach, wenn es etwas zu entscheiden gibt.
  const start = (k: DocKind) => (choices && k !== 'partial' ? setDlg({ pick: k }) : k === 'invoice' && others?.length ? setDlg('bundle') : follow(k))
  const saveFile = (id: number) => void run(async () => { const p = await api.artifactSave(id); if (p) toast.ok(t('file_saved', { p })) })
  const before = !inv, gone = d.payStatus === 'declined' || d.payStatus === 'cancelled', orders = kindOn('order', state.prefs.modules), done = d.payStatus === 'settled'
  const used = ['settled', 'in_progress', 'delivered'].includes(d.payStatus), again = d.kind === 'quote' && done, canOrder = d.kind === 'quote' && orders && !gone, canDeliver = !gone && ((d.kind === 'order' && !done && d.payStatus !== 'delivered') || (d.kind === 'quote' && orders)), canBill = before && !gone && !(done && (d.kind === 'order' || d.kind === 'delivery'))
  return <div className="detail">
    <div className="paper"><PdfView bytes={file?.bytes} /></div>
    <aside>
      <section><div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}><h1>{d.number}</h1><Badge status={d.payStatus} /></div><p className="muted">{t(`k_${d.kind}` as Key)}, {fmtDate(d.date)}</p><p>{d.partner}</p>{d.kind !== 'delivery' && <p className="big">{fmtEur(d.gross)}</p>}{owed && <p className={d.payStatus === 'overdue' ? 'msg err' : 'muted'}>{d.open !== d.gross && `${t('open_amount')}: ${fmtEur(d.open)}. `}{d.dueDate && `${t('due')}: ${fmtDate(d.dueDate)}`}</p>}{Number(d.refund) > 0 && <p className="msg warn">{t('rf_open', { d: fmtEur(d.refund) })}</p>}{d.dunningLevel > 0 && <p className="msg warn">{t(`dl_${d.dunningLevel}` as Key)}</p>}</section>
      <section className="stack">
        <Button call="mailDraft" kind="primary" icon={Mail} onClick={() => setDlg('send')}>{t('act_send')}</Button>
        {canOrder && !again && <Button call="docFollowUp" icon={ClipboardCheck} busy={busy} onClick={() => start('order')}>{t('act_to_order')}</Button>}
        {canDeliver && d.kind === 'order' && <Button call="docFollowUp" icon={Truck} busy={busy} onClick={() => start('delivery')}>{t('act_to_delivery')}</Button>}
        {canBill && !again && <Button call="docFollowUp" icon={FileCheck2} busy={busy} onClick={() => start('invoice')}>{t(d.kind === 'quote' || d.kind === 'proforma' ? 'act_to_invoice' : 'act_to_bill')}</Button>}
        {(d.kind === 'order' || d.kind === 'quote') && !gone && !done && state.prefs.modules.includes('measure') && <Button call="measureNew" icon={Ruler} busy={busy} onClick={() => void run(async () => go({ page: 'measure', id: await api.measureNew(d.id) }))}>{t('ms_from')}</Button>}
        {owed && <Button call="paymentAdd" icon={Wallet} onClick={() => setDlg('pay')}>{t('act_pay')}</Button>}
        {Number(d.refund) > 0 && <Button call="paymentAdd" icon={Wallet} onClick={() => setDlg('refund')}>{t('rf_do')}</Button>}
        <div className="actions"><Button small icon={Printer} busy={printer.busy} onClick={() => void printer.print((name) => api.docPrint(pdf.id, use, name))}>{t('act_print')}</Button><Button small icon={FileDown} onClick={() => saveFile(pdf.id)}>{t('act_pdf')}</Button>{xml && <Button small icon={FileCode2} onClick={() => saveFile(xml.id)}>{t('act_xml')}</Button>}
          <Menu small label={t('more')} items={[
            ...(live && d.data.sale ? [{ label: t('sa_return'), call: 'saleReturn' as const, icon: Undo2, onClick: () => setDlg('return') }] : []),
            ...(live && d.till ? [{ label: t('act_cancel'), call: 'saleCancel' as const, icon: Ban, onClick: () => void run(() => undo.go(d.id)) }] : []),
            ...(live && !d.till ? [{ label: t('act_cancel'), call: 'docFollowUp' as const, icon: Ban, onClick: () => follow('cancellation') }, { label: t('act_correct'), call: 'docFollowUp' as const, icon: PencilLine, onClick: () => follow('correction') }, { label: t('act_credit'), call: 'docFollowUp' as const, icon: Undo2, onClick: () => follow('credit_note') }] : []),
            // Ist aus dem Angebot schon etwas entstanden, bleiben weitere Belege möglich, drängen sich aber nicht mehr auf.
            ...(again ? [...(canOrder ? [{ label: t('act_to_order'), call: 'docFollowUp' as const, icon: ClipboardCheck, onClick: () => start('order') }] : []), { label: t('act_to_invoice'), call: 'docFollowUp' as const, icon: FileCheck2, onClick: () => start('invoice') }] : []),
            ...(canDeliver && d.kind === 'quote' ? [{ label: t('act_to_delivery'), call: 'docFollowUp' as const, icon: Truck, onClick: () => start('delivery') }] : []),
            ...(canBill && d.kind !== 'delivery' && kindOn('partial', state.prefs.modules) ? [{ label: t('act_to_partial'), call: 'docFollowUp' as const, icon: HandCoins, onClick: () => start('partial') }, { label: t('act_to_final'), call: 'docFollowUp' as const, icon: FileCheck2, onClick: () => start('final') }] : []),
            ...(before && !used ? [gone ? { label: t('act_reopen'), call: 'docVoid' as const, icon: RotateCcw, onClick: () => void run(() => api.docVoid(d.id, false)) } : { label: t(d.kind === 'quote' ? 'act_decline' : 'act_void'), call: 'docVoid' as const, icon: Ban, onClick: () => void run(() => api.docVoid(d.id, true)) }] : []),
            ...(owed && d.kind !== 'self_billing' ? [{ label: t('act_dun'), call: 'dunningCreate' as const, icon: BellRing, onClick: () => go({ page: 'open' }) }] : []),
            ...(['invoice', 'self_billing', 'small'].includes(d.kind) && kindOn('recurring_invoice', state.prefs.modules) ? [{ label: t('act_recurring'), call: 'recurringSave' as const, icon: Repeat, onClick: () => setDlg('repeat') }] : []),
            { label: t('act_copy'), call: 'docFollowUp' as const, icon: Copy, onClick: () => follow('copy') }, { label: t('pr_other'), icon: Printer, onClick: () => void printer.print((name) => api.docPrint(pdf.id, use, name), true) },
          ]} /></div>
      </section>
      <section>
        {d.report && <button type="button" className="note good" style={{ border: 0, cursor: 'pointer', textAlign: 'left' }} onClick={() => setDlg('report')}><ShieldCheck size={17} aria-hidden /><span>{t(d.report.verdict === 'valid' ? 'checked_ok' : 'checked_warn')}</span></button>}
        <p className="muted" style={{ display: 'flex', gap: 8, alignItems: 'center' }}><Lock size={15} aria-hidden />{t('locked_since')}</p>
      </section>
      {!!sheets.length && <section><h2>{t('ed_attach_t')}</h2><div className="rows">{sheets.map((a) => <div key={a.id}><button type="button" className="link" onClick={() => setShown(shown === a.id ? pdf.id : a.id)}>{t(a.name.startsWith('Aufm') ? 'nav_measure' : 'sh_time')}</button><span className="row-actions">{shown === a.id && <span className="muted">{t('sh_shown')}</span>}<IconButton icon={Printer} label={t('act_print')} onClick={() => void printer.print((name) => api.docPrint(a.id, 'documents', name))} /><IconButton icon={FileDown} label={t('act_pdf')} onClick={() => saveFile(a.id)} /></span></div>)}</div></section>}
      {!!d.links.length && <section><h2>{t('chain')}</h2><div className="rows">{d.links.map((l) => <div key={`${l.direction}${l.id}`}><button type="button" className="link keep" onClick={() => go({ page: 'doc', id: l.id })}>{l.number}</button><span className="muted">{t(`k_${l.kind}` as Key)}</span></div>)}</div></section>}
      {inv && !!d.payments.length && <section><h2>{t('payments')}</h2><div className="rows">{d.payments.map((p) => <div key={p.id} className={p.voided ? 'void' : ''}><span>{fmtDate(p.date)}, {t(p.type === 'payment' && p.amount.startsWith('-') ? 'bk_k_refund' : (`pt_${p.type}` as Key))}<small className="muted block">{[p.cashNo !== null && `${t('sa_cash')}, ${t('cb_line', { n: p.cashNo })}`, p.till !== null && `${t(p.cash ? 'sa_cash' : 'sa_card')}, ${t('ti_slip', { n: p.till })}`, state.accounts.length > 1 && p.account, !!p.bank && t('bk_from'), p.note].filter(Boolean).join(', ')}</small></span><span className="num" style={{ marginLeft: 'auto', whiteSpace: 'nowrap' }}>{fmtEur(p.amount)}</span>{!p.voided && p.till === null && <IconButton call="paymentVoid" icon={Undo2} label={t('pay_void')} onClick={() => void run(() => api.paymentVoid(p.id))} />}</div>)}</div></section>}
      {!!d.mails.length && <section><h2>{t('mails')}</h2><div className="rows">{d.mails.map((m) => <div key={m.sent_at}><span>{m.to_addr}{m.cc && <small className="muted"> {m.cc}</small>}</span><span className="muted">{new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'short' }).format(new Date(m.sent_at))}</span></div>)}</div></section>}
      {may('extras') && <section><h2>{t('int_t')}</h2><Internal id={d.id} /></section>}
    </aside>
    {dlg && typeof dlg === 'object' && <PickDialog d={d} busy={busy} onClose={() => setDlg(null)} onGo={(pick) => follow(dlg.pick, undefined, pick)} />}
    {dlg === 'bundle' && <BundleDialog d={d} others={others ?? []} busy={busy} onClose={() => setDlg(null)} onGo={(more) => follow('invoice', more)} />}
    {printer.dialog}{undo.dialog}{dlg === 'return' && <ReturnDialog id={d.id} state={state} onClose={() => setDlg(null)} onDone={(r) => go({ page: 'doc', id: r.id })} />}
    {dlg === 'send' && <SendDialog refTo={{ docId: d.id }} onClose={() => setDlg(null)} go={go} />}
    {dlg === 'pay' && <PayDialog state={state} d={d} onClose={() => setDlg(null)} />}{dlg === 'refund' && <PayDialog refund state={state} d={{ ...d, open: d.refund }} onClose={() => setDlg(null)} />}
    {dlg === 'repeat' && <RepeatDialog d={d} onClose={() => setDlg(null)} onDone={() => go({ page: 'recurring' })} />}
    {dlg === 'report' && d.report && <Modal wide title={d.number!} onClose={() => setDlg(null)}><Report r={d.report} /></Modal>}
  </div>
}
function PickDialog({ d, busy, onClose, onGo }: { d: DocDetail; busy: boolean; onClose: () => void; onGo: (pick: string[]) => void }) {
  const { t } = useT(), [on, set] = useState<string[]>([]), list = d.data.lines.map((l, i) => ({ l, net: d.totals.lines[i].net })).filter((x) => x.l.optional)
  return <Modal title={t('pick_opt_t')} onClose={onClose} footer={<><Button onClick={onClose}>{t('cancel')}</Button><Button kind="primary" busy={busy} onClick={() => onGo(on)}>{t('next')}</Button></>}>
    <p>{t('pick_opt_b')}</p><div className="stack">{list.map(({ l, net }) => <Switch key={l.id} checked={on.includes(l.id)} onChange={(v) => set(v ? [...on, l.id] : on.filter((x) => x !== l.id))} label={`${l.name}, ${fmtEur(net)}`} hint={t(`lk_${l.optional!}`)} />)}</div>
  </Modal>
}
function BundleDialog({ d, others, busy, onClose, onGo }: { d: DocDetail; others: DocSummary[]; busy: boolean; onClose: () => void; onGo: (more: number[]) => void }) {
  const { t } = useT(), [on, set] = useState<number[]>([])
  return <Modal title={t('bundle_t')} onClose={onClose} footer={<><Button onClick={onClose}>{t('cancel')}</Button><Button kind="primary" busy={busy} onClick={() => onGo(on)}>{t('act_to_bill')}</Button></>}>
    <p>{t('bundle_b', { n: d.partner })}</p><div className="stack">{others.map((o) => <Switch key={o.id} checked={on.includes(o.id)} onChange={(v) => set(v ? [...on, o.id] : on.filter((x) => x !== o.id))} label={`${o.number}, ${fmtDate(o.date)}`} />)}</div>
  </Modal>
}
/** Mit `refund` ist es Geld, das zurückgeht: Der Betrag steht ohne Minus da und wird negativ gebucht. */
export function PayDialog({ d, state, refund, onClose }: { state: AppState; d: { id: number; open: string; number: string | null }; refund?: boolean; onClose: () => void }) {
  const { t } = useT(), { busy, run } = useBusy(), [x, set] = useState({ date: localToday(), amount: d.open, type: 'payment' as 'payment' | 'skonto' | 'writeoff', note: '' }), [how, setHow] = useState<'bank' | 'cash' | 'card'>('bank'), [device, setDevice] = useState(false), [slip, setSlip] = useState<number | null>(null), pay = x.type === 'payment', till = state.till === 'ready' && pay, term = !!state.card && pay && !refund, bar = till && how === 'cash', card = term && how === 'card'
  // Ohne TSE gehört Bargeld ins Kassenbuch. Ist beides noch aus, erklärt der Dialog kurz die zwei Wege.
  const toast = useToast(), book = pay && how === 'cash' && !till, choose = book && !state.cashbook, live = liveAccounts(state), { data: own } = useLoad(() => api.docAccount(d.id), [d.id]), [on, setOn] = useState<string>(), { data: cash } = useLoad(() => (state.cashbook ? api.cash() : Promise.resolve(null)), [state.cashbook]), [no, setNo] = useState<string>(), [start, setStart] = useState(''), receipt = no ?? cash?.receipt ?? '', signed = refund ? m2(dec(x.amount).abs().neg()) : x.amount
  if (device) return <CardDialog input={{ kind: 'settle', docId: d.id, amount: x.amount }} state={state} onDone={(o) => { setDevice(false); if (o.nr) setSlip(o.nr); else onClose() }} onClose={() => setDevice(false)} />
  if (slip !== null) return <SlipDialog nr={slip} state={state} onClose={onClose} />
  return <Modal title={`${t(refund ? 'rf_do' : 'act_pay')}, ${d.number}`} onClose={onClose} footer={<><Button onClick={onClose}>{t('cancel')}</Button>{!choose && <Button kind="primary" busy={busy} disabled={book && (!receipt.trim() || !dec(x.amount).gt(0))} onClick={() => card ? setDevice(true) : void run(async () => {
      if (bar) { setSlip(await api.tillSettle(d.id, signed)); return }
      if (book) { if (cash && !cash.started) await api.cashStart(start || '0', x.date); await api.cashPay({ docId: d.id, amount: signed, date: x.date, receipt }); toast.ok(t('ti_booked')) }
      else await api.paymentAdd({ docId: d.id, ...x, amount: signed, note: x.note || undefined, account: pay ? on ?? own ?? undefined : undefined })
      onClose()
    })}>{t(card ? 'pay_card_go' : 'save')}</Button>}</>}>
    {!refund && <Segmented label={t('ed_payment')} value={x.type} onChange={(type) => set({ ...x, type })} options={(['payment', 'skonto', 'writeoff'] as const).map((v) => ({ value: v, label: t(`pt_${v}` as Key) }))} />}
    {pay && <Segmented label={t('ti_way')} value={card ? 'card' : how === 'cash' ? 'cash' : 'bank'} onChange={setHow} options={[{ value: 'bank' as const, label: t('ti_way_bank') }, { value: 'cash' as const, label: t('sa_cash') }, ...(term ? [{ value: 'card' as const, label: t('sa_card') }] : [])]} />}
    {choose ? <CashChoice state={state} onTill={() => { onClose(); location.hash = '#/till' }} /> : <div className="grid g2">{pay && how === 'bank' && live.length > 1 && <Field label={t(refund ? 'ac_paid_from' : 'ac_paid_to')} className="span2">{(id) => <AccountSelect id={id} state={state} value={on ?? own ?? live[0]?.id ?? ''} onChange={setOn} />}</Field>}<Field label={t('amount')} hint={x.amount !== d.open ? <button type="button" className="link" onClick={() => set({ ...x, amount: d.open })}>{t('pay_full')}: {fmtEur(d.open)}</button> : undefined}>{(id) => <Num id={id} min={2} max={2} value={x.amount} onChange={(amount) => set({ ...x, amount })} />}</Field>{!bar && !card && <><Field label={t('date')}>{(id) => <DateInput id={id} value={x.date} onChange={(date) => set({ ...x, date })} />}</Field>{book ? <Field label={t('cb_receipt')} className={cash && !cash.started ? undefined : 'span2'} hint={t(refund ? 'cb_receipt_back' : 'cb_receipt_h')}>{(id) => <Text id={id} value={receipt} onChange={setNo} />}</Field> : <Field label={t('note')} optional className="span2">{(id) => <Text id={id} value={x.note} onChange={(note) => set({ ...x, note })} />}</Field>}
      {book && cash && !cash.started && <Field label={t('cb_start_a')} hint={t('cb_start_once')}>{(id) => <Num id={id} min={2} max={2} value={start} onChange={setStart} />}</Field>}</>}</div>}
    {!!state.closed && x.date !== '' && x.date.slice(0, 7) <= state.closed && <div className="note"><span>{t('mc_late')}</span></div>}
    {pay && how === 'cash' && !choose && dec(x.amount).gte(10000) && <div className="note warn"><span>{t('cb_big')}</span></div>}
  </Modal>
}
export function RepeatDialog({ d, onClose, onDone }: { d: DocDetail; onClose: () => void; onDone: () => void }) {
  const { t } = useT(), { busy, run } = useBusy(), [x, set] = useState({ name: `${d.partner}, ${d.data.lines[0]?.name ?? ''}`.slice(0, 80), interval: 'monthly' as 'monthly' | 'quarterly' | 'halfyearly' | 'yearly', next_date: addDays(localToday(), 30), end_date: '' })
  return <Modal title={t('act_recurring')} onClose={onClose} footer={<><Button onClick={onClose}>{t('cancel')}</Button><Button kind="primary" busy={busy} onClick={() => void run(async () => { await api.recurringSave({ ...x, end_date: x.end_date || null, active: 1, data: { ...d.data, preceding: undefined, sourceIds: undefined } }); onDone() })}>{t('save')}</Button></>}>
    <div className="grid g2"><Field label={t('name')} className="span2">{(id) => <Text id={id} value={x.name} onChange={(name) => set({ ...x, name })} />}</Field><Field label={t('rec_interval')}>{(id) => <Select id={id} value={x.interval} onChange={(interval) => set({ ...x, interval })} options={(['monthly', 'quarterly', 'halfyearly', 'yearly'] as const).map((v) => ({ value: v, label: t(`ri_${v}` as Key) }))} />}</Field><Field label={t('rec_next')}>{(id) => <DateInput id={id} value={x.next_date} onChange={(next_date) => set({ ...x, next_date })} />}</Field><Field label={t('rec_end')} optional>{(id) => <DateInput id={id} value={x.end_date} onChange={(end_date) => set({ ...x, end_date })} />}</Field></div>
    <p className="muted">{t('rec_empty_b').split('. ').slice(1).join('. ')}</p>
  </Modal>
}
