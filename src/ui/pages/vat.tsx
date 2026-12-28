import { useState, type ReactNode } from 'react'
import { BadgeEuro, Check, FileDown, Plus, Send, Settings2, Sheet, TriangleAlert, Undo2 } from 'lucide-react'
import type { ElsterView, VatItem, VatLine, VatPage as Data, VatPeriod, VatReport } from '../../service/types.ts'
import { localToday } from '../../core/calc.ts'
import { LANDS, type Land } from '../../core/taxno.ts'
import { firstPeriod, periodOf, prevPeriod, VAT_FIELDS, vatField, type VatRule } from '../../core/vat.ts'
import { api } from '../api.ts'
import { Button, cx, Field, fmtDate, fmtEur, fmtNum, Modal, Num, Page, Segmented, Select, Switch, Text, useBusy, useLoad, useToast } from '../ui.tsx'
import { useT, type Key } from '../i18n/index.ts'
import type { Go } from '../app.tsx'
import { ElsterDialog, ElsterList, ElsterNotes, type ElsterJob } from './elster.tsx'
import { EntryDialog } from './entry.tsx'
import { MonthDialog } from './records.tsx'

const ELSTER = 'https://www.elster.de/eportal/formulare-leistungen/alleformulare/ustvaeru'
const TONE: Record<VatPeriod['state'], string> = { filed: 'good', changed: 'bad', late: 'bad', open: 'warn', running: '' }
type T = ReturnType<typeof useT>['t']
export const periodName = (t: T, locale: string, p: string): string => (p[5] === 'Q' ? t('vt_q', { n: p[6], y: p.slice(0, 4) }) : new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${p}-15T12:00:00Z`)))
const euro = (v: string) => `${fmtNum(v, 0, 0)} €`

/** Umsatzsteuer-Voranmeldung: prüfen, als Datei für Mein ELSTER speichern, als gesendet merken. */
export function VatPage({ go }: { go: Go }) {
  const { t, locale } = useT(), toast = useToast(), { busy, run } = useBusy(), [want, setWant] = useState<string | null>(null), { data: d } = useLoad(() => api.vat(want), [want]), [entry, setEntry] = useState<number | null>(null), [open, setOpen] = useState<'rule' | 'own' | 'month' | null>(null), [job, setJob] = useState<ElsterJob | null>(null)
  if (!d) return null
  const r = d.report
  if (!d.setup.ready) return <Page title={t('vt_t')} sub={t('vt_sub')}><section className="card pad narrow"><h2>{t('vt_start_t')}</h2><p className="muted">{t('vt_start_b')}</p><RuleForm d={d} onDone={() => undefined} /></section></Page>
  const export_ = (as: 'xml' | 'pdf' | 'csv') => void run(async () => { const x = await api.vatExport(r!.period, as); if (x) toast.ok(t('file_saved', { p: x })) })
  const show = (i: VatItem) => (i.docId ? go({ page: 'doc', id: i.docId }) : i.entryId && setEntry(i.entryId))
  const title = (p: VatPeriod) => `${periodName(t, locale, p.period)}, ${t(`vt_s_${p.state}`)}`
  return <Page title={t('vt_t')} sub={t(d.rule.basis === 'ist' ? 'vt_sub_ist' : 'vt_sub_soll')} actions={<>{r && <Select className="auto" aria-label={t('vt_period')} value={r.period} onChange={setWant} options={[...d.periods].reverse().map((p) => ({ value: p.period, label: title(p) }))} />}{r && <><Button icon={FileDown} busy={busy} onClick={() => export_('pdf')}>{t('pf_pdf')}</Button><Button icon={Sheet} busy={busy} onClick={() => export_('csv')}>{t('pf_csv')}</Button></>}<Button call="vatRule" icon={Settings2} onClick={() => setOpen('rule')}>{t('vt_rules')}</Button></>}>
    {!r ? <p className="muted">{t('vt_none')}</p> : <>
      {d.elster && <ElsterNotes e={d.elster} onSend={setJob} />}
      <Hints r={r} go={go} onRules={() => setOpen('rule')} direct={!!d.elster?.special} />
      <div className="stats three">
        <div className={cx('stat', !r.result.startsWith('-') && r.result !== '0.00' && 'bad')}><span>{t(r.result.startsWith('-') ? 'vt_back' : 'vt_pay')}</span><b>{fmtEur(r.result.replace('-', ''))}</b><span>{periodName(t, locale, r.period)}</span></div>
        <div className="stat"><span>{t('vt_due')}</span><b>{fmtDate(r.due)}</b><span>{t(d.rule.extended ? 'vt_due_ext' : 'vt_due_h')}</span></div>
        <div className="stat"><span>{t('vt_state')}</span><b><span className={cx('badge', TONE[r.state])}>{t(`vt_s_${r.state}`)}</span></b><span>{r.filed.length ? t('vt_filed_at', { d: fmtDate(r.filed.at(-1)!.at.slice(0, 10)) }) : `${fmtDate(r.from)} – ${fmtDate(r.to)}`}</span></div>
      </div>
      <Sending r={r} e={d.elster} busy={busy} onSave={() => export_('xml')} onFile={() => setWant(r.period)} onSend={(x) => { setWant(r.period); setJob(x) }} onMonth={d.close ? () => setOpen('month') : undefined} month={d.close} />
      <Lines title="vt_sales" list={r.lines.filter((l) => l.unit === 'net' && l.kz !== '50')} period={r.period} onShow={show} />
      <Lines title="vt_input" list={r.lines.filter((l) => l.unit === 'tax' && l.kz !== '37')} period={r.period} onShow={show} />
      <Lines title="vt_info" list={r.lines.filter((l) => l.kz === '50' || l.kz === '37')} period={r.period} onShow={show} />
      <div><Button call="vatOwn" icon={Plus} onClick={() => setOpen('own')}>{t('vt_own')}</Button></div>
      {d.elster && <ElsterList list={d.elster.ops} />}
      <p className="muted">{t('vt_note')}</p></>}
    {entry !== null && <EntryDialog src={{ id: entry }} onClose={() => setEntry(null)} />}
    {open === 'rule' && <Modal title={t('vt_rules')} onClose={() => setOpen(null)}><RuleForm d={d} onDone={() => setOpen(null)} onSend={(x) => { setOpen(null); setJob(x) }} /></Modal>}
    {/* Hier oben, damit das Ergebnis stehen bleibt, auch wenn sich die Seite dahinter nach dem Senden ändert. */}
    {job && <ElsterDialog {...job} onClose={() => setJob(null)} />}
    {open === 'month' && d.close && <MonthDialog months={[d.close]} go={go} onClose={() => setOpen(null)} />}
    {open === 'own' && r && <OwnDialog period={r.period} name={periodName(t, locale, r.period)} onClose={() => setOpen(null)} />}
  </Page>
}

function Hints({ r, go, onRules, direct }: { r: VatReport; go: Go; onRules: () => void; /** Die Sondervorauszahlung steht schon oben */ direct: boolean }) {
  const { t } = useT(), toast = useToast(), { run } = useBusy(), h = r.hints, link = (k: Key, f: () => void) => <button type="button" className="link" onClick={f}>{t(k)}</button>
  const list = [
    h.noTaxNo && <>{t('vt_h_notax')} {link('open_do', () => go({ page: 'settings', tab: 'company' }))}</>,
    h.badTaxNo && <>{t('vt_h_badtax')} {link('vt_h_land', onRules)} {link('vt_h_company', () => go({ page: 'settings', tab: 'company' }))}</>,
    !direct && !!h.special && h.special !== '0.00' && <>{t('vt_h_special', { d: fmtEur(h.special), y: r.year })} {link('take', () => void run(() => api.vatSpecial(r.year, h.special!)))}</>,
    h.bankOpen > 0 && <>{t('pf_h_bank', { n: h.bankOpen })} {link('open_do', () => go({ page: 'bank' }))}</>,
    h.waiting > 0 && <>{t('xp_waiting', { n: h.waiting })} {link('take', () => void run(async () => toast.ok(t('xp_booked', { n: await api.entryBook() }))))}</>,
    h.drafts > 0 && <>{t('vt_h_drafts', { n: h.drafts })} {link('open_do', () => go({ page: 'docs' }))}</>,
    h.noFile.count > 0 && <>{t('vt_h_nofile', { n: h.noFile.count, d: fmtEur(h.noFile.tax) })} {link('open_do', () => go({ page: 'expenses', tab: 'nofile' }))}</>,
    h.untaxed.count > 0 && t('vt_h_untaxed', { n: h.untaxed.count, d: fmtEur(h.untaxed.sum) }), h.margin !== '0.00' && t('vt_h_margin', { d: fmtEur(h.margin) }), h.mixed && t('vt_h_mixed'), h.recap && t('vt_h_recap'),
  ].filter(Boolean)
  return list.length ? <div className="note warn"><TriangleAlert size={17} aria-hidden /><ul className="hints">{list.map((x, i) => <li key={i}>{x}</li>)}</ul></div> : null
}

/** Drei Schritte bis zur Abgabe, damit an jeder Stelle steht, was noch fehlt. Ist ELSTER eingerichtet, genügt ein Knopf davor. */
function Sending({ r, e, busy, onSave, onFile, onSend, month, onMonth }: { r: VatReport; e: ElsterView | null; busy: boolean; onSave: () => void; onSend: (x: ElsterJob) => void; /** Bleibt beim Zeitraum, sonst springt die Seite sofort zum nächsten */ onFile: () => void; month: string | null; onMonth?: () => void }) {
  const { t, locale } = useT(), toast = useToast(), { busy: marking, run } = useBusy(), last = r.filed.at(-1), op = e?.ops.find((o) => last && o.returnId === last.id)
  if (r.state === 'running') return <div className="note"><span>{t('vt_running', { d: fmtDate(r.to) })}</span></div>
  if (r.state === 'filed') return <div className="note good"><Check size={17} aria-hidden /><span>{op ? <>{t(op.ticket ? 'el_filed' : 'el_filed_hand', { d: fmtDate(last!.at.slice(0, 10)), n: op.ticket ?? '' })}{op.pdf && <> <button type="button" className="link" onClick={() => void run(async () => { const p = await api.elsterPdf(op.id); if (p) toast.ok(t('file_saved', { p })) })}>{t('el_pdf')}</button></>}</> : <>{t('vt_done', { d: fmtDate(last!.at.slice(0, 10)) })} <button type="button" className="link" onClick={() => void run(() => api.vatUnfile(last!.id))}>{t('vt_undo')}</button></>}{onMonth && month && <> <button type="button" className="link" onClick={onMonth}>{t('vt_close', { m: periodName(t, locale, month) })}</button></>}</span></div>
  // Erst klären, was mit der letzten Sendung ist. Die Frage dazu steht schon oben.
  if (e?.ops.some((o) => o.kind === 'return' && !o.test && (o.state === 'unknown' || o.state === 'run'))) return null
  const direct = e?.ready && e.year
  return <section className="card pad send"><h2>{t(r.state === 'changed' ? 'vt_again_t' : 'vt_send_t')}</h2>
    {r.state === 'changed' && <><p>{t('vt_again_b', { d: fmtDate(last!.at.slice(0, 10)), a: fmtEur(last!.result), b: fmtEur(r.result) })}</p><div className="table-wrap"><table className="table small"><tbody>{r.changes.slice(0, 40).map((c, i) => <tr key={i}><td className="tight">Kz {c.kz}</td><td>{c.party || vatField(c.kz)?.label.de}{c.number && <small>{c.number}</small>}</td><td className="num tight">{c.was === null ? t('vt_new') : fmtEur(c.was)}</td><td className="num tight">{c.now === null ? t('vt_gone') : fmtEur(c.now)}</td></tr>)}</tbody></table></div></>}
    {direct && <><p className="muted">{t('el_send_b')}</p><div className="actions"><Button call="elsterSend" kind="primary" icon={Send} disabled={!r.taxNo} onClick={() => onSend({ task: { kind: 'return', period: r.period }, name: `${t('el_k_return')} ${periodName(t, locale, r.period)}` })}>{t('el_send')}</Button>{e.test && <span className="badge warn">{t('el_test')}</span>}</div></>}
    {e?.ready && !e.year && <p className="muted">{t('el_no_year', { y: r.year })}</p>}
    <Fold label={direct ? t('el_file') : undefined}><ol className="steps">
      <li><b>{t(r.xml ? 'vt_1' : 'vt_1_hand')}</b><p className="muted">{t(!r.xml ? 'vt_1_hand_b' : r.fresh ? 'vt_1_fresh' : 'vt_1_b', { y: r.year })}</p>{r.xml && <Button kind={direct ? 'plain' : 'primary'} icon={FileDown} busy={busy} disabled={!r.taxNo} onClick={onSave}>{t('vt_1_do')}</Button>}</li>
      <li><b>{t('vt_2')}</b><p className="muted">{t(r.xml ? 'vt_2_b' : 'vt_2_hand', { y: r.year })}</p><Button icon={Send} onClick={() => void run(() => api.openExternal(ELSTER))}>{t('vt_2_do')}</Button></li>
      <li><b>{t('vt_3')}</b><p className="muted">{t('vt_3_b')}</p><Button call="vatFile" icon={Check} busy={marking} onClick={() => void run(async () => { onFile(); await api.vatFile(r.period); toast.ok(t('saved')) })}>{t('vt_3_do')}</Button></li>
    </ol></Fold>
  </section>
}
/** Klappt den zweiten Weg ein, wenn es einen ersten gibt. */
const Fold = ({ label, children }: { label?: string; children: ReactNode }) => (label ? <details className="more"><summary>{label}</summary>{children}</details> : <>{children}</>)

function Lines({ title, list, period, onShow }: { title: Key; list: VatLine[]; period: string; onShow: (i: VatItem) => void }) {
  const { t, lang } = useT(), { run } = useBusy()
  if (!list.length) return null
  return <section className="card eur vat"><header><h2>{t(title)}</h2></header><div>
    <div className="cols" aria-hidden><span>Kz</span><span /><span className="num">{t('vt_net')}</span><span className="num">{t('vt_tax')}</span></div>
    {list.map((l) => <details key={l.kz}><summary><span className="no">{l.kz}</span><span>{l.label[lang]}{l.line !== null && <small>{t('vt_line', { n: l.line })}</small>}</span><span className="num">{l.unit === 'net' && euro(l.value)}</span><span className="num">{l.unit === 'tax' ? fmtEur(l.value) : l.tax !== null && fmtEur(l.tax)}</span></summary>
      <table className="table small"><tbody>{l.items.map((i, k) => (i.docId || i.entryId ? <tr key={k} className="go" tabIndex={0} onClick={() => onShow(i)} onKeyDown={(e) => { if (e.key === 'Enter') onShow(i) }}><td className="tight">{fmtDate(i.date)}</td><td>{i.party}{i.number && <small>{i.number}</small>}</td><td className="num tight">{fmtEur(i.amount)}</td></tr>
        : <tr key={k}><td className="tight">{fmtDate(i.date)}</td><td>{i.party || t('vt_special')}{i.own !== undefined && <> <button type="button" className="link" onClick={() => void run(() => api.vatOwnDrop(i.own!, period))}><Undo2 size={13} aria-hidden /> {t('vt_own_drop')}</button></>}</td><td className="num tight">{fmtEur(i.amount)}</td></tr>))}</tbody></table></details>)}
  </div></section>
}

/** Drei Angaben, alle mit dem üblichen Wert vorbelegt */
function RuleForm({ d, onDone, onSend }: { d: Data & { elster: ElsterView | null }; onDone: () => void; onSend?: (x: ElsterJob) => void }) {
  const { t, locale } = useT(), toast = useToast(), { busy, run } = useBusy(), year = d.report?.year ?? Number(localToday().slice(0, 4)), [x, setX] = useState<VatRule>(d.rule), [since, setSince] = useState<string | null>(null), [land, setLand] = useState<Land | ''>(d.setup.land ?? ''), [special, setSpecial] = useState(d.setup.special[year] ?? ''), ask = d.elster?.ask
  const kind = x.period, now = periodOf(localToday(), kind), first = since && since[5] === 'Q' === (kind === 'quarter') ? since : d.setup.ready ? periodOf(`${d.setup.since[5] === 'Q' ? `${d.setup.since.slice(0, 4)}-${String(Number(d.setup.since[6]) * 3 - 2).padStart(2, '0')}` : d.setup.since}-01`, kind) : firstPeriod(x, localToday()), list = [now]
  while (list.length < (kind === 'month' ? 24 : 8) || (list.length < 200 && list.at(-1)! > first)) list.push(prevPeriod(list.at(-1)!))
  const monthly = x.extended && kind === 'month', save = () => void run(async () => { await api.vatRule({ year, rule: x, since: first, land: land || null }); if (monthly) await api.vatSpecial(year, special || '0'); toast.ok(t('saved')); onDone() })
  return <form className="grid" onSubmit={(e) => { e.preventDefault(); save() }}>
    <Field label={t('vt_r_period')} hint={t('vt_r_period_h')}>{() => <Segmented<VatRule['period']> label={t('vt_r_period')} value={kind} onChange={(period) => setX((o) => ({ ...o, period }))} options={[{ value: 'quarter', label: t('vt_quarter') }, { value: 'month', label: t('vt_month') }]} />}</Field>
    <Field label={t('vt_r_basis')} hint={t(x.basis === 'ist' ? 'vt_r_ist_h' : 'vt_r_soll_h')}>{() => <Segmented<VatRule['basis']> label={t('vt_r_basis')} value={x.basis} onChange={(basis) => setX((o) => ({ ...o, basis }))} options={[{ value: 'soll', label: t('vt_soll') }, { value: 'ist', label: t('vt_ist') }]} />}</Field>
    <Switch checked={x.extended} onChange={(extended) => setX((o) => ({ ...o, extended }))} label={t('vt_r_ext')} hint={t('vt_r_ext_h')} />
    {x.extended && !!ask && onSend && <p className="muted">{t('el_ask')} <button type="button" className="link" onClick={() => onSend({ task: { kind: 'extension', year: ask }, name: `${t('el_k_extension')} ${ask}` })}>{t('el_ask_do')}</button></p>}
    {monthly && d.setup.ready && <Field label={t('vt_r_special', { y: year })} hint={t('vt_r_special_h')} optional>{(id) => <Num id={id} min={2} max={2} value={special} onChange={setSpecial} />}</Field>}
    <Field label={t('vt_r_since')} hint={t('vt_r_since_h')}>{(id) => <Select id={id} value={first} onChange={setSince} options={list.map((p) => ({ value: p, label: periodName(t, locale, p) }))} />}</Field>
    {(d.report?.hints.badTaxNo || !!land) && <Field label={t('vt_r_land')} hint={t('vt_r_land_h')}>{(id) => <Select<Land | ''> id={id} value={land} onChange={setLand} options={[{ value: '', label: t('vt_r_land_auto') }, ...(Object.keys(LANDS) as Land[]).map((l) => ({ value: l, label: LANDS[l] }))]} />}</Field>}
    {d.setup.ready && <p className="muted">{t('vt_r_year', { y: year })}</p>}
    <div className="actions"><Button call="vatRule" kind="primary" icon={d.setup.ready ? undefined : BadgeEuro} type="submit" busy={busy}>{t(d.setup.ready ? 'save' : 'vt_start_do')}</Button></div>
  </form>
}

function OwnDialog({ period, name, onClose }: { period: string; name: string; onClose: () => void }) {
  const { t, lang } = useT(), { busy, run } = useBusy(), [kz, setKz] = useState('81'), [amount, setAmount] = useState(''), [note, setNote] = useState(''), [each, setEach] = useState(false), f = vatField(kz)!
  return <Modal title={t('vt_own')} onClose={onClose} footer={<><Button onClick={onClose}>{t('cancel')}</Button><Button kind="primary" busy={busy} disabled={!amount || !note.trim()} onClick={() => void run(async () => { await api.vatOwn({ kz, amount, note, from: period, each }); onClose() })}>{t('add')}</Button></>}>
    <p className="muted">{t('vt_own_b')}</p>
    <Field label={t('vt_own_what')}>{(id) => <Select id={id} value={kz} onChange={setKz} options={VAT_FIELDS.filter((x) => x.own).map((x) => ({ value: x.kz, label: `${x.label[lang]} (Kz ${x.kz})` }))} />}</Field>
    <div className="grid g2"><Field label={t(f.unit === 'net' ? 'vt_own_net' : 'vt_own_tax')}>{(id) => <Num id={id} min={2} max={2} value={amount} onChange={setAmount} />}</Field><Field label={t('note')}>{(id) => <Text id={id} value={note} placeholder={t('vt_own_ph')} onChange={(e) => setNote(e)} />}</Field></div>
    <Switch checked={each} onChange={setEach} label={t('vt_own_each')} hint={t('vt_own_each_h', { p: name })} />
  </Modal>
}
