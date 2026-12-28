import { useEffect, useRef, useState, type ReactNode } from 'react'
import { CalendarCheck, FileDown, FileText, HardDriveDownload, ShieldCheck, TriangleAlert, type LucideIcon } from 'lucide-react'
import type { AppState, ProcedureAnswers, ProcedureState } from '../../service/types.ts'
import { localToday } from '../../core/calc.ts'
import { LEGAL } from '../../core/legal-rules.ts'
import { api } from '../api.ts'
import { Area, Button, cx, Field, fmtDate, Modal, Segmented, Select, Text, useBusy, useLoad, useToast } from '../ui.tsx'
import { useMay } from '../may.ts'
import { useT, type Key } from '../i18n/index.ts'
import type { Go } from '../app.tsx'
import { PdfView } from '../pdf.tsx'
import { periodName } from './vat.tsx'

const plus = (m: string, n: number): string => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5)) - 1 + n, 1)).toISOString().slice(0, 7)
const day = (iso: string) => fmtDate(localToday(new Date(iso)))
type Dialog = 'month' | 'procedure' | null

/** Vier Zeilen, die bei einer Prüfung zählen, jede mit einem Knopf */
export function RecordsSection({ state, go }: { state: AppState; go: Go }) {
  const { t, locale } = useT(), may = useMay(), toast = useToast(), { busy, run } = useBusy(), { data: r } = useLoad(() => api.records()), [open, setOpen] = useState<Dialog>(null), box = useRef<HTMLElement>(null)
  useEffect(() => { if (r && state.guard) box.current?.scrollIntoView({ block: 'center' }) }, [!!r])
  if (!r) return null
  const now = localToday(), y = Number(now.slice(0, 4)), name = (m: string) => periodName(t, locale, m), c = r.check, b = r.backup, p = r.procedure, last = p.versions[0], best = [b.last, b.cloud?.last].filter((x): x is string => !!x).sort().at(-1)
  // Spätestens am Ende des Folgemonats sollte ein Monat abgeschlossen sein.
  const due = r.open.filter((m) => plus(m, 2) <= now.slice(0, 7)), fresh = !!best && Date.now() - Date.parse(best) < 3 * 86_400_000, daily = !!b.dir || !!b.cloud
  const row = (icon: LucideIcon, title: Key, text: ReactNode, tone: 'good' | 'warn' | 'bad' | '', action: ReactNode) => { const Icon = tone === 'warn' || tone === 'bad' ? TriangleAlert : icon; return <div className={tone}><Icon size={19} aria-hidden /><div><b>{t(title)}</b><p>{text}</p></div>{action}</div> }
  return <section className="set" ref={box}><header><h2>{t('rc_t')}</h2><p>{t('rc_b')}</p></header><div>
    {state.guard && state.guard.kind !== 'broken' && <div className="note warn"><TriangleAlert size={17} aria-hidden /><span>{t(`gd_${state.guard.kind}`, { d: day(state.guard.at) })}
      <span className="actions">{state.guard.kind === 'older' && <button type="button" className="link" onClick={() => go({ page: 'settings', tab: 'backup' })}>{t('bk_restore')}</button>}<button type="button" className="link" onClick={() => void run(() => api.guardOk(state.guard!.kind as 'older' | 'clock'))}>{t(state.guard.kind === 'older' ? 'gd_meant' : 'gd_right')}</button></span></span></div>}
    <div className="duty">
      {row(ShieldCheck, 'rc_check', !c ? t('rc_check_never') : c.ok ? t('rc_check_ok', { d: day(c.at), n: c.documents }) : t('rc_check_bad', { d: day(c.at), p: c.problems.slice(0, 6).join(', ') }), !c ? '' : c.ok ? 'good' : 'bad', <Button small busy={busy} onClick={() => void run(async () => { const x = await api.verify(); if (x.ok) toast.ok(t('rc_check_ok', { d: day(x.at), n: x.documents })) })}>{t('rc_check_go')}</Button>)}
      {row(HardDriveDownload, 'rc_backup', !best ? t('bk_never') : t(daily ? 'rc_backup_daily' : 'rc_backup_hand', { d: day(best) }), daily && fresh ? 'good' : 'warn', <Button call="backup" small onClick={() => go({ page: 'settings', tab: 'backup' })}>{t(daily ? 'cl_n_go' : 'rc_setup')}</Button>)}
      {row(FileText, 'rc_proc', !last ? t('rc_proc_none') : p.changed.length ? t('rc_proc_old', { n: last.id, x: p.changed.map((a) => t(`rc_a_${a}`)).join(', ') }) : t('rc_proc_ok', { n: last.id, d: day(last.at) }), !last || p.changed.length ? 'warn' : 'good', (last || may('procedureSave')) && <Button small onClick={() => setOpen('procedure')}>{t(!last ? 'rc_make' : p.changed.length ? 'rc_new' : 'cl_n_go')}</Button>)}
      {row(CalendarCheck, 'rc_months', r.open.length ? (r.open.length > 2 ? t('rc_months_since', { m: name(r.open[0]), n: r.open.length }) : t('rc_months_open', { x: r.open.map(name).join(', ') })) : r.closed ? t('rc_months_done', { m: name(r.closed) }) : t('rc_months_none'), due.length ? 'warn' : r.open.length || !r.closed ? '' : 'good', r.open.length > 0 && <Button call="monthClose" small onClick={() => setOpen('month')}>{t('rc_close')}</Button>)}
    </div>
    <p className="muted">{t('rc_keep', { y, a: y + LEGAL.retentionYears, b: y + LEGAL.bookYears })}</p>
    {open === 'month' && <MonthDialog months={r.open} first={due.at(-1)} go={go} onClose={() => setOpen(null)} />}
    {open === 'procedure' && <ProcedureDialog p={p} onClose={() => setOpen(null)} />}
  </div></section>
}

