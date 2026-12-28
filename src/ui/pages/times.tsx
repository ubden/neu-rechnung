import { useEffect, useMemo, useRef, useState } from 'react'
import { CircleStop, ClockPlus, Copy, FileCheck2, FileDown, FileSpreadsheet, FileText, Play, Printer, Trash2 } from 'lucide-react'
import type { AppState, ProductRow, TimeCustomer, TimeInput, TimeRow, Timer, TimesState } from '../../service/types.ts'
import { addDays, dec, localToday, m2, r2 } from '../../core/calc.ts'
import { clock, hm, parseTime, TIME_GROUPS, TIME_STEPS, timeText, type TimeGroup } from '../../core/worktime.ts'
import { unitLabel } from '../../core/units.ts'
import { api, CallError, direct } from '../api.ts'
import { Button, Combo, cx, DateInput, Empty, Field, fmtDate, fmtEur, fmtNum, IconButton, Menu, Modal, Num, Page, Segmented, Select, Switch, Text, useBusy, useDebounced, useLoad, useToast, type Option } from '../ui.tsx'
import { useMay } from '../may.ts'
import { usePrint } from '../print.tsx'
import { useT } from '../i18n/index.ts'
import type { Go } from '../app.tsx'
import { held, laterTime, mark } from '../later.ts'
import { ContactDialog } from './masterdata.tsx'
import { LaterList } from './offline.tsx'

type Draft = { contactId: number | null; customer: string; project: string; activity: string; productId: number | null; note: string; person: string; /** leer: Vorschlag */ rate: string; billable: boolean; date: string; time: string }
const keyOf = (x: { contactId?: number | null; customer: string }) => (x.contactId ? String(x.contactId) : `~${x.customer.trim().toLocaleLowerCase('de')}`)
const known = (r?: string) => (r && dec(r).gt(0) ? r : undefined)
/** Der Satz, der zuletzt galt: erst für diesen Kunden, dann laut Artikel, dann für diese Tätigkeit, sonst der letzte überhaupt */
const rateOf = (s: TimesState | undefined, products: ProductRow[], d: Draft): string => {
  const name = d.activity.trim(), mine = s?.activities ?? []
  return known(mine.find((a) => a.key === keyOf(d) && a.activity === name)?.rate) ?? known(products.find((p) => p.name === name && p.unit === 'HUR')?.price) ?? known(mine.find((a) => a.activity === name)?.rate) ?? known(mine[0]?.rate) ?? ''
}
const empty = (): Draft => ({ contactId: null, customer: '', project: '', activity: '', productId: null, note: '', person: '', rate: '', billable: true, date: localToday(), time: '' })
const inputOf = (d: Draft, rate: string): Omit<TimeInput, 'minutes'> => ({ contactId: d.contactId, customer: d.customer, project: d.project, activity: d.activity, productId: d.productId, note: d.note, person: d.person, rate: d.rate || rate || '0', billable: d.billable, date: d.date })

