import { useState } from 'react'
import { BellRing, CircleCheck, FileDown, Mail, Wallet } from 'lucide-react'
import type { AppState, DocSummary } from '../../service/types.ts'
import { addDays, dec, localToday } from '../../core/calc.ts'
import { api } from '../api.ts'
import { Area, Badge, Button, DateInput, Empty, Field, fmtDate, fmtEur, IconButton, Modal, Num, Page, Segmented, Switch, useBusy, useDebounced, useLoad, useToast } from '../ui.tsx'
import { PdfView } from '../pdf.tsx'
import { useT, type Key } from '../i18n/index.ts'
import type { Go } from '../app.tsx'
import { PayDialog } from './detail.tsx'
import { SendDialog } from './send.tsx'

export function OpenItems({ go, state }: { state: AppState; go: Go }) {
  const { t } = useT(), toast = useToast(), { run } = useBusy(), { data } = useLoad(() => api.docs({ status: 'final' })), { data: letters } = useLoad(() => api.dunnings()), [sel, setSel] = useState<Set<number>>(new Set()), [pay, setPay] = useState<DocSummary | null>(null), [dun, setDun] = useState<DocSummary[] | null>(null), [send, setSend] = useState<number | null>(null)
  const list = (data ?? []).filter((d) => ['open', 'overdue', 'partial'].includes(d.payStatus) && d.kind !== 'self_billing').sort((a, b) => (a.dueDate ?? '9').localeCompare(b.dueDate ?? '9')), today = localToday()
  const days = (d: DocSummary) => (d.dueDate ? Math.round((Date.parse(today) - Date.parse(d.dueDate)) / 864e5) : 0), chosen = list.filter((d) => sel.has(d.id))
  const start = () => { if (new Set(chosen.map((d) => d.partner)).size > 1) toast.fail(t('dun_one_partner')); else setDun(chosen) }
  return <Page title={t('dun_t')} actions={!!list.length && <Button call="dunningCreate" kind="primary" icon={BellRing} disabled={!chosen.length} onClick={start}>{t('dun_create')}</Button>}>
    {data && !list.length ? <Empty icon={CircleCheck} title={t('dun_empty_t')} body={t('dun_empty_b')} /> : <div className="table-wrap"><table className="table"><thead><tr><th /><th>{t('number')}</th><th>{t('partner')}</th><th>{t('due')}</th><th>{t('status')}</th><th className="num">{t('open_amount')}</th><th /></tr></thead><tbody>{list.map((d) => <tr key={d.id}>
      <td className="tight"><input type="checkbox" aria-label={`${t('select')} ${d.number}`} checked={sel.has(d.id)} onChange={(e) => { const s = new Set(sel); if (e.target.checked) s.add(d.id); else s.delete(d.id); setSel(s) }} /></td><td className="tight"><button type="button" className="link" onClick={() => go({ page: 'doc', id: d.id })}>{d.number}</button></td><td>{d.partner}{d.dunningLevel > 0 && <small>{t(`dl_${d.dunningLevel}` as Key)}</small>}</td><td>{fmtDate(d.dueDate ?? '')}<small>{days(d) > 0 ? t('dun_days', { n: days(d) }) : t('dun_not_due')}</small></td><td className="tight"><Badge status={d.payStatus} /></td><td className="num"><b>{fmtEur(d.open)}</b></td><td className="tight"><Button call="paymentAdd" small className="fold" icon={Wallet} aria-label={`${t('act_pay')} ${d.number}`} title={t('act_pay')} onClick={() => setPay(d)}>{t('act_pay')}</Button></td></tr>)}</tbody></table></div>}
    {!!letters?.length && <section className="grid"><h2>{t('dun_list')}</h2><div className="table-wrap"><table className="table"><tbody>{letters.map((l) => <tr key={l.id}><td><b>{l.number}</b><small>{t(`dl_${l.level}` as Key)}</small></td><td>{l.partner}</td><td className="tight">{fmtDate(l.date)}</td><td className="num">{fmtEur(l.total)}</td><td className="tight"><IconButton call="mailDraft" icon={Mail} label={t('act_send')} onClick={() => setSend(l.id)} /><IconButton icon={FileDown} label={t('act_pdf')} onClick={() => void run(async () => { const p = await api.dunningSave(l.id); if (p) toast.ok(t('file_saved', { p })) })} /></td></tr>)}</tbody></table></div></section>}
    {pay && <PayDialog state={state} d={pay} onClose={() => setPay(null)} />}{send !== null && <SendDialog refTo={{ dunningId: send }} go={go} onClose={() => setSend(null)} />}
    {dun && <DunDialog docs={dun} state={state} onClose={() => setDun(null)} onDone={(id) => { setDun(null); setSel(new Set()); setSend(id) }} />}
  </Page>
}
function DunDialog({ docs, state, onClose, onDone }: { docs: DocSummary[]; state: AppState; onClose: () => void; onDone: (id: number) => void }) {
  const { t } = useT(), { busy, run } = useBusy(), today = localToday(), level = Math.min(3, Math.max(...docs.map((d) => d.dunningLevel)) + 1) as 1 | 2 | 3
  const [x, set] = useState({ level, newDue: addDays(today, 10), withInterest: false, fee: '0', text: '' }), [base, setBase] = useState(state.prefs.baseRate), input = { docIds: docs.map((d) => d.id), date: today, ...x, fee: x.fee || '0', text: x.text || undefined }
  const slow = useDebounced({ input, base }, 400), { data: pdf } = useLoad(async () => { if (slow.input.withInterest && slow.base === '') return undefined; if (slow.base !== state.prefs.baseRate) await api.prefsSave({ baseRate: slow.base }); return api.dunningPreview(slow.input) }, [JSON.stringify(slow)])
  return <Modal wide title={`${t('dun_create')}, ${docs[0].partner}`} onClose={onClose} footer={<><Button onClick={onClose}>{t('cancel')}</Button><Button kind="primary" busy={busy} disabled={x.withInterest && dec(base).eq(0) && base === ''} onClick={() => void run(async () => onDone(await api.dunningCreate(input)))}>{t('dun_go')}</Button></>}>
    <div className="grid g2" style={{ gap: 24 }}><div className="grid" style={{ alignContent: 'start' }}>
      <Field label={t('dun_stage')}>{() => <Segmented label={t('dun_stage')} value={String(x.level) as '1' | '2' | '3'} onChange={(v) => set({ ...x, level: Number(v) as 1 | 2 | 3 })} options={(['1', '2', '3'] as const).map((v) => ({ value: v, label: t(`dl_${v}` as Key).split(',')[0] }))} />}</Field>
      <Field label={t('dun_newdue')}>{(id) => <DateInput id={id} value={x.newDue} onChange={(newDue) => set({ ...x, newDue })} />}</Field>
      <Switch checked={x.withInterest} onChange={(withInterest) => set({ ...x, withInterest })} label={t('dun_interest')} hint={t('dun_interest_h')} />
      {x.withInterest && <Field label={t('dun_base')} hint={<>{t('dun_base_h')} <button type="button" className="link" onClick={() => void api.openExternal('https://www.bundesbank.de/de/bundesbank/organisation/agb-und-regelungen/basiszinssatz-607820')}>{t('dun_lookup')}</button></>}>{(id) => <Num id={id} max={2} value={base} onChange={setBase} />}</Field>}
      <Field label={t('dun_fee')} hint={t('dun_fee_h')}>{(id) => <Num id={id} min={2} max={2} value={x.fee} onChange={(fee) => set({ ...x, fee })} />}</Field>
      <Field label={t('dun_text')} optional>{(id) => <Area id={id} rows={4} value={x.text} onChange={(text) => set({ ...x, text })} />}</Field>
    </div><PdfView bytes={pdf} maxPages={1} /></div>
  </Modal>
}
