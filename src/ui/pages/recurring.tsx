import { useState } from 'react'
import { Plus, Repeat } from 'lucide-react'
import type { AppState, DocDetail, Recurring } from '../../service/types.ts'
import { computeTotals } from '../../core/calc.ts'
import { api } from '../api.ts'
import { Button, DateInput, Empty, Field, fmtDate, fmtEur, Modal, Num, Page, Select, Switch, Text, useBusy, useLoad } from '../ui.tsx'
import { useT, type Key } from '../i18n/index.ts'
import type { Go } from '../app.tsx'
import { RepeatDialog } from './detail.tsx'

export function RecurringPage({ go }: { state: AppState; go: Go }) {
  const { t } = useT(), { data } = useLoad(() => api.recurring()), [edit, setEdit] = useState<Recurring | null>(null), [pick, setPick] = useState(false), [src, setSrc] = useState<DocDetail | null>(null)
  return <Page title={t('rec_t')} actions={!!data?.length && <Button call="recurringSave" kind="primary" icon={Plus} onClick={() => setPick(true)}>{t('rec_new')}</Button>}>
    {data && !data.length ? <Empty icon={Repeat} title={t('rec_empty_t')} body={t('rec_empty_b')}><Button call="recurringSave" kind="primary" icon={Plus} onClick={() => setPick(true)}>{t('rec_new')}</Button></Empty> : data && <div className="table-wrap"><table className="table"><thead><tr><th>{t('name')}</th><th>{t('rec_interval')}</th><th>{t('rec_next')}</th><th>{t('rec_end')}</th><th className="num">{t('gross')}</th></tr></thead><tbody>{data.map((r) => <tr key={r.id} className="go" tabIndex={0} onClick={() => setEdit(r)} onKeyDown={(e) => { if (e.key === 'Enter') setEdit(r) }}><td><b>{r.name}</b><small>{r.data.partner.name}</small></td><td>{t(`ri_${r.interval}` as Key)}</td><td>{r.active ? fmtDate(r.next_date) : '–'}</td><td>{fmtDate(r.end_date ?? '')}</td><td className="num">{fmtEur(computeTotals(r.data).gross)}</td></tr>)}</tbody></table></div>}
    {edit && <RecDialog r={edit} onClose={() => setEdit(null)} />}
    {pick && <PickDialog go={go} onClose={() => setPick(false)} onPick={(d) => { setPick(false); setSrc(d) }} />}
    {src && <RepeatDialog d={src} onClose={() => setSrc(null)} onDone={() => setSrc(null)} />}
  </Page>
}
/** Eine Wiederholung entsteht immer aus einer vorhandenen Rechnung. */
function PickDialog({ go, onClose, onPick }: { go: Go; onClose: () => void; onPick: (d: DocDetail) => void }) {
  const { t } = useT(), { run } = useBusy(), { data } = useLoad(() => api.docs({ status: 'final', kinds: ['invoice', 'self_billing', 'small'] }))
  return <Modal title={t('rec_new')} onClose={onClose} footer={<><Button onClick={() => void run(async () => go({ page: 'doc', id: await api.docSave(await api.docNew('invoice')) }))}>{t('new_invoice')}</Button><Button onClick={onClose}>{t('cancel')}</Button></>}>
    <p className="muted">{t('rec_pick')}</p>
    {!!data?.length && <div className="rows picks">{data.slice(0, 40).map((d) => <button type="button" key={d.id} onClick={() => void run(async () => onPick(await api.doc(d.id)))}><span><b>{d.partner}</b><small className="muted"> {d.number}, {fmtDate(d.date)}</small></span><span className="num">{fmtEur(d.gross)}</span></button>)}</div>}
  </Modal>
}
function RecDialog({ r, onClose }: { r: Recurring; onClose: () => void }) {
  const { t } = useT(), { busy, run } = useBusy(), [x, set] = useState(r)
  return <Modal title={r.name} onClose={onClose} footer={<><Button call="recurringDelete" kind="ghost" className="danger" style={{ marginRight: 'auto' }} onClick={() => void run(async () => { await api.recurringDelete(r.id); onClose() })}>{t('delete')}</Button><Button onClick={onClose}>{t('cancel')}</Button><Button call="recurringSave" kind="primary" busy={busy} onClick={() => void run(async () => { await api.recurringSave({ ...x, anchor_day: x.next_date === r.next_date ? x.anchor_day : undefined }); onClose() })}>{t('save')}</Button></>}>
    <div className="grid g2"><Field label={t('name')} className="span2">{(id) => <Text id={id} value={x.name} onChange={(name) => set({ ...x, name })} />}</Field><Field label={t('rec_interval')}>{(id) => <Select id={id} value={x.interval} onChange={(interval) => set({ ...x, interval })} options={(['monthly', 'quarterly', 'halfyearly', 'yearly'] as const).map((v) => ({ value: v, label: t(`ri_${v}` as Key) }))} />}</Field><Field label={t('rec_next')}>{(id) => <DateInput id={id} value={x.next_date} onChange={(next_date) => set({ ...x, next_date })} />}</Field><Field label={t('rec_end')} optional>{(id) => <DateInput id={id} value={x.end_date ?? ''} onChange={(v) => set({ ...x, end_date: v || null })} />}</Field></div>
    {x.data.lines.map((l, i) => { const up = (p: Partial<typeof l>) => set({ ...x, data: { ...x.data, lines: x.data.lines.map((o, k) => (k === i ? { ...o, ...p } : o)) } }); return <div key={l.id} className="grid" style={{ gridTemplateColumns: 'minmax(0,1fr) 90px 120px' }}><Field label={t('ed_line_name')}>{(id) => <Text id={id} value={l.name} onChange={(name) => up({ name })} />}</Field><Field label={t('ed_qty')}>{(id) => <Num id={id} value={l.qty} onChange={(qty) => up({ qty })} />}</Field><Field label={t('ed_price')}>{(id) => <Num id={id} min={2} value={l.unitPrice} onChange={(unitPrice) => up({ unitPrice })} />}</Field></div> })}
    <p className="muted">{t('rec_hint', { MONAT: '{MONAT}', QUARTAL: '{QUARTAL}', JAHR: '{JAHR}' })}</p><Switch checked={!!x.active} onChange={(v) => set({ ...x, active: v ? 1 : 0 })} label={t('rec_active')} />
  </Modal>
}