interface Parts { d: Draft; put: (x: Partial<Draft>) => void; s?: TimesState; products: ProductRow[]; rate: string }
function useParts(s: TimesState | undefined, products: ProductRow[], first: Draft): Parts & { set: (d: Draft) => void } {
  const [d, set] = useState(first)
  return { d, set, put: (x) => set((o) => ({ ...o, ...x })), s, products, rate: rateOf(s, products, d) }
}
function CustomerField({ d, put, s, id }: Parts & { id: string }) {
  const { t } = useT(), may = useMay(), { data: contacts } = useLoad(() => api.contacts()), [fresh, setFresh] = useState<string | null>(null)
  // Mit dem Kunden kommen die Tätigkeit und das Projekt, die dort zuletzt dran waren.
  const pick = (contactId: number | null, customer: string) => { const k = keyOf({ contactId, customer }), a = s?.activities.find((x) => x.key === k); put({ contactId, customer, rate: '', project: s?.projects.find((x) => x.key === k)?.project ?? '', ...(a ? { activity: a.activity, productId: a.productId } : {}) }) }
  return <><Combo id={id} value={d.customer} placeholder={t('ed_find_customer')} onText={(customer) => put({ customer, contactId: null })} options={(contacts ?? []).map((c) => ({ key: String(c.id), label: c.name, sub: c.city, item: c }))} onPick={(c) => pick(c.id, c.name)} onCreate={may('contactSave') ? setFresh : undefined} />
    {fresh !== null && <ContactDialog compact initial={{ name: fresh }} onClose={() => setFresh(null)} onSaved={(c) => { setFresh(null); pick(c.id, c.name) }} />}</>
}
function ActivityField({ d, put, s, products, id }: Parts & { id: string }) {
  const { t, lang } = useT(), k = keyOf(d), seen = new Set<string>(), options: Option<{ activity: string; productId: number | null }>[] = []
  const add = (activity: string, productId: number | null, rate: string) => { if (!activity || seen.has(activity)) return; seen.add(activity); options.push({ key: activity, label: activity, right: known(rate) && `${fmtEur(rate)} / ${unitLabel('HUR', lang)}`, item: { activity, productId } }) }
  for (const a of [...(s?.activities ?? [])].sort((a, b) => Number(b.key === k) - Number(a.key === k))) add(a.activity, a.productId, a.rate)
  for (const p of products) if (p.unit === 'HUR') add(p.name, p.id, p.price)
  return <Combo id={id} value={d.activity} placeholder={t('tm_activity_ph')} options={options} onText={(activity) => put({ activity, productId: null, rate: '' })} onPick={(x) => put({ ...x, rate: '' })} />
}
function TimeField({ d, put, id, inputRef }: Pick<Parts, 'd' | 'put'> & { id: string; inputRef?: React.RefObject<HTMLInputElement | null> }) { const { t } = useT(); return <input ref={inputRef} id={id} type="text" autoComplete="off" className={cx('input', d.time.trim() && !parseTime(d.time) && 'bad')} placeholder={t('tm_time_ph')} value={d.time} onChange={(e) => put({ time: e.target.value })} /> }
const spanHint = (t: ReturnType<typeof useT>['t'], raw: string): string => { const x = parseTime(raw); return x ? `= ${t('tm_h', { n: hm(x.minutes) })}` : '' }
function RateField({ d, put, rate, id }: Parts & { id: string }) { return <Num id={id} data-rate min={2} max={2} value={d.rate || rate} onChange={(v) => put({ rate: v })} /> }
function MoreFields(p: Parts & { rate: string; showRate: boolean }) {
  const { t } = useT(), whole = useMay()('times', true), { d, put, s } = p, k = keyOf(d), projects = [...new Set([...(s?.projects ?? [])].sort((a, b) => Number(b.key === k) - Number(a.key === k)).map((x) => x.project))]
  return <><Field label={t('tm_project')} optional>{(id) => <Combo id={id} value={d.project} onText={(project) => put({ project })} options={projects.map((x) => ({ key: x, label: x, item: x }))} onPick={(project) => put({ project })} />}</Field>
    <Field label={t('tm_note')} optional className="span2 tm-note">{(id) => <Text id={id} value={d.note} placeholder={t('tm_note_ph')} onChange={(note) => put({ note })} />}</Field>
    {whole && <Field label={t('tm_person')} optional>{(id) => <Combo id={id} value={d.person} onText={(person) => put({ person })} options={(s?.persons ?? []).map((x) => ({ key: x, label: x, item: x }))} onPick={(person) => put({ person })} />}</Field>}
    {whole && p.showRate && <Field label={t('tm_rate')} className="tm-rate">{(id) => <RateField {...p} id={id} />}</Field>}
    <div className="span2 tm-free"><Switch checked={!d.billable} onChange={(v) => put({ billable: !v })} label={t('tm_free')} /></div></>
}

