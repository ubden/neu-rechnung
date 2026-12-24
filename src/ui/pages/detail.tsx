import { useState } from 'react'
import { Ban, BellRing, Copy, FileCheck2, FileCode2, FileDown, HandCoins, Lock, Mail, PencilLine, Repeat, ShieldCheck, Undo2, Wallet } from 'lucide-react'
import type { DocKind } from '../../core/types.ts'
import type { AppState, DocDetail } from '../../service/types.ts'
import { DOC_TYPES } from '../../core/doctypes.ts'
import { localToday, addDays } from '../../core/calc.ts'
import { api } from '../api.ts'
import { Badge, Button, DateInput, Field, fmtDate, fmtEur, IconButton, Menu, Modal, Num, Segmented, Select, Text, useBusy, useLoad, useToast } from '../ui.tsx'
import { PdfView } from '../pdf.tsx'
import { useT, type Key } from '../i18n/index.ts'
import type { Go } from '../app.tsx'
import { Report } from './report.tsx'
import { SendDialog } from './send.tsx'

export function Detail({ d, go }: { d: DocDetail; state: AppState; go: Go }) {
  const { t, locale } = useT(), toast = useToast(), { busy, run } = useBusy(), [dlg, setDlg] = useState<null | 'send' | 'pay' | 'report' | 'repeat'>(null)
  const pdf = d.artifacts.find((a) => a.role === 'pdf')!, xml = d.artifacts.find((a) => a.role === 'xml'), { data: file } = useLoad(() => api.artifactBytes(pdf.id), [pdf.id])
  const inv = DOC_TYPES[d.kind].isInvoice, live = ['open', 'overdue', 'partial', 'paid'].includes(d.payStatus) && !['cancellation', 'credit_note'].includes(d.kind), owed = ['open', 'overdue', 'partial'].includes(d.payStatus)
  const follow = (k: DocKind | 'copy') => void run(async () => go({ page: 'doc', id: await api.docFollowUp(d.id, k) }))
  const saveFile = (id: number) => void run(async () => { const p = await api.artifactSave(id); if (p) toast.ok(t('file_saved', { p })) })
  const quote = d.kind === 'quote' || d.kind === 'proforma'
  return <div className="detail">
    <div className="paper"><PdfView bytes={file?.bytes} /></div>
    <aside>
      <section><div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}><h1>{d.number}</h1><Badge status={d.payStatus} /></div><p className="muted">{t(`k_${d.kind}` as Key)}, {fmtDate(d.date)}</p><p>{d.partner}</p><p className="big">{fmtEur(d.gross)}</p>{owed && <p className={d.payStatus === 'overdue' ? 'msg err' : 'muted'}>{d.open !== d.gross && `${t('open_amount')}: ${fmtEur(d.open)}. `}{d.dueDate && `${t('due')}: ${fmtDate(d.dueDate)}`}</p>}{d.dunningLevel > 0 && <p className="msg warn">{t(`dl_${d.dunningLevel}` as Key)}</p>}</section>
      <section className="stack">
        <Button kind="primary" icon={Mail} onClick={() => setDlg('send')}>{t('act_send')}</Button>
        {quote && <Button icon={FileCheck2} busy={busy} onClick={() => follow('invoice')}>{t('act_to_invoice')}</Button>}
        {owed && <Button icon={Wallet} onClick={() => setDlg('pay')}>{t('act_pay')}</Button>}
        <div className="actions"><Button small icon={FileDown} onClick={() => saveFile(pdf.id)}>{t('act_pdf')}</Button>{xml && <Button small icon={FileCode2} onClick={() => saveFile(xml.id)}>{t('act_xml')}</Button>}
          <Menu kind="ghost" label={t('more')} items={[
            ...(live ? [{ label: t('act_cancel'), icon: Ban, onClick: () => follow('cancellation') }, { label: t('act_correct'), icon: PencilLine, onClick: () => follow('correction') }, { label: t('act_credit'), icon: Undo2, onClick: () => follow('credit_note') }] : []),
            ...(quote ? [{ label: t('act_to_partial'), icon: HandCoins, onClick: () => follow('partial') }, { label: t('act_to_final'), icon: FileCheck2, onClick: () => follow('final') }] : []),
            ...(owed && d.kind !== 'self_billing' ? [{ label: t('act_dun'), icon: BellRing, onClick: () => go({ page: 'open' }) }] : []),
            ...(['invoice', 'self_billing', 'small'].includes(d.kind) ? [{ label: t('act_recurring'), icon: Repeat, onClick: () => setDlg('repeat') }] : []),
            { label: t('act_copy'), icon: Copy, onClick: () => follow('copy') },
          ]} /></div>
      </section>
      <section>
        {d.report && <button type="button" className="note good" style={{ border: 0, cursor: 'pointer', textAlign: 'left' }} onClick={() => setDlg('report')}><ShieldCheck size={17} aria-hidden /><span>{t(d.report.verdict === 'valid' ? 'checked_ok' : 'checked_warn')}</span></button>}
        <p className="muted" style={{ display: 'flex', gap: 8, alignItems: 'center' }}><Lock size={15} aria-hidden />{t('locked_since')}</p>
      </section>
      {!!d.links.length && <section><h2>{t('chain')}</h2><div className="rows">{d.links.map((l) => <div key={`${l.direction}${l.id}`}><button type="button" className="link" onClick={() => go({ page: 'doc', id: l.id })}>{l.number}</button><span className="muted">{t(`k_${l.kind}` as Key)}</span></div>)}</div></section>}
      {inv && !!d.payments.length && <section><h2>{t('payments')}</h2><div className="rows">{d.payments.map((p) => <div key={p.id} className={p.voided ? 'void' : ''}><span>{fmtDate(p.date)}, {t(`pt_${p.type}` as Key)}{p.note && <small className="muted"> {p.note}</small>}</span><span className="num" style={{ marginLeft: 'auto' }}>{fmtEur(p.amount)}</span>{!p.voided && <IconButton icon={Undo2} label={t('pay_void')} onClick={() => void run(() => api.paymentVoid(p.id))} />}</div>)}</div></section>}
      {!!d.mails.length && <section><h2>{t('mails')}</h2><div className="rows">{d.mails.map((m) => <div key={m.sent_at}><span>{m.to_addr}</span><span className="muted">{new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'short' }).format(new Date(m.sent_at))}</span></div>)}</div></section>}
    </aside>
    {dlg === 'send' && <SendDialog refTo={{ docId: d.id }} onClose={() => setDlg(null)} go={go} />}
    {dlg === 'pay' && <PayDialog d={d} onClose={() => setDlg(null)} />}
    {dlg === 'repeat' && <RepeatDialog d={d} onClose={() => setDlg(null)} onDone={() => go({ page: 'recurring' })} />}
    {dlg === 'report' && d.report && <Modal wide title={d.number!} onClose={() => setDlg(null)}><Report r={d.report} /></Modal>}
  </div>
}
export function PayDialog({ d, onClose }: { d: { id: number; open: string; number: string | null }; onClose: () => void }) {
  const { t } = useT(), { busy, run } = useBusy(), [x, set] = useState({ date: localToday(), amount: d.open, type: 'payment' as 'payment' | 'skonto' | 'writeoff', note: '' })
  return <Modal title={`${t('act_pay')}, ${d.number}`} onClose={onClose} footer={<><Button onClick={onClose}>{t('cancel')}</Button><Button kind="primary" busy={busy} onClick={() => void run(async () => { await api.paymentAdd({ docId: d.id, ...x, note: x.note || undefined }); onClose() })}>{t('save')}</Button></>}>
    <Segmented label={t('ed_payment')} value={x.type} onChange={(type) => set({ ...x, type })} options={(['payment', 'skonto', 'writeoff'] as const).map((v) => ({ value: v, label: t(`pt_${v}` as Key) }))} />
    <div className="grid g2"><Field label={t('amount')} hint={x.amount !== d.open ? <button type="button" className="link" onClick={() => set({ ...x, amount: d.open })}>{t('pay_full')}: {fmtEur(d.open)}</button> : undefined}>{(id) => <Num id={id} min={2} max={2} value={x.amount} onChange={(amount) => set({ ...x, amount })} />}</Field><Field label={t('date')}>{(id) => <DateInput id={id} value={x.date} onChange={(date) => set({ ...x, date })} />}</Field><Field label={t('note')} optional className="span2">{(id) => <Text id={id} value={x.note} onChange={(note) => set({ ...x, note })} />}</Field></div>
  </Modal>
}
export function RepeatDialog({ d, onClose, onDone }: { d: DocDetail; onClose: () => void; onDone: () => void }) {
  const { t } = useT(), { busy, run } = useBusy(), [x, set] = useState({ name: `${d.partner}, ${d.data.lines[0]?.name ?? ''}`.slice(0, 80), interval: 'monthly' as 'monthly' | 'quarterly' | 'halfyearly' | 'yearly', next_date: addDays(localToday(), 30), end_date: '' })
  return <Modal title={t('act_recurring')} onClose={onClose} footer={<><Button onClick={onClose}>{t('cancel')}</Button><Button kind="primary" busy={busy} onClick={() => void run(async () => { await api.recurringSave({ ...x, end_date: x.end_date || null, active: 1, data: { ...d.data, preceding: undefined, sourceIds: undefined } }); onDone() })}>{t('save')}</Button></>}>
    <div className="grid g2"><Field label={t('name')} className="span2">{(id) => <Text id={id} value={x.name} onChange={(name) => set({ ...x, name })} />}</Field><Field label={t('rec_interval')}>{(id) => <Select id={id} value={x.interval} onChange={(interval) => set({ ...x, interval })} options={(['monthly', 'quarterly', 'halfyearly', 'yearly'] as const).map((v) => ({ value: v, label: t(`ri_${v}` as Key) }))} />}</Field><Field label={t('rec_next')}>{(id) => <DateInput id={id} value={x.next_date} onChange={(next_date) => set({ ...x, next_date })} />}</Field><Field label={t('rec_end')} optional>{(id) => <DateInput id={id} value={x.end_date} onChange={(end_date) => set({ ...x, end_date })} />}</Field></div>
    <p className="muted">{t('rec_empty_b').split('. ').slice(1).join('. ')}</p>
  </Modal>
}
