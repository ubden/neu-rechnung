import { useState } from 'react'
import { CheckCheck, FileWarning, Landmark, Undo2 } from 'lucide-react'
import type { AppState, BankCreate, BankItem, BankRow, BankTarget } from '../../service/types.ts'
import { category, type CategoryId } from '../../core/categories.ts'
import { dec, m2 } from '../../core/calc.ts'
import { formatIban } from '../../core/ids.ts'
import { api } from '../api.ts'
import { Button, cx, Drop, Empty, Field, fmtDate, fmtEur, IconButton, Modal, Page, Segmented, Switch, Text, useBusy, useLoad, useToast } from '../ui.tsx'
import { isPhotoName, photo, type FileIn } from '../files.ts'
import { isKey, useT, type Key } from '../i18n/index.ts'
import type { Go } from '../app.tsx'
import { CategorySelect, EntryDialog, noteHint, noteKey, YearsField } from './entry.tsx'

type Filter = 'open' | 'done' | 'all'
/** Kontoauszug ablegen, sichere Treffer mit einem Klick übernehmen, den Rest kurz ansehen. */
export function BankPage({ state, go }: { state: AppState; go: Go }) {
  const { t, lang } = useT(), toast = useToast(), { busy, run } = useBusy(), { data: d } = useLoad(() => api.bank()), [f, setF] = useState<Filter>('open'), [q, setQ] = useState(''), [max, setMax] = useState(100), [pick, setPick] = useState<BankRow | null>(null), [entry, setEntry] = useState<number | null>(null)
  const add = (files: FileIn[]) => void run(async () => {
    const r = await api.bankImport(files), n = (k: 'added' | 'known' | 'pending' | 'foreign') => r.reduce((s, x) => s + x[k], 0), bad = r.find((x) => x.error)
    if (r.some((x) => !x.error)) toast.ok([t('bk_done', { n: n('added') }), n('known') && t('bk_known', { n: n('known') }), n('pending') && t('bk_pending', { n: n('pending') }), n('foreign') && t('bk_foreign', { n: n('foreign') })].filter(Boolean).join(', '))
    if (bad) { const k = `e_${bad.error}`; toast.fail(`${bad.name}: ${isKey(k) ? t(k, { d: '' }) : bad.error}`) }
    if (n('added')) setF('open')
  })
  const accept = (ids?: number[]) => void run(async () => { const n = await api.bankAccept(ids); if (ids?.length !== 1) toast.ok(t('bk_accepted', { n })) })
  const s = q.trim().toLocaleLowerCase('de'), hit = (r: BankRow) => !s || `${r.name} ${r.purpose} ${r.amount.replace('.', ',')} ${r.items.map((i) => `${i.number} ${i.party}`).join(' ')}`.toLocaleLowerCase('de').includes(s)
  const rows = (d?.rows ?? []).filter((r) => (f === 'all' || (r.rest !== '0.00') === (f === 'open')) && hit(r)), many = (d?.accounts.length ?? 0) > 1
  const what = (r: BankRow) => { const x = r.suggestion!; if (x.why === 'cards') { const fee = x.items.reduce((s, i) => s.plus(dec(i.amount)), dec(0)).minus(dec(r.rest)); return t(fee.gt(0) ? 'bk_cards_fee' : 'bk_cards', { n: x.items.length, d: fmtEur(m2(fee)) }) } return x.items.length ? x.items.map((i) => [i.number, i.party].filter(Boolean).join(', ')).join(' + ') : category(x.create!.category).label[lang] }
  const none = !!d && !d.rows.length, offers = (d?.rows ?? []).filter((r) => r.suggestion).map((r) => r.id)
  return <Page title={t('nav_bank')} actions={<>{offers.length > (d?.sure ?? 0) + 1 && <Button busy={busy} onClick={() => accept(offers)}>{t('bk_accept_all', { n: offers.length })}</Button>}{!!d?.sure && <Button kind="primary" icon={CheckCheck} busy={busy} onClick={() => accept()}>{t('bk_accept', { n: d.sure })}</Button>}</>}>
    <Drop compact={!none} title={t('bk_drop_t')} body={t('bk_drop_b')} accept=".xml,.zip,.csv,.txt,.sta,.mt940,.xlsx,.c52,.c53,.c54" onFiles={add} />
    {none ? <Empty icon={Landmark} title={t('bk_empty_t')} body={t('bk_empty_b')} /> : d && <>
      <div className="toolbar"><Segmented<Filter> label={t('status')} value={f} onChange={setF} options={[{ value: 'open', label: t('bk_f_open', { n: d.open }) }, { value: 'done', label: t('bk_f_done') }, { value: 'all', label: t('all') }]} /><Text className="search" type="search" placeholder={t('search')} aria-label={t('search')} value={q} onChange={setQ} /></div>
      {!rows.length ? (f === 'open' && !s ? <Empty icon={CheckCheck} title={t('bk_all_done_t')} body={t('bk_all_done_b')} /> : <p className="muted">{t('bk_nothing')}</p>) : <div className="table-wrap"><table className="table bank"><thead><tr><th>{t('date')}</th><th>{t('name')}</th><th className="num">{t('amount')}</th><th>{t('bk_col')}</th><th /></tr></thead><tbody>
        {rows.slice(0, max).map((r) => <tr key={r.id}><td className="tight">{fmtDate(r.date)}{many && <small>{r.account.slice(-4)}</small>}</td><td><b>{r.name || t('bk_account')}</b><small className="clip" title={r.purpose}>{r.purpose}</small></td><td className="num tight"><b className={cx(!r.amount.startsWith('-') && 'plus')}>{r.amount.startsWith('-') ? '' : '+'}{fmtEur(r.amount)}</b></td>
          <td>{r.items.map((i, k) => i.type !== 'payment' ? <small key={k}>{t(i.type === 'writeoff' ? 'bk_short_fee' : 'pt_skonto')}: {fmtEur(i.paid)}</small> : <div key={k} className="link-row"><button type="button" className="link" onClick={() => (i.docId ? go({ page: 'doc', id: i.docId }) : setEntry(i.entryId!))}>{i.docId ? i.number : i.category && category(i.category).label[lang]}</button>{r.items.filter((y) => y.type === 'payment').length > 1 && <span className="muted num">{fmtEur(i.amount)}</span>}{i.noFile && <button type="button" className="badge warn" onClick={() => setEntry(i.entryId!)}><FileWarning size={13} aria-hidden />{t('bk_no_receipt')}</button>}</div>)}
            {r.items.length > 0 && r.rest !== '0.00' && <small>{t('bk_rest', { d: fmtEur(r.rest) })}</small>}
            {r.suggestion && <>{what(r)}<small>{t(`bw_${r.suggestion.why}` as Key)}{r.suggestion.items.map((i) => i.stays && <span key={i.number}>. {t('bk_stays', { d: fmtEur(i.stays) })}</span>)}</small></>}</td>
          <td className="tight"><span className="row-actions">{r.suggestion && <Button small kind={r.suggestion.level === 'sure' ? 'primary' : 'plain'} disabled={busy} onClick={() => accept([r.id])}>{t('take')}</Button>}{r.rest !== '0.00' && <Button small kind={r.suggestion ? 'ghost' : 'plain'} onClick={() => setPick(r)}>{t(r.suggestion ? 'bk_other' : 'bk_assign')}</Button>}{r.items.length > 0 && <IconButton icon={Undo2} label={t('bk_release')} onClick={() => void run(() => api.bankRelease(r.id))} />}</span></td></tr>)}
      </tbody></table></div>}
      {rows.length > max && <div><Button onClick={() => setMax(max + 300)}>{t('more_rows', { n: rows.length - max })}</Button></div>}
      <details className="more"><summary>{t('bk_files')}</summary><div className="rows">{d.imports.map((i) => <div key={i.id}><span>{i.name}<small className="muted"> {t('bk_file_n', { n: i.count, a: fmtDate(i.from), b: fmtDate(i.to) })}</small></span><IconButton icon={Undo2} label={t('undo')} onClick={() => void run(() => api.bankUndo(i.id))} /></div>)}</div></details>
    </>}
    {pick && <AssignDialog key={pick.id} r={pick} small={!!state.company?.smallBusiness} onClose={() => setPick(null)} />}
    {entry !== null && <EntryDialog src={{ id: entry }} onClose={() => setEntry(null)} />}
  </Page>
}