export function TimesPage({ state, go, id }: { state: AppState; go: Go; id?: number }) {
  const { t, locale } = useT(), may = useMay(), whole = may('times', true), toast = useToast(), { busy, run } = useBusy(), [show, setShow] = useState<'open' | 'billed' | 'all'>('all'), [q, setQ] = useState(''), slow = useDebounced(q, 200), [limit, setLimit] = useState(200)
  const { data: s } = useLoad(() => api.times({ show, q: slow, limit }), [show, slow, limit]), { data: products } = useLoad(() => api.products()), [bill, setBill] = useState<string | null>(null), [edit, setEdit] = useState<TimeRow | null>(null)
  const p = useParts(s, products ?? [], empty()), { d, put } = p, ready = useRef(false), timeRef = useRef<HTMLInputElement>(null), [more, setMore] = useState(false), [ask, setAsk] = useState(false)
  // Beim Öffnen steht schon da, woran zuletzt gearbeitet wurde.
  useEffect(() => { if (!s || ready.current) return; ready.current = true; if (s.last) p.set({ ...empty(), contactId: s.last.contactId, customer: s.last.customer, activity: s.last.activity, productId: s.last.productId, project: s.last.project, person: s.last.person }); if (s.last) timeRef.current?.focus() }, [s])
  useEffect(() => { if (id !== undefined && s) void api.times({ show: 'all', limit: 100000 }).then((x) => setEdit(x.rows.find((r) => r.id === id) ?? null)) }, [id, !!s])
  const span = parseTime(d.time), noRate = whole && d.billable && !!d.activity.trim() && !known(p.rate)
  useEffect(() => { if (noRate) setAsk(true) }, [noRate])
  const reset = () => { put({ time: '', note: '', rate: '', date: d.date }); setAsk(false); timeRef.current?.focus() }
  const asked = useRef(false), add = () => run(async () => {
    if (!span) { timeRef.current?.focus(); return }
    // Fehlt der Satz noch, geht der Zeiger einmal dorthin. Ein zweites Enter trägt trotzdem ein.
    const f = document.querySelector<HTMLInputElement>('.tm-new [data-rate]')
    if (noRate && f && !asked.current) { asked.current = true; f.focus(); return }
    asked.current = false; const x: TimeInput = { ...inputOf(d, p.rate), minutes: span.minutes, start: span.start ?? null, end: span.end ?? null, pause: span.pause ?? 0, once: mark() }
    try { await direct('timeSave', x) } catch (e) { if (!held(e)) throw e; if (x.billable && !x.customer?.trim()) throw new CallError({ code: 'time_customer' }); await laterTime(x); toast.ok(t('lt_kept')); reset(); return }
    toast.ok(t('tm_added', { n: hm(span.minutes), c: d.customer || d.activity || t('tm_free') })); reset()
  })
  const start = (x: Omit<TimeInput, 'minutes'>) => run(async () => { const r = await api.timerStart(x as Partial<Timer>); if (r.stopped) toast.ok(t('tm_switched', { n: hm(r.stopped.minutes) })); put({ time: '', note: '' }) })
  const days = useMemo(() => { const m = new Map<string, TimeRow[]>(); for (const r of s?.rows ?? []) { const l = m.get(r.date); if (l) l.push(r); else m.set(r.date, [r]) } return [...m] }, [s])
  const year = new Date().getFullYear(), csv = (y: number) => void run(async () => { const f = await api.timesExport(`${y}-01-01`, `${y}-12-31`); if (f) toast.ok(t('file_saved', { p: f })); else if (f === null) toast.fail(t('tm_csv_none', { n: y })) })
  const close = () => { setEdit(null); if (id !== undefined) go({ page: 'time' }) }
  return <Page title={t('nav_time')} actions={s && !s.empty && <><Menu kind="ghost" label={t('more')} items={[year, year - 1].map((y) => ({ label: t('tm_csv', { n: y }), icon: FileSpreadsheet, call: 'timesExport' as const, onClick: () => csv(y) }))} /><Button call="timeBill" kind={s.customers.length ? 'primary' : 'plain'} icon={FileCheck2} disabled={!s.customers.length} onClick={() => setBill('')}>{t('tm_bill')}</Button></>}>
    <LaterList />
    {state.timer && <Running timer={state.timer} />}
    <form className="card tm-new" onSubmit={(e) => { e.preventDefault(); void add() }}>
      <div className={cx('tm-row', ask && 'rate')}>
        <Field label={t('partner')}>{(i) => <CustomerField {...p} id={i} />}</Field>
        <Field label={t('tm_activity')}>{(i) => <ActivityField {...p} id={i} />}</Field>
        <Field label={t('tm_time')} hint={spanHint(t, d.time)}>{(i) => <TimeField d={d} put={put} id={i} inputRef={timeRef} />}</Field>
        <Field label={t('date')}>{(i) => <DateInput id={i} value={d.date} onChange={(date) => put({ date })} />}</Field>
        {ask && <Field label={t('tm_rate_s')}>{(i) => <RateField {...p} id={i} />}</Field>}
        <div className="tm-go"><Button type="submit" kind="primary" icon={ClockPlus} busy={busy} disabled={!span}>{t('tm_add')}</Button><Button icon={Play} disabled={busy || !!d.time.trim()} title={t('tm_start_h')} onClick={() => void start(inputOf(d, p.rate))}>{t('tm_start')}</Button></div>
      </div>
      {more ? <div className="grid g3"><MoreFields {...p} showRate={!ask} /></div> : <div className="tm-hint">{d.project && <span>{t('tm_project')}: <b>{d.project}</b></span>}<button type="button" className="link" onClick={() => setMore(true)}>{t('tm_more')}</button></div>}
    </form>
    {s && (s.empty ? <Empty icon={ClockPlus} title={t('tm_empty_t')} body={t('tm_empty_b')} /> : <>
      <div className="stats three"><div className="stat"><span>{t('tm_today')}</span><b>{hm(s.today)}</b></div><div className="stat"><span>{t('tm_week')}</span><b>{hm(s.week)}</b></div><button type="button" className="stat" onClick={() => setShow('open')}><span>{t('tm_open')}</span><b>{hm(s.openMinutes)}</b>{whole && <span>{fmtEur(s.openNet)}</span>}</button></div>
      <div className="toolbar"><Text type="search" className="search" placeholder={t('search')} aria-label={t('search')} value={q} onChange={setQ} /><Segmented label={t('nav_time')} value={show} onChange={setShow} options={[{ value: 'all', label: t('all') }, { value: 'open', label: t('tm_f_open') }, { value: 'billed', label: t('tm_f_billed') }]} /></div>
      <div className="table-wrap"><table className="table tm-table"><tbody>{days.map(([day, l]) => <DayRows key={day} day={day} rows={l} locale={locale} onEdit={setEdit} whole={whole} onDoc={(doc) => { if (may('doc')) go({ page: 'doc', id: doc }) }} onStart={(r) => void start({ ...r, rate: r.rate })} onCopy={(r) => { p.set({ contactId: r.contactId, customer: r.customer, project: r.project, activity: r.activity, productId: r.productId, note: r.note, person: r.person, rate: known(r.rate) ?? '', billable: r.billable, date: localToday(), time: timeText(r) }); timeRef.current?.focus() }} />)}{!s.rows.length && <tr><td className="muted">{t(q ? 'no_match' : 'tm_none')}</td></tr>}</tbody></table></div>
      {s.more && <div><Button onClick={() => setLimit(limit + 400)}>{t('tm_load')}</Button></div>}
    </>)}
    {edit && s && <EditDialog key={edit.id} r={edit} s={s} products={products ?? []} go={go} onClose={close} />}
    {bill !== null && s && <BillDialog first={bill} customers={s.customers} state={state} go={go} onClose={() => setBill(null)} />}
  </Page>
}
const net = (r: { minutes: number; rate: string }) => m2(r2(dec(r.minutes).div(60).times(dec(r.rate))))
function DayRows({ day, rows, locale, whole, onEdit, onDoc, onStart, onCopy }: { day: string; rows: TimeRow[]; locale: string; /** Beträge zeigen */ whole: boolean; onEdit: (r: TimeRow) => void; onDoc: (id: number) => void; onStart: (r: TimeRow) => void; onCopy: (r: TimeRow) => void }) {
  const { t } = useT(), today = localToday(), date = new Date(`${day}T12:00:00`).toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long', ...(day.slice(0, 4) === today.slice(0, 4) ? {} : { year: 'numeric' }) })
  return <><tr className="day"><th colSpan={2} scope="rowgroup">{day === today ? `${t('tm_today')}, ${date}` : day === addDays(today, -1) ? `${t('tm_yesterday')}, ${date}` : date}</th><th className="num">{hm(rows.reduce((n, r) => n + r.minutes, 0))}</th><th colSpan={3} /></tr>
    {rows.map((r) => <tr key={r.id} className="go" tabIndex={0} onClick={() => onEdit(r)} onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) onEdit(r) }}>
      <td><b>{r.customer || t('tm_free')}</b><small>{[r.activity, r.project, r.note, r.person].filter(Boolean).join(', ')}</small></td>
      <td className="tight muted">{r.start && r.end && `${r.start} – ${r.end}`}</td><td className="num tight"><b>{hm(r.minutes)}</b></td><td className="num tight muted">{whole && r.billable ? fmtEur(net(r)) : ''}</td>
      <td className="tight">{r.state !== 'open' ? <button type="button" className={cx('badge', r.state === 'billed' ? 'good' : 'dim', 'tap')} onClick={(e) => { e.stopPropagation(); onDoc(r.docId!) }}>{r.number ?? t('st_draft')}</button> : !r.billable && r.customer ? <span className="badge dim">{t('tm_free')}</span> : null}</td>
      <td className="tight"><div className="row-actions"><IconButton icon={Play} label={t('tm_again')} onClick={(e) => { e.stopPropagation(); onStart(r) }} /><IconButton icon={Copy} label={t('tm_copy')} onClick={(e) => { e.stopPropagation(); onCopy(r) }} /></div></td></tr>)}</>
}
function EditDialog({ r, s, products, go, onClose }: { r: TimeRow; s: TimesState; products: ProductRow[]; go: Go; onClose: () => void }) {
  const { t } = useT(), { busy, run } = useBusy(), p = useParts(s, products, { contactId: r.contactId, customer: r.customer, project: r.project, activity: r.activity, productId: r.productId, note: r.note, person: r.person, rate: r.rate, billable: r.billable, date: r.date, time: timeText(r) }), { d, put } = p, span = parseTime(d.time)
  if (r.state === 'billed') return <Modal title={r.customer} onClose={onClose} footer={<><Button onClick={onClose}>{t('close')}</Button><Button call="doc" kind="primary" icon={FileText} onClick={() => go({ page: 'doc', id: r.docId! })}>{r.number}</Button></>}>
    <dl className="dl"><dt>{t('tm_activity')}</dt><dd>{r.activity || t('tm_default')}</dd><dt>{t('date')}</dt><dd>{fmtDate(r.date)}</dd><dt>{t('tm_time')}</dt><dd>{r.start && `${timeText(r)}, `}{t('tm_h', { n: hm(r.minutes) })}</dd>{r.project && <><dt>{t('tm_project')}</dt><dd>{r.project}</dd></>}{r.note && <><dt>{t('tm_note')}</dt><dd>{r.note}</dd></>}{r.person && <><dt>{t('tm_person')}</dt><dd>{r.person}</dd></>}</dl>
    <p className="muted">{t('tm_locked', { d: r.number! })}</p></Modal>
  return <Modal title={t('tm_edit')} onClose={onClose} footer={<><Button className="left danger" kind="ghost" icon={Trash2} busy={busy} onClick={() => void run(async () => { await api.timeDelete(r.id); onClose() })}>{t('delete')}</Button><Button onClick={onClose}>{t('cancel')}</Button><Button kind="primary" busy={busy} disabled={!span} onClick={() => void run(async () => { await api.timeSave({ ...inputOf(d, p.rate), id: r.id, minutes: span!.minutes, start: span!.start ?? null, end: span!.end ?? null, pause: span!.pause ?? 0 }); onClose() })}>{t('save')}</Button></>}>
    <div className="grid g2 tm-edit"><Field label={t('tm_time')} hint={spanHint(t, d.time)}>{(i) => <TimeField d={d} put={put} id={i} />}</Field><Field label={t('date')}>{(i) => <DateInput id={i} value={d.date} onChange={(date) => put({ date })} />}</Field><Field label={t('partner')}>{(i) => <CustomerField {...p} id={i} />}</Field><Field label={t('tm_activity')}>{(i) => <ActivityField {...p} id={i} />}</Field><MoreFields {...p} showRate /></div>
    {r.state === 'draft' && <p className="note">{t('tm_in_draft')}</p>}
  </Modal>
}

