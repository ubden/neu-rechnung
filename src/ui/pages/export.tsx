import { useEffect, useState } from 'react'
import { Archive, CircleCheck, Copy, ExternalLink, FileDown, FileOutput, Printer, TriangleAlert } from 'lucide-react'
import type { AppState, TillOld } from '../../service/types.ts'
import type { TaxCase } from '../../core/types.ts'
import { dec, localToday } from '../../core/calc.ts'
import { TILL_ACCOUNTS } from '../../service/defaults.ts'
import { api } from '../api.ts'
import { copyText } from '../clip.ts'
import { usePrint } from '../print.tsx'
import { Button, DateInput, Field, fmtDate, fmtEur, IconButton, Page, Select, Switch, Text, useBusy, useLoad, useToast } from '../ui.tsx'
import { isKey, useT, type Key } from '../i18n/index.ts'
import type { Go } from '../app.tsx'
import { RecordsSection } from './records.tsx'

const iso = (d: Date) => d.toISOString().slice(0, 10)
function ranges(only?: number[]): { k: Key; y?: number; from: string; to: string }[] {
  // Eine Betriebsprüfung sieht nur ihre Jahre.
  if (only?.length) return [...only].sort((a, b) => b - a).map((y) => ({ k: 'pr_y', y, from: `${y}-01-01`, to: `${y}-12-31` }))
  const [y, m] = localToday().split('-').map(Number), u = (a: number, b: number, c: number) => iso(new Date(Date.UTC(a, b, c))), q = Math.floor((m - 1) / 3) * 3
  return [{ k: 'pr_month', from: u(y, m - 2, 1), to: u(y, m - 1, 0) }, { k: 'pr_quarter', from: u(y, q - 3, 1), to: u(y, q, 0) }, { k: 'pr_year', from: u(y, 0, 1), to: u(y, 11, 31) }, { k: 'pr_lastyear', from: u(y - 1, 0, 1), to: u(y - 1, 11, 31) }]
}
export function ExportPage({ state, go }: { state: AppState; go: Go }) {
  const { t, taxLabel } = useT(), toast = useToast(), { busy, run } = useBusy(), { data: meta } = useLoad(() => api.meta(), [], true), { data: old } = useLoad(() => api.tillOld(), [], true), [p, setP] = useState(state.prefs.datev), [r, setR] = useState(() => { const { from, to } = ranges(state.me?.years)[0]; return { from, to } }), [docs, setDocs] = useState(true), [done, setDone] = useState<{ text: string; skipped: number }>()
  useEffect(() => { setP(state.prefs.datev) }, [state.prefs.datev.chart])
  const u = (x: Partial<typeof p>) => setP({ ...p, ...x }), audit = !!state.me?.years
  const range = <div className="grid" style={{ gap: 8 }}><div className="checks">{ranges(state.me?.years).map((x) => <button key={x.from + x.to} type="button" className={`chip${r.from === x.from && r.to === x.to ? ' on' : ''}`} onClick={() => setR({ from: x.from, to: x.to })}>{t(x.k, { y: x.y ?? '' })}</button>)}</div><div className="grid g2"><Field label={t('from')}>{(id) => <DateInput id={id} value={r.from} onChange={(from) => setR({ ...r, from })} />}</Field><Field label={t('to')}>{(id) => <DateInput id={id} value={r.to} onChange={(to) => setR({ ...r, to })} />}</Field></div></div>
  const run1 = () => run(async () => { if (!audit && JSON.stringify(p) !== JSON.stringify(state.prefs.datev)) await api.prefsSave({ datev: p }); const x = await api.datevExport(r.from, r.to, docs); if (!x.count) { setDone(undefined); toast.fail(t('ex_nothing')) } else if (x.path) setDone({ text: `${t('ex_done', { n: x.count })}. ${t('file_saved', { p: x.path })}`, skipped: x.skipped.length }) })
  const label = (k: string) => (isKey(k) ? t(k) : taxLabel(k as TaxCase))
  return <Page title={t('nav_export')}><div>
    <section className="set"><header><h2>{t('ed_service_period')}</h2></header><div>{range}</div></section>
    <section className="set"><header><h2>{t('ex_datev_t')}</h2><p>{t('ex_datev_b')}</p></header><div>
      {!audit && <><div className="grid g3"><Field label={t('ex_consultant')}>{(id) => <Text id={id} inputMode="numeric" value={p.consultant} onChange={(v) => u({ consultant: v.replace(/\D/g, '') })} />}</Field><Field label={t('ex_client')}>{(id) => <Text id={id} inputMode="numeric" value={p.client} onChange={(v) => u({ client: v.replace(/\D/g, '') })} />}</Field><Field label={t('ex_chart')}>{(id) => <Select id={id} value={p.chart} onChange={(chart) => u({ chart, accounts: {} })} options={[{ value: 'SKR03', label: 'SKR 03' }, { value: 'SKR04', label: 'SKR 04' }]} />}</Field>
        <Field label={t('ex_len')}>{(id) => <Select id={id} value={String(p.accountLength)} onChange={(v) => u({ accountLength: Number(v) })} options={['4', '5', '6', '7', '8'].map((v) => ({ value: v, label: v }))} />}</Field><Field label={t('ex_fy')}>{(id) => <Select id={id} value={p.fiscalYearStart} onChange={(fiscalYearStart) => u({ fiscalYearStart })} options={Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, '0')).map((m) => ({ value: `${m}-01`, label: `01.${m}.` }))} />}</Field><Field label={t('ex_debtor')}>{(id) => <Text id={id} inputMode="numeric" value={p.debtor} onChange={(v) => u({ debtor: v.replace(/\D/g, '') })} />}</Field></div>
      <details className="more"><summary>{t('ex_accounts')}</summary><div><p className="muted">{t('ex_accounts_h')}</p><div className="grid g3">{meta && Object.entries(meta.accounts[p.chart]).filter(([k]) => state.cashbook || old || !(TILL_ACCOUNTS as readonly string[]).includes(k)).map(([k, v]) => <Field key={k} label={label(k)}>{(id) => <Text id={id} inputMode="numeric" placeholder={v.padEnd(p.accountLength, '0')} value={p.accounts[k] ?? ''} onChange={(x) => { const { [k]: _old, ...rest } = p.accounts; u({ accounts: x ? { ...rest, [k]: x.replace(/\D/g, '') } : rest }) }} />}</Field>)}</div></div></details></>}
      <Switch checked={docs} onChange={setDocs} label={t('ex_docs')} /><div><Button kind="primary" icon={FileOutput} busy={busy} onClick={() => void run1()}>{t('ex_go')}</Button></div>{done && <><div className="note good" role="status"><CircleCheck size={17} aria-hidden /><span style={{ overflowWrap: 'anywhere' }}>{done.text}</span></div>{done.skipped > 0 && <div className="note warn"><TriangleAlert size={17} aria-hidden /><span>{t('ex_skipped', { n: done.skipped })}</span></div>}</>}</div></section>
    <section className="set"><header><h2>{t('ex_arch_t')}</h2><p>{t('ex_arch_b')}</p></header><div><div><Button icon={Archive} busy={busy} onClick={() => void run(async () => { const x = await api.archiveExport(r.from, r.to); if (x.path) toast.ok(t('file_saved', { p: x.path })) })}>{t('ex_go')}</Button></div></div></section>
    {old && <OldTill old={old} state={state} from={r.from} to={r.to} />}
    <RecordsSection state={state} go={go} />
  </div></Page>
}
/** Kassenbelege aus Versionen, die noch Bargeld mit TSE annahmen. Wer nie eine solche Kasse hatte, sieht davon nichts. */
function OldTill({ old, state, from, to }: { old: TillOld; state: AppState; from: string; to: string }) {
  const { t } = useT(), toast = useToast(), { busy, run } = useBusy(), printer = usePrint(state.prefs.printers.documents), saved = (p: string | null) => { if (p) toast.ok(t('file_saved', { p })) }
  return <section className="set"><header><h2>{t('ft_t')}</h2><p>{t('ft_b')}</p></header><div>
    <div><Button icon={FileOutput} busy={busy} onClick={() => void run(async () => saved((await api.tillExport(from, to)).path))}>{t('ft_go')}</Button></div>
    <p className="muted">{t('ft_tse')}</p>
    <details className="more"><summary>{t('ti_closings')} ({old.closings.length})</summary><div><div className="table-wrap"><table className="table small"><thead><tr><th>{t('ti_nr')}</th><th>{t('ti_day')}</th><th className="num">{t('ti_turnover')}</th><th className="num">{t('ti_diff')}</th><th /></tr></thead><tbody>{old.closings.map((z) => <tr key={z.nr}><td className="tight"><b>{z.nr}</b></td><td>{fmtDate(z.day)}{z.auto && <small>{t('ti_auto')}</small>}</td><td className="num">{fmtEur(z.turnover)}</td><td className="num">{dec(z.difference).eq(0) ? '' : fmtEur(z.difference)}</td><td className="tight"><IconButton icon={Printer} label={t('act_print')} onClick={() => void printer.print((name) => api.tillClosingPrint(z.nr, name))} /><IconButton icon={FileDown} label={t('act_pdf')} onClick={() => void run(async () => saved(await api.tillClosingSave(z.nr)))} /></td></tr>)}</tbody></table></div></div></details>
    {!state.me?.years && old.notices.filter((n) => !n.test).map((n) => <details key={n.register} className="more"><summary>{t('tn_off_t')}</summary><div><p className="muted">{t('tn_off_b')}</p><div className="rows">{n.rows.map(([k, v]) => <div key={k}><span className="muted">{t(k)}</span><span className="copy">{v}</span><IconButton icon={Copy} label={`${t('ti_copy')}: ${t(k)}`} onClick={() => void run(async () => { await copyText(v); toast.ok(t('ti_copied')) })} /></div>)}</div><div><Button icon={ExternalLink} onClick={() => void run(() => api.openExternal('https://www.elster.de/'))}>{t('tn_open')}</Button></div></div></details>)}
    {printer.dialog}
  </div></section>
}
