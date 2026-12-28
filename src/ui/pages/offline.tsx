/** Ohne Verbindung: Belege fotografieren und Zeiten aufschreiben. Beides bleibt auf dem Gerät, bis der Server wieder da ist. */
import { useRef, useState } from 'react'
import { Camera, Clock, ClockPlus, Image, RotateCcw, Send, Trash2, TriangleAlert } from 'lucide-react'
import { localToday } from '../../core/calc.ts'
import { hm, parseTime } from '../../core/worktime.ts'
import { Button, DateInput, Field, fmtDate, IconButton, Text, useBusy, useToast } from '../ui.tsx'
import { isKey, useT } from '../i18n/index.ts'
import type { FileIn } from '../files.ts'
import { again, forget, laterFiles, laterTime, mark, person, small, take, useLater, type Person } from '../later.ts'
import type { Waiting } from '../queue.ts'

export async function filesOf(l: FileList | null): Promise<FileIn[]> { return Promise.all([...(l ?? [])].map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }))) }

/** Was noch auf dem Gerät liegt. Ist alles angekommen, steht hier nichts. */
export function LaterList() {
  const list = useLater(), shared = list.filter((w) => !w.user)
  return <><Items list={shared} title="lt_shared" /><Items list={list.filter((w) => w.user && !w.fault)} title="lt_t" /><Items list={list.filter((w) => w.user && w.fault)} title="lt_bad" /></>
}
function Items({ list, title }: { list: Waiting[]; title: 'lt_shared' | 'lt_t' | 'lt_bad' }) {
  const { t } = useT(), toast = useToast(), { busy, run } = useBusy()
  if (!list.length) return null
  return <section className="later"><h2>{t(title, { n: list.length })}</h2><div className="rows">{list.map((w) => {
    const k = `e_${w.fault ?? ''}`
    return <div key={w.id}><span className="marks">{w.fault ? <TriangleAlert size={16} aria-hidden /> : w.kind === 'time' ? <Clock size={16} aria-hidden /> : <Image size={16} aria-hidden />}<span>{w.kind === 'time' ? `${hm(w.time.minutes)} ${[w.time.customer, w.time.activity].filter(Boolean).join(', ')}` : w.name}<small className="muted block">{w.fault ? (isKey(k) && w.fault !== 'unexpected' ? t(k, { d: '' }) : t('lt_fault')) : [fmtDate(w.at.slice(0, 10)), w.firmName].filter(Boolean).join(', ')}</small></span></span>
      <span className="actions">{w.fault && <IconButton icon={RotateCcw} label={t('lg_retry')} disabled={busy} onClick={() => void run(() => again(w))} />}<IconButton icon={Trash2} label={t('delete')} disabled={busy} onClick={() => void run(() => forget(w.id))} /></span></div>
  })}</div>{title === 'lt_shared' && person()?.receipt && <Button kind="primary" icon={Send} busy={busy} onClick={() => void run(async () => { const n = await take(list); toast.ok(n ? t('lt_sent', { n }) : t('lt_kept')) })}>{t('lt_take')}</Button>}</section>
}
/** `hold`: Während jemand tippt, wechselt die Seite nicht von selbst. */
export function OfflineDesk({ p, retry, hold }: { p: Person; retry: () => void; hold: (on: boolean) => void }) {
  const { t } = useT(), toast = useToast(), { busy, run } = useBusy(), cam = useRef<HTMLInputElement>(null), empty = { customer: '', activity: '', time: '', date: localToday() }, [d, set] = useState(empty), span = parseTime(d.time)
  const put = (x: Partial<typeof d>) => { const n = { ...d, ...x }; set(n); hold(!!(n.customer || n.activity || n.time)) }
  const shot = (l: FileList | null) => run(async () => { const files = await Promise.all((await filesOf(l)).map(small)); if (files.length) { await laterFiles(files); toast.ok(t('lt_kept')) } })
  const add = () => run(async () => {
    if (!span) return
    await laterTime({ customer: d.customer.trim(), activity: d.activity.trim(), billable: !!d.customer.trim(), date: d.date, minutes: span.minutes, start: span.start ?? null, end: span.end ?? null, pause: span.pause ?? 0, once: mark() })
    set({ ...empty, customer: d.customer, activity: d.activity, date: d.date }); hold(false); toast.ok(t('lt_kept'))
  })
  return <div className="stack wide">
    <Button icon={RotateCcw} onClick={() => { hold(false); retry() }}>{t('lg_retry')}</Button>
    {p.receipt && <><div className="bigs one"><button type="button" className="choice" disabled={busy} onClick={() => cam.current?.click()}><Camera size={26} strokeWidth={1.6} aria-hidden /><b>{t('rp_photo')}</b><small>{t('lt_photo_h')}</small></button></div>
      <input ref={cam} type="file" hidden accept="image/*" capture="environment" onChange={(e) => { void shot(e.target.files); e.target.value = '' }} /></>}
    {p.time && <form className="stack" onSubmit={(e) => { e.preventDefault(); void add() }}>
      <h2>{t('nav_time')}</h2>
      <div className="grid g2"><Field label={t('tm_time')} hint={span ? `= ${t('tm_h', { n: hm(span.minutes) })}` : ''}>{(id) => <Text id={id} autoComplete="off" placeholder={t('tm_time_ph')} value={d.time} onChange={(time) => put({ time })} />}</Field><Field label={t('date')}>{(id) => <DateInput id={id} value={d.date} onChange={(date) => date && put({ date })} />}</Field></div>
      <Field label={t('partner')} optional>{(id) => <Text id={id} value={d.customer} onChange={(customer) => put({ customer })} />}</Field>
      <Field label={t('tm_activity')} optional>{(id) => <Text id={id} value={d.activity} onChange={(activity) => put({ activity })} />}</Field>
      <Button type="submit" kind="primary" icon={ClockPlus} busy={busy} disabled={!span}>{t('tm_add')}</Button>
    </form>}
    <LaterList />
  </div>
}