/** Zeiten auswählen, zusammenfassen und als Rechnungsentwurf öffnen. Mit `docId` landen sie in diesem Entwurf. */
export function BillDialog({ first, customers = [], state, go, docId, onClose, onDone }: { first: string; customers?: TimeCustomer[]; state: AppState; go: Go; docId?: number; onClose: () => void; onDone?: () => void }) {
  const { t, lang } = useT(), toast = useToast(), { busy, run } = useBusy(), printer = usePrint(state.prefs.printers.documents), [key, setKey] = useState(first || (customers.length === 1 ? customers[0].key : ''))
  const { data } = useLoad(() => (key ? api.times({ show: 'open', key, limit: 100000 }) : Promise.resolve(undefined)), [key]), list = useMemo(() => (data?.rows ?? []).filter((r) => r.state === 'open' && r.billable).reverse(), [data]), [off, setOff] = useState<Set<number>>(new Set())
  const w = state.prefs.work, [group, setGroup] = useState<TimeGroup>(w.group), [step, setStep] = useState(w.step), [sheet, setSheet] = useState(w.sheet), ids = list.filter((r) => !off.has(r.id)).map((r) => r.id), month = `${localToday().slice(0, 7)}-01`, old = list.filter((r) => r.date < month)
  const { data: view } = useLoad(() => (ids.length ? api.timePreview({ ids, group, step, sheet }) : Promise.resolve(undefined)), [ids.join(), group, step], true)
  const go2 = () => run(async () => { const id = await api.timeBill({ ids, group, step, sheet, docId }); onClose(); if (onDone) onDone(); else go({ page: 'doc', id }) })
  const sheetOf = { key, ids }
  if (!key) return <Modal title={t('tm_bill')} onClose={onClose}><p>{t('tm_bill_who')}</p><div className="picks">{customers.map((c) => <button key={c.key} type="button" onClick={() => setKey(c.key)}><b>{c.customer}</b><span className="num">{t('tm_h', { n: hm(c.minutes) })}, {fmtEur(c.net)}</span></button>)}</div></Modal>
  return <><Modal wide title={t('tm_bill_t', { n: list[0]?.customer ?? '' })} onClose={onClose} footer={<><span className="left"><Menu kind="ghost" icon={FileText} label={t('tm_sheet')} items={[{ label: t('act_print'), icon: Printer, disabled: !ids.length, onClick: () => void printer.print((name) => api.timeSheetPrint(sheetOf, name)) }, { label: t('act_pdf'), icon: FileDown, disabled: !ids.length, onClick: () => void run(async () => { const f = await api.timeSheetSave(sheetOf); if (f) toast.ok(t('file_saved', { p: f })) }) }]} /></span><Button onClick={onClose}>{t('cancel')}</Button><Button kind="primary" busy={busy} disabled={!ids.length} onClick={() => void go2()}>{t(docId ? 'tm_take' : 'tm_bill_go')}</Button></>}>
    <div className="tm-bill">
      <div className="stack">
        <div className="checks"><button type="button" className={cx('chip', !off.size && 'on')} onClick={() => setOff(new Set())}>{t('tm_all')}</button>{!!old.length && old.length < list.length && <button type="button" className={cx('chip', off.size === list.length - old.length && list.every((r) => off.has(r.id) === (r.date >= month)) && 'on')} onClick={() => setOff(new Set(list.filter((r) => r.date >= month).map((r) => r.id)))}>{t('tm_until', { d: fmtDate(addDays(month, -1)) })}</button>}</div>
        <div className="picks">{list.map((r) => <label key={r.id} className="pick"><input type="checkbox" checked={!off.has(r.id)} onChange={(e) => { const x = new Set(off); if (e.target.checked) x.delete(r.id); else x.add(r.id); setOff(x) }} /><span><b>{fmtDate(r.date)}</b>, {r.activity || t('tm_default')}{(r.project || r.note) && <small>{[r.project, r.note].filter(Boolean).join(', ')}</small>}</span><span className="num">{hm(r.minutes)}</span></label>)}</div>
      </div>
      <div className="stack">
        <Field label={t('tm_group')}>{() => <Segmented label={t('tm_group')} value={group} onChange={setGroup} options={TIME_GROUPS.map((v) => ({ value: v, label: t(`tg_${v}`) }))} />}</Field>
        <Field label={t('tm_step')}>{(i) => <Select id={i} value={String(step)} onChange={(v) => setStep(Number(v))} options={TIME_STEPS.map((v) => ({ value: String(v), label: v ? t('tm_step_n', { n: v }) : t('tm_step_0') }))} />}</Field>
        <Switch checked={sheet} onChange={setSheet} label={t('tm_attach')} hint={t('tm_attach_h')} />
        {view && <div className="tm-view"><h3>{t('tm_preview')}</h3><div className="rows">{view.lines.map((l) => <div key={l.id}><span>{fmtNum(l.qty)} {unitLabel(l.unit, lang)} {l.name}{group !== 'activity' && l.periodStart && <small className="muted">{fmtDate(l.periodStart)}</small>}</span><span className="num">{fmtEur(m2(r2(dec(l.qty).times(dec(l.unitPrice)))))}</span></div>)}</div><div className="ed-total"><span className="muted">{t('net')}</span><b className="num">{fmtEur(view.net)}</b></div>{view.lines.some((l) => !known(l.unitPrice)) && <p className="msg warn">{t('tm_no_rate')}</p>}</div>}
      </div>
    </div>
  </Modal>{printer.dialog}</>
}

