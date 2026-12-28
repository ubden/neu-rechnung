import { useState } from 'react'
import { FileSpreadsheet, Package, Plus, Users } from 'lucide-react'
import type { AppState, Contact, ContactUse, Product, ProductRow } from '../../service/types.ts'
import type { EFormat, Party, TaxCase } from '../../core/types.ts'
import { isEmail } from '../../core/ids.ts'
import { dec } from '../../core/calc.ts'
import { basePrice, byCode, CONTENT, grossOf, netOf, shelf, type ContentUnit } from '../../core/goods.ts'
import { ossCase, TAX, taxOf } from '../../core/tax.ts'
import { abroadInEu, EU_RATES } from '../../core/eu-rates.ts'
import { unitLabel, UNITS } from '../../core/units.ts'
import { api } from '../api.ts'
import { PartyFields } from '../forms.tsx'
import { partyOf } from '../sample.ts'
import { Area, Button, Empty, Field, cx, fmtEur, fmtNum, Modal, Num, Page, Select, Switch, Text, useBusy, useLoad, useToast } from '../ui.tsx'
import { useT, type Key } from '../i18n/index.ts'
import { CsvImport } from './csv.tsx'

/** Ohne Belege wird der Kunde gelöscht, sonst verschwindet er nur aus der Liste. */
function RemoveContact({ id, name, use, onBack, onDone }: { id: number; name: string; use: ContactUse; onBack: () => void; onDone: () => void }) {
  const { t } = useT(), { busy, run } = useBusy(), toast = useToast(), open = (['drafts', 'recurring', 'times', 'measures'] as const).filter((k) => use[k]), what = use.final ? 'keep' : open.length ? 'open' : 'del'
  const hide = () => run(async () => { await api.contactArchive(id); onDone() }), erase = () => run(async () => { await api.contactDelete(id); toast.ok(t('c_del_ok')); onDone() })
  return <Modal title={t(`c_${what}_t`)} onClose={onBack} footer={<><Button onClick={onBack}>{t('cancel')}</Button>{what === 'del' ? <Button kind="danger" busy={busy} onClick={() => void erase()}>{t('delete')}</Button> : <Button busy={busy} onClick={() => void hide()}>{t('c_archive')}</Button>}</>}>
    <p>{what === 'open' ? t('c_open_b', { n: name, l: open.map((k) => `${t(`c_u_${k}`)} (${use[k]})`).join(', ') }) : t(`c_${what}_b`, { n: name })}</p>{what !== 'keep' && <p className="muted">{t(what === 'open' ? 'c_open_h' : 'c_del_bak')}</p>}
  </Modal>
}
export function ContactDialog({ initial, onClose, onSaved, compact, supplier }: { initial: Partial<Contact>; onClose: () => void; onSaved: (c: Contact) => void; compact?: boolean; supplier?: boolean }) {
  const { t } = useT(), { busy, run } = useBusy(), [full, setFull] = useState(!compact), [use, setUse] = useState<ContactUse | null>(null), [x, set] = useState<Partial<Contact>>({ country: 'DE', name: '', ...initial })
  const save = () => run(async () => { onSaved(await api.contactSave(x as Contact)) })
  if (use) return <RemoveContact id={x.id!} name={initial.name || x.name || ''} use={use} onBack={() => setUse(null)} onDone={onClose} />
  return <Modal title={x.id ? x.name || t('edit') : t('c_new')} onClose={onClose} footer={<>{x.id !== undefined && <Button call="contactDelete" kind="ghost" className="danger" style={{ marginRight: 'auto' }} onClick={() => void run(async () => setUse(await api.contactUse(x.id!)))}>{t('delete')}</Button>}<Button onClick={onClose}>{t('cancel')}</Button><Button call="contactSave" kind="primary" busy={busy} disabled={!x.name?.trim()} onClick={() => void save()}>{t('save')}</Button></>}>
    <PartyFields p={partyOf(x as Party)} set={(p) => set({ id: x.id, eformat: x.eformat, note: x.note, cc: x.cc, ...p })} compact={!full} supplier={supplier} />
    {full ? <div className="grid g2"><Field label={t('c_format')}>{(id) => <Select<EFormat | ''> id={id} value={x.eformat ?? ''} onChange={(v) => set({ ...x, eformat: v || undefined })} options={[{ value: '', label: t('tp_default') }, ...(['zugferd', 'xrechnung-cii', 'xrechnung-ubl', 'pdf'] as const).map((v) => ({ value: v, label: t(`f_${v}` as Key) }))]} />}</Field><Field label={t('c_cc')} optional hint={t('c_cc_h')} error={x.cc?.split(/[;,]/).some((m) => m.trim() && !isEmail(m.trim())) ? t('e_email_invalid') : undefined}>{(id) => <Text id={id} value={x.cc} onChange={(v) => set({ ...x, cc: v || undefined })} />}</Field><Field label={t('note')} optional className="span2">{(id) => <Area id={id} rows={2} value={x.note} onChange={(v) => set({ ...x, note: v || undefined })} />}</Field></div>
      : <button type="button" className="link" onClick={() => setFull(true)}>{t('ed_more')}</button>}
  </Modal>
}
export function Contacts() {
  const { t } = useT(), [importing, setImporting] = useState(false), [q, setQ] = useState(''), [edit, setEdit] = useState<Partial<Contact> | null>(null), { data } = useLoad(() => api.contacts())
  const s = q.trim().toLocaleLowerCase('de'), list = (data ?? []).filter((c) => !s || `${c.name} ${c.city ?? ''} ${c.customerNo ?? ''} ${c.email ?? ''}`.toLocaleLowerCase('de').includes(s))
  return <Page title={t('nav_contacts')} actions={<><Button call="csvImport" icon={FileSpreadsheet} onClick={() => setImporting(true)}>{t('csv_btn')}</Button><Button call="contactSave" kind="primary" icon={Plus} onClick={() => setEdit({})}>{t('c_new')}</Button></>}>
    {data && !data.length ? <Empty call="contactSave" icon={Users} title={t('c_empty_t')} body={t('c_empty_b')} /> : <><div className="toolbar"><Text type="search" className="search" placeholder={t('search')} aria-label={t('search')} value={q} onChange={setQ} /></div>
      <div className="table-wrap"><table className="table"><thead><tr><th>{t('name')}</th><th>{t('c_city')}</th><th>{t('c_email')}</th><th>{t('c_no')}</th></tr></thead><tbody>{list.map((c) => <tr key={c.id} className="go" tabIndex={0} onClick={() => setEdit(c)} onKeyDown={(e) => { if (e.key === 'Enter') setEdit(c) }}><td><b>{c.name}</b>{c.contactName && <small>{c.contactName}</small>}</td><td>{[c.zip, c.city].filter(Boolean).join(' ')}</td><td>{c.email}</td><td className="tight">{c.customerNo}</td></tr>)}{!list.length && <tr><td colSpan={4} className="muted">{t('no_match')}</td></tr>}</tbody></table></div></>}
    {importing && <CsvImport kind="contact" onClose={() => setImporting(false)} />}
    {edit && <ContactDialog initial={edit} onClose={() => setEdit(null)} onSaved={() => setEdit(null)} />}
  </Page>
}
/** Steuerfälle zur Auswahl. Geht die Ware an ein anderes EU-Land, stehen dessen Sätze vorn. */
export const useTaxOptions = (land?: string, used?: TaxCase) => { const { taxLabel } = useT(), far = abroadInEu(land) ? EU_RATES[land].map((r) => ossCase(land, r)) : []; return [...new Set<TaxCase>([...far, ...(Object.keys(TAX) as TaxCase[]), ...(used ? [used] : [])])].map((k) => ({ value: k, label: taxLabel(k) })) }
/** Ohne die Handelsmodule bleibt das Formular so kurz wie vorher. */
export function ProductDialog({ initial, state, onClose, onSaved }: { initial: Partial<ProductRow>; state: AppState; onClose: () => void; onSaved: (p: Product) => void }) {
  const { t, lang } = useT(), { busy, run } = useBusy(), tax = useTaxOptions(), [x, set] = useState<Partial<Product>>({ name: '', unit: 'C62', price: '', taxCase: state.company!.smallBusiness ? 'KU' : 'S19', ...initial })
  const on = (m: 'stock' | 'labels' | 'quick_sale') => state.prefs.modules.includes(m), goods = on('stock') || on('labels') || on('quick_sale'), work = !!x.labor || state.prefs.modules.includes('measure'), taxed = dec(taxOf(x.taxCase!).rate).gt(0), { data: all } = useLoad(() => (goods ? api.products() : Promise.resolve([])), [goods]), groups = [...new Set((all ?? []).map((p) => p.group).filter((g): g is string => !!g))], [unit, setUnit] = useState<ContentUnit>(x.content?.unit ?? 'GRM')
  const base = x.price ? basePrice({ price: x.price, gross: x.gross, taxCase: x.taxCase!, content: x.content }) : null, content = (qty: string, u: ContentUnit) => { setUnit(u); set({ ...x, content: dec(qty).gt(0) ? { qty, unit: u } : undefined }) }
  // Ein Scanner schickt nach dem Code ein Enter. Das darf den Artikel nicht schon speichern.
  const scanned = (e: React.KeyboardEvent<HTMLInputElement>) => { if (e.key === 'Enter') { e.preventDefault(); const l = [...e.currentTarget.form ?? e.currentTarget.closest('.modal-body')!.querySelectorAll('input')] as HTMLElement[]; l[l.indexOf(e.currentTarget) + 1]?.focus() } }
  return <Modal title={x.id ? x.name! : t(goods ? 'p_new_goods' : 'p_new')} onClose={onClose} footer={<>{x.id !== undefined && <Button call="productArchive" kind="ghost" className="danger" style={{ marginRight: 'auto' }} onClick={() => void run(async () => { await api.productArchive(x.id!); onClose() })}>{t('c_archive')}</Button>}<Button onClick={onClose}>{t('cancel')}</Button><Button call="productSave" kind="primary" busy={busy} disabled={!x.name?.trim()} onClick={() => void run(async () => { onSaved(await api.productSave(x as Product)) })}>{t('save')}</Button></>}>
    <div className="grid g3">
      <Field label={t('ed_line_name')} className="span3">{(id) => <Text id={id} autoFocus value={x.name} onChange={(v) => set({ ...x, name: v })} />}</Field>
      <Field label={t(taxed ? 'p_price' : 'sa_price')}>{(id) => <Num id={id} min={2} max={taxed ? 4 : 6} value={x.price} onChange={(v) => set({ ...x, price: v, gross: undefined })} />}</Field>
      {taxed && <Field label={t('p_gross')}>{(id) => <Num id={id} min={2} max={2} value={x.gross ?? (x.price ? grossOf(x.price, x.taxCase!) : '')} onChange={(v) => set({ ...x, gross: v || undefined, price: v ? netOf(v, x.taxCase!) : '' })} />}</Field>}
      <Field label={t('ed_unit')}>{(id) => <Select id={id} value={x.unit!} onChange={(v) => set({ ...x, unit: v })} options={UNITS.map((u) => ({ value: u.code, label: u[lang] }))} />}</Field>
      <Field label={t('ed_article')} optional>{(id) => <Text id={id} value={x.articleNo} onChange={(v) => set({ ...x, articleNo: v || undefined })} />}</Field>
      <Field label={t('ed_taxcase')} className={taxed ? 'span2' : 'span3'}>{(id) => <Select id={id} value={x.taxCase!} onChange={(v) => set({ ...x, taxCase: v, ...(x.gross ? (dec(taxOf(v).rate).gt(0) ? { price: netOf(x.gross, v) } : { price: x.gross, gross: undefined }) : {}) })} options={tax} />}</Field>
      {goods && <><Field label={t('p_gtin')} optional>{(id) => <Text id={id} inputMode="numeric" value={x.gtin} placeholder={t('p_gtin_ph')} onKeyDown={scanned} onChange={(v) => set({ ...x, gtin: v || undefined })} />}</Field>
      <Field label={t('p_content')} optional hint={base ? t('p_base', { d: `${fmtEur(base.price)} / ${unitLabel(base.unit, lang)}` }) : undefined}>{(id) => <div className="pair"><Num id={id} max={3} value={x.content?.qty} onChange={(v) => content(v, unit)} /><Select aria-label={t('ed_unit')} value={unit} onChange={(v) => content(x.content?.qty ?? '', v)} options={(Object.keys(CONTENT) as ContentUnit[]).map((u) => ({ value: u, label: unitLabel(u, lang) }))} /></div>}</Field>
      <Field label={t('p_deposit')} optional>{(id) => <Num id={id} min={2} max={2} value={x.deposit} onChange={(v) => set({ ...x, deposit: dec(v).gt(0) ? v : undefined })} />}</Field>
      <Field label={t('p_group')} optional className="span3">{(id) => <><Text id={id} list={`${id}g`} value={x.group} onChange={(v) => set({ ...x, group: v || undefined })} /><datalist id={`${id}g`}>{groups.map((g) => <option key={g} value={g} />)}</datalist></>}</Field></>}
      {on('stock') && <><div className="span3"><Switch checked={!!x.stock} onChange={(v) => set({ ...x, stock: v || undefined })} label={t('p_stock')} hint={t('p_stock_h')} /></div>{x.stock && <><Field label={t('sk_min')} optional>{(id) => <Num id={id} max={3} value={x.minStock} onChange={(v) => set({ ...x, minStock: v || undefined })} />}</Field><Field label={t('sk_cost')} optional className="span2">{(id) => <Num id={id} min={2} max={4} value={x.cost} onChange={(v) => set({ ...x, cost: v || undefined })} />}</Field></>}</>}
      {work && !['HUR', 'MIN'].includes(x.unit!) && <Field label={t('ed_labor')} optional hint={t('p_labor_h')} className="span3">{(id) => <Num id={id} max={2} value={x.labor} onChange={(v) => set({ ...x, labor: dec(v).gt(0) ? v : undefined })} />}</Field>}
      <Field label={t('ed_desc')} optional className="span3">{(id) => <Area id={id} value={x.description} onChange={(v) => set({ ...x, description: v || undefined })} />}</Field>
    </div>
  </Modal>
}
export function Products({ state }: { state: AppState }) {
  const { t, lang, taxLabel } = useT(), stock = state.prefs.modules.includes('stock'), goods = stock || state.prefs.modules.includes('labels') || state.prefs.modules.includes('quick_sale'), taxed = !state.company!.smallBusiness, [importing, setImporting] = useState(false), [q, setQ] = useState(''), [edit, setEdit] = useState<Partial<ProductRow> | null>(null), { data } = useLoad(() => api.products())
  const s = q.trim().toLocaleLowerCase('de'), list = (data ?? []).filter((p) => !s || `${p.name} ${p.articleNo ?? ''} ${p.gtin ?? ''} ${p.group ?? ''}`.toLocaleLowerCase('de').includes(s))
  return <Page title={t(goods ? 'nav_goods' : 'nav_products')} actions={<><Button call="productSave" icon={FileSpreadsheet} onClick={() => setImporting(true)}>{t('csv_btn')}</Button><Button call="productSave" kind="primary" icon={Plus} onClick={() => setEdit({})}>{t(goods ? 'p_new_goods' : 'p_new')}</Button></>}>
    {data && !data.length ? <Empty call="productSave" icon={Package} title={t('p_empty_t')} body={t('p_empty_b')} /> : <><div className="toolbar"><Text type="search" className="search" placeholder={t('search')} aria-label={t('search')} value={q} onChange={setQ} onKeyDown={(e) => { const p = e.key === 'Enter' && byCode(data ?? [], q); if (p) { setQ(''); setEdit(p) } }} /></div>
      <div className="table-wrap"><table className="table"><thead><tr><th>{t('name')}</th><th>{t('ed_article')}</th><th>{t('ed_unit')}</th><th>{t('ed_taxcase')}</th>{stock && <th className="num">{t('sk_have')}</th>}<th className="num">{t(taxed ? 'p_price' : 'sa_price')}</th>{taxed && <th className="num">{t('p_gross')}</th>}</tr></thead><tbody>{list.map((p) => <tr key={p.id} className="go" tabIndex={0} onClick={() => setEdit(p)} onKeyDown={(e) => { if (e.key === 'Enter') setEdit(p) }}><td><b>{p.name}</b>{p.description && <small>{p.description.slice(0, 90)}</small>}</td><td>{p.articleNo}{p.gtin && <small>{p.gtin}</small>}</td><td>{unitLabel(p.unit, lang)}</td><td>{taxLabel(p.taxCase)}</td>{stock && <td className="num tight">{p.onHand !== undefined && <span className={cx(dec(p.onHand).lte(p.minStock ?? 0) && 'badge warn')}>{fmtNum(p.onHand, 0, 4)}</span>}</td>}<td className="num tight">{fmtEur(p.price)}</td>{taxed && <td className="num tight">{fmtEur(shelf(p))}</td>}</tr>)}{!list.length && <tr><td colSpan={7} className="muted">{t('no_match')}</td></tr>}</tbody></table></div></>}
    {importing && <CsvImport kind="product" onClose={() => setImporting(false)} />}
    {edit && <ProductDialog initial={edit} state={state} onClose={() => setEdit(null)} onSaved={() => setEdit(null)} />}
  </Page>
}
