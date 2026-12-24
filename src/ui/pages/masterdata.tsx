import { useState } from 'react'
import { FileSpreadsheet, Package, Plus, Users } from 'lucide-react'
import type { AppState, Contact, Product } from '../../service/types.ts'
import type { EFormat, Party, TaxCase } from '../../core/types.ts'
import { isEmail } from '../../core/ids.ts'
import { TAX } from '../../core/tax.ts'
import { unitLabel, UNITS } from '../../core/units.ts'
import { api } from '../api.ts'
import { PartyFields } from '../forms.tsx'
import { partyOf } from '../sample.ts'
import { Area, Button, Empty, Field, fmtEur, Modal, Num, Page, Select, Text, useBusy, useLoad } from '../ui.tsx'
import { useT, type Key } from '../i18n/index.ts'
import { CsvImport } from './csv.tsx'

export function ContactDialog({ initial, onClose, onSaved, compact, supplier }: { initial: Partial<Contact>; onClose: () => void; onSaved: (c: Contact) => void; compact?: boolean; supplier?: boolean }) {
  const { t } = useT(), { busy, run } = useBusy(), [full, setFull] = useState(!compact), [x, set] = useState<Partial<Contact>>({ country: 'DE', name: '', ...initial })
  const save = () => run(async () => { onSaved(await api.contactSave(x as Contact)) })
  return <Modal title={x.id ? x.name || t('edit') : t('c_new')} onClose={onClose} footer={<>{x.id !== undefined && <Button kind="ghost" className="danger" style={{ marginRight: 'auto' }} onClick={() => void run(async () => { await api.contactArchive(x.id!); onClose() })}>{t('c_archive')}</Button>}<Button onClick={onClose}>{t('cancel')}</Button><Button kind="primary" busy={busy} disabled={!x.name?.trim()} onClick={() => void save()}>{t('save')}</Button></>}>
    <PartyFields p={partyOf(x as Party)} set={(p) => set({ id: x.id, eformat: x.eformat, note: x.note, cc: x.cc, ...p })} compact={!full} supplier={supplier} />
    {full ? <div className="grid g2"><Field label={t('c_format')}>{(id) => <Select<EFormat | ''> id={id} value={x.eformat ?? ''} onChange={(v) => set({ ...x, eformat: v || undefined })} options={[{ value: '', label: t('tp_default') }, ...(['zugferd', 'xrechnung-cii', 'xrechnung-ubl', 'pdf'] as const).map((v) => ({ value: v, label: t(`f_${v}` as Key) }))]} />}</Field><Field label={t('c_cc')} optional hint={t('c_cc_h')} error={x.cc?.split(/[;,]/).some((m) => m.trim() && !isEmail(m.trim())) ? t('e_email_invalid') : undefined}>{(id) => <Text id={id} value={x.cc} onChange={(v) => set({ ...x, cc: v || undefined })} />}</Field><Field label={t('note')} optional className="span2">{(id) => <Area id={id} rows={2} value={x.note} onChange={(v) => set({ ...x, note: v || undefined })} />}</Field></div>
      : <button type="button" className="link" onClick={() => setFull(true)}>{t('ed_more')}</button>}
  </Modal>
}
export function Contacts() {
  const { t } = useT(), [importing, setImporting] = useState(false), [q, setQ] = useState(''), [edit, setEdit] = useState<Partial<Contact> | null>(null), { data } = useLoad(() => api.contacts())
  const s = q.trim().toLocaleLowerCase('de'), list = (data ?? []).filter((c) => !s || `${c.name} ${c.city ?? ''} ${c.customerNo ?? ''} ${c.email ?? ''}`.toLocaleLowerCase('de').includes(s))
  return <Page title={t('nav_contacts')} actions={<><Button icon={FileSpreadsheet} onClick={() => setImporting(true)}>{t('csv_btn')}</Button><Button kind="primary" icon={Plus} onClick={() => setEdit({})}>{t('c_new')}</Button></>}>
    {data && !data.length ? <Empty icon={Users} title={t('c_empty_t')} body={t('c_empty_b')} /> : <><div className="toolbar"><Text type="search" className="search" placeholder={t('search')} aria-label={t('search')} value={q} onChange={setQ} /></div>
      <div className="table-wrap"><table className="table"><thead><tr><th>{t('name')}</th><th>{t('c_city')}</th><th>{t('c_email')}</th><th>{t('c_no')}</th></tr></thead><tbody>{list.map((c) => <tr key={c.id} className="go" tabIndex={0} onClick={() => setEdit(c)} onKeyDown={(e) => { if (e.key === 'Enter') setEdit(c) }}><td><b>{c.name}</b>{c.contactName && <small>{c.contactName}</small>}</td><td>{[c.zip, c.city].filter(Boolean).join(' ')}</td><td>{c.email}</td><td className="tight">{c.customerNo}</td></tr>)}{!list.length && <tr><td colSpan={4} className="muted">{t('no_match')}</td></tr>}</tbody></table></div></>}
    {importing && <CsvImport kind="contact" onClose={() => setImporting(false)} />}
    {edit && <ContactDialog initial={edit} onClose={() => setEdit(null)} onSaved={() => setEdit(null)} />}
  </Page>
}
export const useTaxOptions = () => { const { taxLabel } = useT(); return (Object.keys(TAX) as TaxCase[]).map((k) => ({ value: k, label: taxLabel(k) })) }
export function ProductDialog({ initial, small, onClose, onSaved }: { initial: Partial<Product>; small: boolean; onClose: () => void; onSaved: (p: Product) => void }) {
  const { t, lang } = useT(), { busy, run } = useBusy(), tax = useTaxOptions(), [x, set] = useState<Partial<Product>>({ name: '', unit: 'C62', price: '', taxCase: small ? 'KU' : 'S19', ...initial })
  return <Modal title={x.id ? x.name! : t('p_new')} onClose={onClose} footer={<>{x.id !== undefined && <Button kind="ghost" className="danger" style={{ marginRight: 'auto' }} onClick={() => void run(async () => { await api.productArchive(x.id!); onClose() })}>{t('c_archive')}</Button>}<Button onClick={onClose}>{t('cancel')}</Button><Button kind="primary" busy={busy} disabled={!x.name?.trim()} onClick={() => void run(async () => { onSaved(await api.productSave(x as Product)) })}>{t('save')}</Button></>}>
    <div className="grid g3">
      <Field label={t('ed_line_name')} className="span3">{(id) => <Text id={id} autoFocus value={x.name} onChange={(v) => set({ ...x, name: v })} />}</Field>
      <Field label={t('p_price')}>{(id) => <Num id={id} min={2} value={x.price} onChange={(v) => set({ ...x, price: v })} />}</Field>
      <Field label={t('ed_unit')}>{(id) => <Select id={id} value={x.unit!} onChange={(v) => set({ ...x, unit: v })} options={UNITS.map((u) => ({ value: u.code, label: u[lang] }))} />}</Field>
      <Field label={t('ed_article')} optional>{(id) => <Text id={id} value={x.articleNo} onChange={(v) => set({ ...x, articleNo: v || undefined })} />}</Field>
      <Field label={t('ed_taxcase')} className="span3">{(id) => <Select id={id} value={x.taxCase!} onChange={(v) => set({ ...x, taxCase: v })} options={tax} />}</Field>
      <Field label={t('ed_desc')} optional className="span3">{(id) => <Area id={id} value={x.description} onChange={(v) => set({ ...x, description: v || undefined })} />}</Field>
    </div>
  </Modal>
}
export function Products({ state }: { state: AppState }) {
  const { t, lang, taxLabel } = useT(), [importing, setImporting] = useState(false), [q, setQ] = useState(''), [edit, setEdit] = useState<Partial<Product> | null>(null), { data } = useLoad(() => api.products())
  const s = q.trim().toLocaleLowerCase('de'), list = (data ?? []).filter((p) => !s || `${p.name} ${p.articleNo ?? ''}`.toLocaleLowerCase('de').includes(s))
  return <Page title={t('nav_products')} actions={<><Button icon={FileSpreadsheet} onClick={() => setImporting(true)}>{t('csv_btn')}</Button><Button kind="primary" icon={Plus} onClick={() => setEdit({})}>{t('p_new')}</Button></>}>
    {data && !data.length ? <Empty icon={Package} title={t('p_empty_t')} body={t('p_empty_b')} /> : <><div className="toolbar"><Text type="search" className="search" placeholder={t('search')} aria-label={t('search')} value={q} onChange={setQ} /></div>
      <div className="table-wrap"><table className="table"><thead><tr><th>{t('name')}</th><th>{t('ed_article')}</th><th>{t('ed_unit')}</th><th>{t('ed_taxcase')}</th><th className="num">{t('p_price')}</th></tr></thead><tbody>{list.map((p) => <tr key={p.id} className="go" tabIndex={0} onClick={() => setEdit(p)} onKeyDown={(e) => { if (e.key === 'Enter') setEdit(p) }}><td><b>{p.name}</b>{p.description && <small>{p.description.slice(0, 90)}</small>}</td><td>{p.articleNo}</td><td>{unitLabel(p.unit, lang)}</td><td>{taxLabel(p.taxCase)}</td><td className="num">{fmtEur(p.price)}</td></tr>)}{!list.length && <tr><td colSpan={5} className="muted">{t('no_match')}</td></tr>}</tbody></table></div></>}
    {importing && <CsvImport kind="product" onClose={() => setImporting(false)} />}
    {edit && <ProductDialog initial={edit} small={state.company!.smallBusiness} onClose={() => setEdit(null)} onSaved={() => setEdit(null)} />}
  </Page>
}