/** Schließt alles bis zu einem Monat ab. Was vorher noch fehlt, steht mit einem Weg dorthin da. */
export function MonthDialog({ months, first, go, onClose }: { months: string[]; first?: string; go: Go; onClose: () => void }) {
  const { t, locale } = useT(), toast = useToast(), { busy, run } = useBusy(), [m, setM] = useState(first ?? months.at(-1)!), { data: i } = useLoad(() => api.monthInfo(m), [m]), name = periodName(t, locale, m)
  const to = (label: string, page: Parameters<Go>[0]) => <li key={label}>{label} <button type="button" className="link" onClick={() => { onClose(); go(page) }}>{t('open_do')}</button></li>
  const list = i && i.month === m ? [i.drafts > 0 && to(t('mc_drafts', { n: i.drafts }), { page: 'docs' }), i.bankOpen > 0 && to(t('mc_bank', { n: i.bankOpen }), { page: 'bank' }), i.noFile > 0 && to(t('mc_nofile', { n: i.noFile }), { page: 'expenses', tab: 'nofile' }), i.vat && to(t('mc_vat', { p: periodName(t, locale, i.vat) }), { page: 'vat' })].filter(Boolean) : null
  return <Modal title={t('mc_t')} onClose={onClose} footer={<><Button onClick={onClose}>{t('cancel')}</Button><Button kind="primary" busy={busy} disabled={!list} onClick={() => void run(async () => { await api.monthClose(m); toast.ok(t('rc_months_done', { m: name })); onClose() })}>{t('mc_go', { m: name })}</Button></>}>
    {months.length > 1 && <Field label={t('mc_until')}>{(id) => <Select id={id} value={m} onChange={setM} options={[...months].reverse().map((x) => ({ value: x, label: periodName(t, locale, x) }))} />}</Field>}
    {list && (list.length ? <div className="note warn"><TriangleAlert size={17} aria-hidden /><div><b>{t('mc_open')}</b><ul className="hints">{list}</ul></div></div> : <div className="note good"><CalendarCheck size={17} aria-hidden /><span>{t('mc_clear')}</span></div>)}
    <p className="muted">{t('mc_note')}</p>
  </Modal>
}

