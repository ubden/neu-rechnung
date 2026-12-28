/** Startseiten für alle, die keine Rechnungen sehen, und der Weg, einen Beleg abzugeben */
import { useRef, useState } from 'react'
import { Camera, CircleCheck, Clock, FileClock, FileOutput, FileText, Landmark, Receipt, Ruler, TriangleAlert, type LucideIcon } from 'lucide-react'
import type { AppState } from '../../service/types.ts'
import type { Me } from '../../service/rights.ts'
import { hm } from '../../core/worktime.ts'
import { api, direct } from '../api.ts'
import type { FileIn } from '../files.ts'
import { held, laterFiles, small } from '../later.ts'
import { useMay } from '../may.ts'
import { Drop, fmtDate, Page, useBusy, useLoad, useToast } from '../ui.tsx'
import { isKey, useT, type Key } from '../i18n/index.ts'
import type { Go, Route } from '../app.tsx'
import { filesOf, LaterList } from './offline.tsx'

function Big({ items, go }: { items: { page: Route['page']; label: Key; sub: string; icon: LucideIcon }[]; go: Go }) {
  const { t } = useT()
  return <div className="bigs">{items.map((i) => <button key={i.page} type="button" className="choice" onClick={() => go({ page: i.page })}><i.icon size={26} strokeWidth={1.6} aria-hidden /><b>{t(i.label)}</b><small>{i.sub}</small></button>)}</div>
}
const useDay = () => { const { locale } = useT(); return new Intl.DateTimeFormat(locale, { dateStyle: 'full' }).format(new Date()) }

export function StaffHome({ state, go }: { state: AppState; go: Go }) {
  const { t } = useT(), may = useMay(), on = state.prefs.modules, time = on.includes('time') && may('times'), { data: s } = useLoad(() => (time ? api.times({ limit: 1 }) : Promise.resolve(undefined)), [time]), day = useDay()
  const items = [
    ...(time ? [{ page: 'time' as const, label: 'nav_time' as const, sub: s ? t('sh_today', { n: hm(s.today), w: hm(s.week) }) : '', icon: Clock }] : []),
    ...(on.includes('measure') && may('measures') ? [{ page: 'measure' as const, label: 'nav_measure' as const, sub: t('sh_measure'), icon: Ruler }] : []),
    ...(may('incomingImport') ? [{ page: 'receipt' as const, label: 'nav_receipt' as const, sub: t('sh_receipt'), icon: Camera }] : []),
  ]
  return <Page title={t('hello_n', { n: state.me?.name.split(' ')[0] ?? '' })} sub={day}><LaterList />{items.length ? <Big items={items} go={go} /> : <p className="muted">{t('sh_none')}</p>}</Page>
}
export function AuditHome({ me, state, go }: { me: Me; state: AppState; go: Go }) {
  const { t } = useT(), on = state.prefs.modules
  return <Page title={t('au_t', { n: state.company?.name ?? '' })} sub={t('au_b', { y: (me.years ?? []).join(', ') || '–', d: me.until ? fmtDate(me.until) : '–' })}>
    <Big go={go} items={[{ page: 'docs', label: 'nav_docs', sub: t('au_docs'), icon: FileText }, ...(on.includes('expenses') ? [{ page: 'expenses' as const, label: 'nav_expenses' as const, sub: t('au_expenses'), icon: Receipt }] : []), ...(on.includes('bank') || on.includes('cashbook') ? [{ page: 'bank' as const, label: 'se_bank' as const, sub: t('au_bank'), icon: Landmark }] : []), { page: 'inbox', label: 'nav_inbox', sub: t('au_inbox'), icon: FileClock }, { page: 'export', label: 'nav_export', sub: t('au_export'), icon: FileOutput }]} />
  </Page>
}

type Done = { name: string; ok: boolean; text: string }
/** Fotografieren oder ablegen, fertig. Prüfen und buchen macht jemand anderes. */
export function ReceiptPage({ full }: { /** Aus dem Teilen-Menü passte nicht alles auf das Gerät. */ full?: boolean }) {
  const { t } = useT(), toast = useToast(), { busy, run } = useBusy(), [list, set] = useState<Done[]>([]), cam = useRef<HTMLInputElement>(null)
  const add = (files: FileIn[]) => void run(async () => {
    const ready = await Promise.all(files.map(small)), r = await direct('incomingImport', ready).catch(async (e: unknown) => { if (!held(e)) throw e; await laterFiles(ready); return null })
    if (!r) { toast.ok(t('lt_kept')); return }
    set((l) => [...r.map((x) => { const k = `e_${x.error ?? ''}`; return { name: x.name, ok: x.status === 'imported', text: x.status === 'imported' ? t('rp_ok') : x.status === 'duplicate' ? t('rp_known') : isKey(k) ? t(k, { d: '' }) : t('e_not_invoice_file') } }), ...l])
    if (r.every((x) => x.status === 'imported')) toast.ok(t('rp_thanks'))
  })
  const shot = async (l: FileList | null) => { if (l?.length) add(await filesOf(l)) }
  return <Page title={t('nav_receipt')} sub={t('rp_b')}>
    <div className="bigs one"><button type="button" className="choice" disabled={busy} onClick={() => cam.current?.click()}><Camera size={26} strokeWidth={1.6} aria-hidden /><b>{t('rp_photo')}</b><small>{t('rp_photo_h')}</small></button></div>
    <input ref={cam} type="file" hidden accept="image/*" capture="environment" onChange={(e) => { void shot(e.target.files); e.target.value = '' }} />
    <Drop compact title={t('rp_drop_t')} body={t('rp_drop_b')} accept=".pdf,.xml,.jpg,.jpeg,.png,.webp,.heic" onFiles={add} />
    {full && <p className="note bad" role="alert"><span>{t('lt_full')}</span></p>}<LaterList />
    {!!list.length && <section><h2>{t('rp_done')}</h2><div className="rows">{list.map((x, i) => <div key={i}><span className="marks">{x.ok ? <CircleCheck size={16} aria-hidden /> : <TriangleAlert size={16} aria-hidden />}{x.name}</span><span className="muted">{x.text}</span></div>)}</div></section>}
  </Page>
}