const key = (x: BankTarget | BankItem) => `${x.kind}${x.docId ?? ''}/${x.entryId ?? ''}/${x.paymentId ?? ''}`
function AssignDialog({ r, small, onClose }: { r: BankRow; small: boolean; onClose: () => void }) {
  const { t } = useT(), { busy, run } = useBusy(), { data: c } = useLoad(() => api.bankChoices(r.id), [r.id]), rest = dec(r.rest), inflow = rest.gt(0)
  const [tab, setTab] = useState<'doc' | 'cat'>(), [on, setOn] = useState<string[]>(() => (r.suggestion?.items ?? []).map(key)), [q, setQ] = useState(''), [short, setShort] = useState<'open' | 'skonto' | 'writeoff'>('open'), [own, setOwn] = useState<Partial<BankCreate>>({}), [also, setAlso] = useState(false)
  if (!c) return null
  const x: BankCreate = { ...c.create, ...own }, sug = r.suggestion, view = tab ?? (c.targets.length && !sug?.create && (sug || inflow || c.targets[0].amount === r.rest) ? 'doc' : 'cat'), set = (p: Partial<BankCreate>) => setOwn({ ...own, ...p }), s = q.trim().toLocaleLowerCase('de')
  const shown = c.targets.filter((y) => on.includes(key(y)) || !s || `${y.number} ${y.party} ${y.amount.replace('.', ',')}`.toLocaleLowerCase('de').includes(s)), chosen = on.flatMap((k) => c.targets.find((y) => key(y) === k) ?? [])
  // Der Reihe nach verteilen: Jeder Posten bekommt höchstens, was er offen hat und was vom Umsatz übrig ist.
  let left = rest
  const items: BankItem[] = chosen.map((y) => { const a = dec(y.amount), use = a.abs().lt(left.abs()) ? a : left; left = left.minus(use); return { docId: y.docId, entryId: y.entryId, paymentId: y.paymentId, amount: m2(use) } })
  const last = chosen.at(-1), gap = last ? dec(last.amount).minus(items.at(-1)!.amount) : dec(0), missing = !!last && last.kind !== 'payment' && !gap.eq(0)
  if (missing && short !== 'open') items[items.length - 1].rest = short
  const cat = category(x.category), taxed = cat.tax !== undefined && !small, nk = noteKey(x.category), nh = noteHint(x.category)
  const ready = view === 'doc' ? items.length > 0 && items.every((i) => !dec(i.amount).eq(0)) : x.category !== 'asset' || !!x.years
  const save = () => run(async () => { if (view === 'doc') await api.bankAssign(r.id, items); else await api.bankAssign(r.id, [], { ...x, taxRate: taxed ? x.taxRate : '0' }, also ? c.alike : []); onClose() })
  const drop = (l: FileIn[]) => void run(async () => { set({ files: await Promise.all(l.map((y) => (isPhotoName(y.name) ? photo(y).catch(() => y) : y))) }) })
  return <Modal title={`${r.name || t('bk_account')}, ${fmtEur(r.rest)}`} onClose={onClose} footer={<><Button onClick={onClose}>{t('cancel')}</Button><Button kind="primary" busy={busy} disabled={!ready} onClick={() => void save()}>{t('bk_assign')}</Button></>}>
    <p className="muted">{fmtDate(r.date)}{r.iban && `, ${formatIban(r.iban)}`}{r.purpose && <><br />{r.purpose}</>}</p>
    <Segmented label={t('bk_col')} value={view} onChange={setTab} options={[{ value: 'doc', label: t('bk_t_doc') }, { value: 'cat', label: t('bk_t_cat') }]} />
    {view === 'doc' ? !c.targets.length ? <p>{t('bk_none_open')}</p> : <>
      {c.targets.length > 6 && <Text type="search" placeholder={t('search')} aria-label={t('search')} value={q} onChange={setQ} />}
      <div className="picks">{shown.slice(0, 60).map((y) => { const k = key(y); return <label key={k} className="pick"><input type="checkbox" checked={on.includes(k)} onChange={(e) => setOn(e.target.checked ? [...on, k] : on.filter((z) => z !== k))} /><span><b>{[y.number, y.party].filter(Boolean).join(', ')}</b><small>{t(`bk_k_${y.kind}` as Key)}, {fmtDate(y.date)}</small></span><span className="num">{fmtEur(y.amount)}</span></label> })}</div>
      {missing && <Field label={t('bk_short', { d: fmtEur(m2(gap.abs())) })}>{() => <Segmented label={t('bk_col')} value={short} onChange={setShort} options={[{ value: 'open', label: t('bk_short_open') }, { value: 'skonto', label: t('pt_skonto') }, { value: 'writeoff', label: t('bk_short_fee') }]} />}</Field>}
      {!!chosen.length && !left.eq(0) && <p className="muted">{t('bk_over', { d: fmtEur(m2(left)) })}</p>}</>
      : <><Field label={t('category')} hint={nh ? t(nh) : undefined}>{(id) => <CategorySelect id={id} inflow={inflow} value={x.category} onChange={(v: CategoryId) => { const n = category(v).tax; set({ category: v, taxRate: small ? '0' : n ?? '0', years: undefined }) }} />}</Field>
        {taxed && <Field label={t('xp_tax')}>{() => <Segmented<'19' | '7' | '0'> label={t('xp_tax')} value={x.taxRate} onChange={(taxRate) => set({ taxRate })} options={[{ value: '19', label: '19 %' }, { value: '7', label: '7 %' }, { value: '0', label: t('xp_t0') }]} />}</Field>}
        {x.category === 'asset' && <YearsField value={x.years ?? null} onChange={(v) => set({ years: v ?? undefined })} />}
        {nk && <Field label={t(nk)}>{(id) => <Text id={id} value={x.note} onChange={(note) => set({ note })} />}</Field>}
        {!cat.free && (x.files?.length ? <p>{x.files.map((y) => y.name).join(', ')}</p> : <Drop compact title={t('xp_no_preview')} body={t('xp_no_preview_b')} accept=".pdf,image/*" onFiles={drop} />)}
        {c.alike.length > 0 && <Switch checked={also} onChange={setAlso} label={t('bk_alike', { n: c.alike.length, name: r.name || t('bk_account') })} />}</>}
  </Modal>
}
