import { useMemo, useState } from 'react'
import { Banknote, FileWarning, Landmark, Plus, Receipt } from 'lucide-react'
import type { EntryRow } from '../../service/types.ts'
import { category, entryTitle } from '../../core/categories.ts'
import { localToday } from '../../core/calc.ts'
import { api } from '../api.ts'
import { Badge, Button, Drop, Empty, fmtDate, fmtEur, Page, Segmented, Select, Text, useBusy, useDebounced, useLoad, useToast } from '../ui.tsx'
import { isPdfName, isPhotoName, photo, type FileIn } from '../files.ts'
import { useT } from '../i18n/index.ts'
import { EntryDialog, type EntrySource } from './entry.tsx'

type Filter = 'all' | 'open' | 'nofile'
const lacksFile = (e: EntryRow) => !e.hasFile && !category(e.category).free
/** Belege ablegen, kurz ansehen, speichern. Mehrere Dateien kommen nacheinander dran. */
export function ExpensesPage({ tab }: { tab?: string }) {
  const { t, lang } = useT(), toast = useToast(), { busy, run } = useBusy(), [q, setQ] = useState(''), slow = useDebounced(q, 200), [f, setF] = useState<Filter>(tab === 'nofile' ? 'nofile' : 'all'), [year, setYear] = useState('all'), [queue, setQueue] = useState<EntrySource[]>([]), [at, setAt] = useState(0), [max, setMax] = useState(200)
  const { data } = useLoad(() => api.entries({ q: slow }), [slow]), { data: waiting } = useLoad(() => api.entryWaiting())
  const years = useMemo(() => [...new Set([localToday().slice(0, 4), ...(data ?? []).map((e) => e.date.slice(0, 4))])].sort().reverse(), [data])
  const list = (data ?? []).filter((e) => (year === 'all' || e.date.startsWith(year) || !!e.paidDate?.startsWith(year)) && (f === 'all' || (f === 'open' ? e.status !== 'paid' : lacksFile(e))))
  const open = (l: EntrySource[]) => { setAt(0); setQueue(l) }, next = () => { if (at + 1 < queue.length) setAt(at + 1); else setQueue([]) }
  const add = (files: FileIn[]) => void run(async () => {
    const todo: EntrySource[] = []
    for (const file of files) {
      if (isPhotoName(file.name)) {
        const small = await photo(file).catch(() => null)
        if (!small) toast.fail(t('e_entry_file', { d: file.name })); else if (await api.entryKnown(small.bytes)) toast.fail(t('xp_known', { n: file.name })); else todo.push({ file: small })
        continue
      }
      // Eine E-Rechnung geht den Weg über den Eingang, mit Prüfung und Archiv. Alles andere ist ein gewöhnlicher Beleg.
      let taken = false
      for (const r of await api.incomingImport([file], true)) if (r.id) { taken = true; if ((await api.incomingGet(r.id)).entryId) toast.fail(t('xp_known', { n: file.name })); else todo.push({ incomingId: r.id }) }
      if (taken) continue
      if (!isPdfName(file.name)) toast.fail(t('xp_no_einvoice', { n: file.name })); else if (await api.entryKnown(file.bytes)) toast.fail(t('xp_known', { n: file.name })); else todo.push({ file })
    }
    open(todo)
  })
  const src = queue[at] as EntrySource | undefined, none = !!data && !data.length && !slow
  return <Page title={t('nav_expenses')} actions={<Button call="entrySave" kind="primary" icon={Plus} onClick={() => open([{ blank: true }])}>{t('xp_new')}</Button>}>
    {!!waiting && <div className="note"><span>{t('xp_waiting', { n: waiting })} <button type="button" className="link" disabled={busy} onClick={() => void run(async () => toast.ok(t('xp_booked', { n: await api.entryBook() })))}>{t('take')}</button></span></div>}
    <Drop call="entrySave" compact={!none} title={t('xp_drop_t')} body={t('xp_drop_b')} accept=".pdf,.xml,.eml,image/*" onFiles={add} />
    {none ? <Empty call="entrySave" icon={Receipt} title={t('xp_empty_t')} body={t('xp_empty_b')} /> : data && <>
      <div className="toolbar"><Text className="search" type="search" placeholder={t('search')} aria-label={t('search')} value={q} onChange={setQ} /><Select className="auto" aria-label={t('xp_year')} value={year} onChange={setYear} options={[{ value: 'all', label: t('xp_all_years') }, ...years.map((y) => ({ value: y, label: y }))]} /><Segmented<Filter> label={t('status')} value={f} onChange={setF} options={[{ value: 'all', label: t('all') }, { value: 'open', label: t('xp_f_open') }, { value: 'nofile', label: t('xp_f_nofile') }]} /><span className="muted">{t('xp_sum', { n: list.length })}</span></div>
      <div className="table-wrap"><table className="table"><thead><tr><th>{t('xp_from')}</th><th>{t('category')}</th><th>{t('date')}</th><th>{t('status')}</th><th className="num">{t('gross')}</th></tr></thead><tbody>
        {list.slice(0, max).map((e) => <tr key={e.id} className="go" tabIndex={0} onClick={() => open([{ id: e.id }])} onKeyDown={(k) => { if (k.key === 'Enter') open([{ id: e.id }]) }}><td><b>{entryTitle(e)}</b>{e.number && <small>{e.number}</small>}</td><td>{category(e.category).label[lang]}</td><td className="tight">{fmtDate(e.date)}</td><td className="tight"><span className="marks"><Badge status={e.status} />{e.bank && <Landmark size={15} aria-label={t('bk_from')} />}{e.till !== null && <Banknote size={15} aria-label={t('ti_slip', { n: e.till })} />}{lacksFile(e) && <FileWarning size={16} className="warn" aria-label={t('xp_f_nofile')} />}</span></td><td className="num tight">{category(e.category).dir === 'in' && !e.gross.startsWith('-') ? '+' : ''}{fmtEur(e.gross)}</td></tr>)}
        {!list.length && <tr><td colSpan={5} className="muted">{t('bk_nothing')}</td></tr>}
      </tbody></table></div>
      {list.length > max && <div><Button onClick={() => setMax(max + 500)}>{t('more_rows', { n: list.length - max })}</Button></div>}
    </>}
    {src && <EntryDialog key={at} src={src} at={queue.length > 1 ? t('xp_of', { a: at + 1, b: queue.length }) : undefined} more={at + 1 < queue.length} onClose={next} onDone={next} />}
  </Page>
}