/** Fragt nur, was das Programm nicht selbst weiß. */
function ProcedureDialog({ p, onClose }: { p: ProcedureState; onClose: () => void }) {
  const { t } = useT(), toast = useToast(), { busy, run } = useBusy(), last = p.versions[0], [edit, setEdit] = useState(!last || p.changed.length > 0), [a, setA] = useState<ProcedureAnswers>(p.answers), [show, setShow] = useState<Uint8Array>(), u = (x: Partial<ProcedureAnswers>) => setA({ ...a, ...x }), next = (last?.id ?? 0) + 1
  const { data: old } = useLoad(() => (last && !edit ? api.procedureBytes(last.id) : Promise.resolve(undefined)), [last?.id, edit])
  const save = (id: number) => void run(async () => { const f = await api.procedureFile(id); if (f) toast.ok(t('file_saved', { p: f })) })
  if (show) return <Modal wide title={`${t('rc_proc')}, ${t('pd_preview')}`} onClose={() => setShow(undefined)} footer={<Button onClick={() => setShow(undefined)}>{t('back')}</Button>}><PdfView bytes={show} className="pdf" /></Modal>
  if (!edit && last) return <Modal wide title={`${t('rc_proc')}, ${t('rc_proc_ok', { n: last.id, d: day(last.at) })}`} onClose={onClose} footer={<><Button icon={FileDown} busy={busy} onClick={() => save(last.id)}>{t('pf_pdf')}</Button><Button call="procedureSave" kind="primary" onClick={() => setEdit(true)}>{t('rc_new')}</Button></>}>
    <PdfView bytes={old} className="pdf" />
    {p.versions.length > 1 && <div><b>{t('pd_versions')}</b><ul className="hints">{p.versions.slice(1).map((v) => <li key={v.id}><button type="button" className="link" onClick={() => save(v.id)}>{t('rc_proc_ok', { n: v.id, d: day(v.at) })}</button></li>)}</ul></div>}
  </Modal>
  const guard = (g: 'password' | 'disk') => <button key={g} type="button" aria-pressed={a.guard.includes(g)} className={cx('chip', a.guard.includes(g) && 'on')} onClick={() => u({ guard: a.guard.includes(g) ? a.guard.filter((x) => x !== g) : [...a.guard, g] })}>{t(`pd_${g}`)}</button>
  return <Modal title={t('rc_proc')} onClose={onClose} footer={<><Button busy={busy} disabled={!a.responsible.trim()} onClick={() => void run(async () => setShow(await api.procedurePreview(a)))}>{t('pd_preview')}</Button><Button kind="primary" busy={busy} disabled={!a.responsible.trim()} onClick={() => void run(async () => { await api.procedureSave(a); toast.ok(t('pd_saved', { n: next })); onClose() })}>{t('pd_save', { n: next })}</Button></>}>
    <p className="muted">{t('pd_b')}</p>
    <div className="grid g2">
      <Field label={t('pd_resp')}>{(id) => <Text id={id} value={a.responsible} onChange={(responsible) => u({ responsible })} />}</Field>
      <Field label={t('pd_advisor')} optional>{(id) => <Text id={id} value={a.advisor} onChange={(advisor) => u({ advisor })} />}</Field>
    </div>
    {!p.server && <Field label={t('pd_access')} optional>{(id) => <Text id={id} value={a.access} onChange={(access) => u({ access })} />}</Field>}
    <Field label={t('pd_guard')}>{() => <div className="checks">{!p.server && guard('password')}{guard('disk')}</div>}</Field>
    <Field label={t('pd_rhythm')}>{() => <Segmented<ProcedureAnswers['rhythm']> label={t('pd_rhythm')} value={a.rhythm} onChange={(rhythm) => u({ rhythm })} options={[{ value: 'day', label: t('pd_day') }, { value: 'week', label: t('pd_week') }]} />}</Field>
    <Field label={t('pd_paper')} hint={a.paper === 'scan' ? t('pd_scan_h') : undefined}>{(id) => <Select<ProcedureAnswers['paper']> id={id} value={a.paper} onChange={(paper) => u({ paper })} options={(['keep', 'scan', 'none'] as const).map((v) => ({ value: v, label: t(`pd_p_${v}`) }))} />}</Field>
    <Field label={t('pd_copy')} hint={p.cloud ? t('pd_copy_cloud') : undefined} optional>{(id) => <Text id={id} value={a.copy} placeholder={t('pd_copy_ph')} onChange={(copy) => u({ copy })} />}</Field>
    <details className="more" open={!!a.more}><summary>{t('pd_more')}</summary><div><Field label={t('pd_more_l')}>{(id) => <Area id={id} rows={4} value={a.more} onChange={(more) => u({ more })} />}</Field></div></details>
    <p className="muted">{t('pd_note')}</p>
  </Modal>
}