const useNow = () => { const [now, set] = useState(() => Date.now()); useEffect(() => { const h = setInterval(() => set(Date.now()), 1000); return () => clearInterval(h) }, []); return now }
const ticking = (at: string, now: number) => { const x = Math.max(0, Math.floor((now - Date.parse(at)) / 1000)); return `${hm(Math.floor(x / 60))}:${String(x % 60).padStart(2, '0')}` }
/** Hält an und sagt, was eingetragen wurde. Eine wohl vergessene Messung öffnet sich gleich zum Berichtigen. */
function useStop() {
  const { t } = useT(), toast = useToast(), { busy, run } = useBusy()
  return { busy, stop: () => run(async () => { const r = await api.timerStop(); if (!r) toast.ok(t('tm_short')); else if (r.long) { toast.fail(t('tm_long', { n: hm(r.minutes) })); location.hash = `#/time/${r.id}` } else toast.ok(t('tm_stopped', { n: hm(r.minutes) })) }) }
}
function Running({ timer }: { timer: Timer }) {
  const { t } = useT(), now = useNow(), { busy, stop } = useStop(), { run } = useBusy(), [note, setNote] = useState(timer.note), from = new Date(timer.at), since = clock(from.getHours() * 60 + from.getMinutes())
  const move = (v: string) => { const [h, m] = v.split(':').map(Number), at = new Date(timer.at); at.setHours(h, m, 0, 0); if (at.getTime() > Date.now()) at.setDate(at.getDate() - 1); if (v) void run(() => api.timerEdit({ at: at.toISOString() })) }
  return <section className="card tm-run" aria-label={t('tm_running')}><div><b>{timer.customer || t('tm_free')}</b><span className="muted">{[timer.activity || t('tm_default'), timer.project].filter(Boolean).join(', ')}</span></div>
    <Field label={t('tm_since')}>{(i) => <input id={i} type="time" className="input" value={since} onChange={(e) => move(e.target.value)} />}</Field>
    <Field label={t('tm_note')} optional>{(i) => <Text id={i} value={note} placeholder={t('tm_note_ph')} onChange={setNote} onBlur={() => { if (note !== timer.note) void run(() => api.timerEdit({ note })) }} />}</Field>
    <b className="tm-clock" role="timer">{ticking(timer.at, now)}</b><Button kind="primary" icon={CircleStop} busy={busy} onClick={() => void (async () => { if (note !== timer.note) await api.timerEdit({ note }); await stop() })()}>{t('tm_stop')}</Button></section>
}
/** Laufende Zeit in der Seitenleiste, von überall sichtbar */
export function TimerBar({ timer, go }: { timer: Timer; go: Go }) {
  const { t } = useT(), now = useNow(), { busy, stop } = useStop()
  return <div className="timer"><button type="button" onClick={() => go({ page: 'time' })} title={t('nav_time')}><b role="timer">{ticking(timer.at, now)}</b><span>{[timer.customer, timer.activity].filter(Boolean).join(', ') || t('tm_free')}</span></button><IconButton icon={CircleStop} label={t('tm_stop')} disabled={busy} onClick={() => void stop()} /></div>
}
