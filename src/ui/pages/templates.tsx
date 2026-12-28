import { useEffect, useMemo, useState } from 'react'
import { ArrowDown, ArrowLeft, ArrowUp, Download, Pencil, Plus, Star, Trash2, Upload } from 'lucide-react'
import type { Company, DocData, DocKind } from '../../core/types.ts'
import type { AppState } from '../../service/types.ts'
import type { Template } from '../../pdf/template.ts'
import { api } from '../api.ts'
import { ImageField } from '../forms.tsx'
import { Area, Button, cx, Field, IconButton, Num, Page, Segmented, Select, Switch, Text, useBusy, useDebounced, useLoad, useToast } from '../ui.tsx'
import { PdfView } from '../pdf.tsx'
import { sampleDoc } from '../sample.ts'
import { useT, type Key } from '../i18n/index.ts'
import type { Go } from '../app.tsx'

function Thumb({ tpl, doc, company }: { tpl: Template; doc: DocData; company?: Company }) {
  const { data } = useLoad(() => api.docPreview({ ...doc, templateId: tpl.id }, tpl.builtin ? undefined : tpl, company), [tpl, doc, company], true)
  return <PdfView bytes={data} maxPages={1} />
}
export function TemplateThumbs({ value, onChange, company, doc }: { value: string; onChange: (id: string) => void; company?: Company; doc?: DocData }) {
  const { data } = useLoad(() => api.templates()), sample = useMemo(() => sampleDoc(company?.smallBusiness), [company?.smallBusiness]), { t } = useT()
  return <div className="thumbs" role="radiogroup" aria-label={t('ed_template')}>{data?.map((x) => <button key={x.id} type="button" role="radio" aria-checked={x.id === value} aria-label={x.name} className={cx('thumb', x.id === value && 'on')} onClick={() => onChange(x.id)}><Thumb tpl={x} doc={doc?.lines[0]?.name ? doc : sample} company={company} /><span>{x.name}</span></button>)}</div>
}
export function Templates({ state }: { state: AppState; go: Go }) {
  const { t } = useT(), toast = useToast(), { run } = useBusy(), { data } = useLoad(() => api.templates()), [edit, setEdit] = useState<Template | null>(null), doc = useMemo(() => sampleDoc(state.company!.smallBusiness), [])
  if (edit) return <TemplateEditor tpl={edit} onClose={() => setEdit(null)} />
  const card = (x: Template) => { const def = state.prefs.defaultTemplate === x.id; return <div key={x.id} className="tpl"><button type="button" className="frame" onClick={() => setEdit(x)} aria-label={`${t('tp_customize')}: ${x.name}`}><Thumb tpl={x} doc={doc} /></button><header><b>{x.name}</b>{def ? <span className="badge good">{t('tp_default')}</span> : <IconButton icon={Star} label={t('tp_make_default')} onClick={() => void run(() => api.prefsSave({ defaultTemplate: x.id }))} />}</header><div className="actions"><Button small icon={Pencil} onClick={() => setEdit(x)}>{t(x.builtin ? 'tp_customize' : 'edit')}</Button><IconButton icon={Download} label={t('tp_export')} onClick={() => void run(async () => { const p = await api.templateExport(x.id); if (p) toast.ok(t('file_saved', { p })) })} />{!x.builtin && <IconButton icon={Trash2} label={t('delete')} onClick={() => void run(() => api.templateDelete(x.id))} />}</div></div> }
  const fresh = () => { const base = data!.find((x) => x.id === state.prefs.defaultTemplate) ?? data![0]; setEdit({ ...base, id: '', builtin: false, name: t('tp_new_name'), defaultFor: [] }) }
  const own = data?.filter((x) => !x.builtin) ?? []
  return <Page title={t('tp_t')} actions={<><Button icon={Upload} onClick={() => void run(() => api.templateImport())}>{t('tp_import')}</Button><Button kind="primary" icon={Plus} disabled={!data} onClick={fresh}>{t('tp_new')}</Button></>}>
    {!!own.length && <section className="grid"><h2>{t('tp_own')}</h2><div className="tpl-grid">{own.map(card)}</div></section>}
    <section className="grid">{!!own.length && <h2>{t('tp_builtin')}</h2>}<div className="tpl-grid">{data?.filter((x) => x.builtin).map(card)}</div></section>
  </Page>
}
const ACCENTS = ['#0b6e4f', '#1f3a5f', '#1a1d21', '#b4530a', '#5b3a78', '#a3221d', '#0f6b7a', '#7a5c00']
const KINDS: DocKind[] = ['invoice', 'quote', 'order', 'delivery', 'partial', 'final', 'cancellation', 'correction', 'credit_note', 'self_billing', 'proforma']
function TemplateEditor({ tpl, onClose }: { tpl: Template; onClose: () => void }) {
  const { t } = useT(), toast = useToast(), { busy, run } = useBusy(), [x, setX] = useState<Template>(() => (tpl.builtin ? { ...tpl, id: '', name: `${tpl.name} 2`, builtin: false } : tpl)), u = (p: Partial<Template>) => setX((o) => ({ ...o, ...p }))
  const slow = useDebounced(x, 250), doc = useMemo(() => sampleDoc(), []), { data: pdf } = useLoad(() => api.docPreview(doc, slow), [slow], true)
  useEffect(() => { document.querySelector('.ed-form')?.scrollTo(0, 0) }, [])
  const save = () => run(async () => { const s = await api.templateSave(x); setX(s); toast.ok(t(tpl.builtin && !x.id ? 'tp_saved_copy' : 'saved')) })
  const seg = <K extends string>(label: Key, value: K, opts: readonly K[], prefix: string, on: (v: K) => void) => <Field label={t(label)}>{() => <Segmented label={t(label)} value={value} onChange={on} options={opts.map((v) => ({ value: v, label: t(`${prefix}_${v}` as Key) }))} />}</Field>
  const move = (i: number, by: number) => { const b = [...x.blocks], [y] = b.splice(i, 1); b.splice(i + by, 0, y); u({ blocks: b }) }
  return <div className="editor">
    <div className="ed-form">
      <header className="ed-head"><IconButton icon={ArrowLeft} label={t('back')} onClick={onClose} /><h1>{x.name}</h1><Button kind="primary" busy={busy} style={{ marginLeft: 'auto' }} onClick={() => void save()}>{t('save')}</Button></header>
      <div>
        <details className="more" open><summary>{t('tp_g_look')}</summary><div>
          <Field label={t('tp_name')}>{(id) => <Text id={id} value={x.name} onChange={(name) => u({ name })} />}</Field>
          <Field label={t('tp_layout')}>{(id) => <Select id={id} value={x.layout} onChange={(layout) => u({ layout })} options={[{ value: 'classic', label: 'Klassisch (DIN 5008)' }, { value: 'modern', label: 'Modern' }, { value: 'minimal', label: 'Minimal' }, { value: 'craft', label: 'Handwerk' }, { value: 'compact', label: 'Kompakt' }]} />}</Field>
          <Field label={t('tp_accent')}>{(id) => <div className="swatches">{ACCENTS.map((c) => <button key={c} type="button" className={cx('swatch', x.accent === c && 'on')} style={{ background: c }} aria-label={c} aria-pressed={x.accent === c} onClick={() => u({ accent: c })} />)}<input id={id} type="color" value={x.accent} onChange={(e) => u({ accent: e.target.value })} /></div>}</Field>
          <div className="grid g2"><Field label={t('tp_font')}>{(id) => <Select id={id} value={x.font} onChange={(font) => u({ font })} options={[{ value: 'inter', label: 'Inter' }, { value: 'source-sans', label: 'Source Sans' }, { value: 'plex-sans', label: 'IBM Plex Sans' }, { value: 'source-serif', label: 'Source Serif' }]} />}</Field><Field label={t('tp_size')}>{(id) => <Num id={id} max={1} value={String(x.fontSize)} onChange={(v) => { const n = Number(v); if (n >= 7.5 && n <= 12) u({ fontSize: n }) }} />}</Field></div>
        </div></details>
        <details className="more" open><summary>{t('tp_g_head')}</summary><div>
          <Field label={t('tp_logo')}>{() => <ImageField value={x.logo.data} label={x.logo.data ? undefined : t('select')} set={(data) => u({ logo: { ...x.logo, data } })} />}</Field>
          {seg('tp_logo_pos', x.logo.position, ['left', 'center', 'right'] as const, 'pos', (position) => u({ logo: { ...x.logo, position } }))}
          <Field label={`${t('tp_logo_h')}: ${x.logo.height}`}>{(id) => <input id={id} type="range" min={6} max={40} value={x.logo.height} onChange={(e) => u({ logo: { ...x.logo, height: Number(e.target.value) } })} />}</Field>
          <Field label={t('tp_letterhead')} optional>{() => <ImageField value={x.letterhead} label={t('select')} set={(letterhead) => u({ letterhead })} />}</Field>
          <Switch checked={x.showCompanyHeader} onChange={(showCompanyHeader) => u({ showCompanyHeader })} label={t('tp_header')} />
          {seg('tp_info', x.info, ['right', 'row'] as const, 'info', (info) => u({ info }))}
          <Switch checked={x.foldMarks} onChange={(foldMarks) => u({ foldMarks })} label={t('tp_fold')} />
        </div></details>
        <details className="more" open><summary>{t('tp_g_table')}</summary><div>
          {seg('tp_table', x.table, ['lines', 'striped', 'grid', 'clean'] as const, 'tb', (table) => u({ table }))}
          <Field label={t('tp_columns')}>{() => <div className="checks">{(['pos', 'articleNo', 'unit', 'discount', 'tax'] as const).map((c) => <button key={c} type="button" className={cx('chip', x.columns[c] && 'on')} aria-pressed={x.columns[c]} onClick={() => u({ columns: { ...x.columns, [c]: !x.columns[c] } })}>{t(`col_${c}` as Key)}</button>)}</div>}</Field>
          <Switch checked={x.totalsBox} onChange={(totalsBox) => u({ totalsBox })} label={t('tp_totalsbox')} />
        </div></details>
        <details className="more" open><summary>{t('tp_g_pay')}</summary><div>
          <Switch checked={x.giro.enabled} onChange={(enabled) => u({ giro: { ...x.giro, enabled } })} label={t('tp_giro')} hint={t('tp_giro_h')} />
          {x.giro.enabled && <>{seg('tp_logo_pos', x.giro.position, ['left', 'right'] as const, 'pos', (position) => u({ giro: { ...x.giro, position } }))}<Field label={`${t('tp_giro_size')}: ${x.giro.size}`}>{(id) => <input id={id} type="range" min={20} max={45} value={x.giro.size} onChange={(e) => u({ giro: { ...x.giro, size: Number(e.target.value) } })} />}</Field></>}
          <Switch checked={x.showBankBox} onChange={(showBankBox) => u({ showBankBox })} label={t('tp_bank')} />
        </div></details>
        <details className="more"><summary>{t('tp_g_text')}</summary><div><Field label={t('ed_intro')} optional>{(id) => <Area id={id} value={x.intro} onChange={(intro) => u({ intro })} />}</Field><Field label={t('ed_closing')} optional>{(id) => <Area id={id} value={x.closing} onChange={(closing) => u({ closing })} />}</Field></div></details>
        <details className="more"><summary>{t('tp_g_foot')}</summary><div>
          <Switch checked={x.footer.enabled} onChange={(enabled) => u({ footer: { ...x.footer, enabled } })} label={t('tp_footer')} />
          {x.footer.enabled && <><div className="checks">{(['address', 'contact', 'bank', 'legal'] as const).map((c) => { const on = x.footer.columns.includes(c); return <button key={c} type="button" className={cx('chip', on && 'on')} aria-pressed={on} onClick={() => u({ footer: { ...x.footer, columns: (['address', 'contact', 'bank', 'legal'] as const).filter((k) => (k === c ? !on : x.footer.columns.includes(k))) } })}>{t(`fc_${c}` as Key)}</button> })}</div><Field label={t('tp_footer_text')} optional>{(id) => <Text id={id} value={x.footer.text} onChange={(text) => u({ footer: { ...x.footer, text: text || undefined } })} />}</Field></>}
          <Switch checked={x.pageNumbers} onChange={(pageNumbers) => u({ pageNumbers })} label={t('tp_pages')} />
        </div></details>
        <details className="more"><summary>{t('tp_order')}</summary><div><ul className="order">{x.blocks.map((b, i) => <li key={b}><span>{t(`bl_${b}` as Key)}</span><span><IconButton icon={ArrowUp} label={t('ed_up')} disabled={i === 0 || (b === 'totals' && x.blocks[i - 1] === 'table')} onClick={() => move(i, -1)} /><IconButton icon={ArrowDown} label={t('ed_down')} disabled={i === x.blocks.length - 1 || (b === 'table' && x.blocks[i + 1] === 'totals')} onClick={() => move(i, 1)} /></span></li>)}</ul><p className="muted">{t('tp_required')}</p></div></details>
        <details className="more"><summary>{t('tp_defaultfor')}</summary><div><div className="checks">{KINDS.map((k) => { const on = x.defaultFor.includes(k); return <button key={k} type="button" className={cx('chip', on && 'on')} aria-pressed={on} onClick={() => u({ defaultFor: on ? x.defaultFor.filter((o) => o !== k) : [...x.defaultFor, k] })}>{t(`k_${k}` as Key)}</button> })}</div></div></details>
      </div>
    </div>
    <div className="ed-side" style={{ gridTemplateRows: 'minmax(0, 1fr)' }}><div className="ed-paper"><PdfView bytes={pdf} /></div></div>
  </div>
}
