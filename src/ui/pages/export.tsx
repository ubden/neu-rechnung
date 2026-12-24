import { useEffect, useState } from 'react'
import { Archive, CircleCheck, FileOutput, ShieldCheck, TriangleAlert } from 'lucide-react'
import type { AppState } from '../../service/types.ts'
import type { TaxCase } from '../../core/types.ts'
import { localToday } from '../../core/calc.ts'
import { TILL_ACCOUNTS } from '../../service/defaults.ts'
import { api } from '../api.ts'
import { Button, DateInput, Field, Page, Select, Switch, Text, useBusy, useLoad, useToast } from '../ui.tsx'
import { isKey, useT, type Key } from '../i18n/index.ts'
import type { Go } from '../app.tsx'

const iso = (d: Date) => d.toISOString().slice(0, 10)
function ranges(): { k: Key; from: string; to: string }[] {
  const [y, m] = localToday().split('-').map(Number), u = (a: number, b: number, c: number) => iso(new Date(Date.UTC(a, b, c))), q = Math.floor((m - 1) / 3) * 3
  return [{ k: 'pr_month', from: u(y, m - 2, 1), to: u(y, m - 1, 0) }, { k: 'pr_quarter', from: u(y, q - 3, 1), to: u(y, q, 0) }, { k: 'pr_year', from: u(y, 0, 1), to: u(y, 11, 31) }, { k: 'pr_lastyear', from: u(y - 1, 0, 1), to: u(y - 1, 11, 31) }]
}
export function ExportPage({ state }: { state: AppState; go: Go }) {
  const { t, taxLabel } = useT(), toast = useToast(), { busy, run } = useBusy(), { data: meta } = useLoad(() => api.meta()), [p, setP] = useState(state.prefs.datev), [r, setR] = useState(() => { const { from, to } = ranges()[0]; return { from, to } }), [docs, setDocs] = useState(true), [done, setDone] = useState<{ text: string; skipped: number }>(), [ver, setVer] = useState<{ ok: boolean; entries: number; documents: number; problems: string[] }>()
  useEffect(() => { setP(state.prefs.datev) }, [state.prefs.datev.chart])
  const u = (x: Partial<typeof p>) => setP({ ...p, ...x })
  const range = <div className="grid" style={{ gap: 8 }}><div className="checks">{ranges().map((x) => <button key={x.k} type="button" className={`chip${r.from === x.from && r.to === x.to ? ' on' : ''}`} onClick={() => setR({ from: x.from, to: x.to })}>{t(x.k)}</button>)}</div><div className="grid g2"><Field label={t('from')}>{(id) => <DateInput id={id} value={r.from} onChange={(from) => setR({ ...r, from })} />}</Field><Field label={t('to')}>{(id) => <DateInput id={id} value={r.to} onChange={(to) => setR({ ...r, to })} />}</Field></div></div>
  const run1 = () => run(async () => { await api.prefsSave({ datev: p }); const x = await api.datevExport(r.from, r.to, docs); if (!x.count) { setDone(undefined); toast.fail(t('ex_nothing')) } else if (x.path) setDone({ text: `${t('ex_done', { n: x.count })}. ${t('file_saved', { p: x.path })}`, skipped: x.skipped.length }) })
  const label = (k: string) => (isKey(k) ? t(k) : taxLabel(k as TaxCase))
  return <Page title={t('nav_export')}><div>
    <section className="set"><header><h2>{t('ed_service_period')}</h2></header><div>{range}</div></section>
    <section className="set"><header><h2>{t('ex_datev_t')}</h2><p>{t('ex_datev_b')}</p></header><div>
      <div className="grid g3"><Field label={t('ex_consultant')}>{(id) => <Text id={id} inputMode="numeric" value={p.consultant} onChange={(v) => u({ consultant: v.replace(/\D/g, '') })} />}</Field><Field label={t('ex_client')}>{(id) => <Text id={id} inputMode="numeric" value={p.client} onChange={(v) => u({ client: v.replace(/\D/g, '') })} />}</Field><Field label={t('ex_chart')}>{(id) => <Select id={id} value={p.chart} onChange={(chart) => u({ chart, accounts: {} })} options={[{ value: 'SKR03', label: 'SKR 03' }, { value: 'SKR04', label: 'SKR 04' }]} />}</Field>
        <Field label={t('ex_len')}>{(id) => <Select id={id} value={String(p.accountLength)} onChange={(v) => u({ accountLength: Number(v) })} options={['4', '5', '6', '7', '8'].map((v) => ({ value: v, label: v }))} />}</Field><Field label={t('ex_fy')}>{(id) => <Select id={id} value={p.fiscalYearStart} onChange={(fiscalYearStart) => u({ fiscalYearStart })} options={Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, '0')).map((m) => ({ value: `${m}-01`, label: `01.${m}.` }))} />}</Field><Field label={t('ex_debtor')}>{(id) => <Text id={id} inputMode="numeric" value={p.debtor} onChange={(v) => u({ debtor: v.replace(/\D/g, '') })} />}</Field></div>
      <details className="more"><summary>{t('ex_accounts')}</summary><div><p className="muted">{t('ex_accounts_h')}</p><div className="grid g3">{meta && Object.entries(meta.accounts[p.chart]).filter(([k]) => state.till || !(TILL_ACCOUNTS as readonly string[]).includes(k)).map(([k, v]) => <Field key={k} label={label(k)}>{(id) => <Text id={id} inputMode="numeric" placeholder={v.padEnd(p.accountLength, '0')} value={p.accounts[k] ?? ''} onChange={(x) => { const { [k]: _old, ...rest } = p.accounts; u({ accounts: x ? { ...rest, [k]: x.replace(/\D/g, '') } : rest }) }} />}</Field>)}</div></div></details>
      <Switch checked={docs} onChange={setDocs} label={t('ex_docs')} /><div><Button kind="primary" icon={FileOutput} busy={busy} onClick={() => void run1()}>{t('ex_go')}</Button></div>{done && <><div className="note good" role="status"><CircleCheck size={17} aria-hidden /><span style={{ overflowWrap: 'anywhere' }}>{done.text}</span></div>{done.skipped > 0 && <div className="note warn"><TriangleAlert size={17} aria-hidden /><span>{t('ex_skipped', { n: done.skipped })}</span></div>}</>}</div></section>
    <section className="set"><header><h2>{t('ex_arch_t')}</h2><p>{t('ex_arch_b')}</p></header><div><div><Button icon={Archive} busy={busy} onClick={() => void run(async () => { const x = await api.archiveExport(r.from, r.to); if (x.path) toast.ok(t('file_saved', { p: x.path })) })}>{t('ex_go')}</Button></div></div></section>
    <section className="set"><header><h2>{t('ex_verify_t')}</h2><p>{t('ex_verify_b')}</p></header><div><div><Button icon={ShieldCheck} busy={busy} onClick={() => void run(async () => setVer(await api.verify()))}>{t('ex_verify_go')}</Button></div>{ver && <div className={`note ${ver.ok ? 'good' : 'bad'}`}>{ver.ok ? t('ex_verify_ok', { d: ver.documents, e: ver.entries }) : t('ex_verify_bad', { p: ver.problems.slice(0, 6).join(', ') })}</div>}</div></section>
  </div></Page>
}
