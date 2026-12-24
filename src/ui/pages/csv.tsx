import { useState } from 'react'
import { FileSpreadsheet } from 'lucide-react'
import type { ContactRow, ImportKind, Mapping, ProductRow } from '../../core/csv.ts'
import type { CsvPreview } from '../../service/csvimport.ts'
import { unitLabel } from '../../core/units.ts'
import { api } from '../api.ts'
import { Button, Drop, Field, fmtEur, Modal, Select, Switch, useBusy, useToast } from '../ui.tsx'
import { useT, type Key } from '../i18n/index.ts'

const LABEL: Record<ImportKind, Record<string, Key>> = {
  contact: { name: 'c_company', customerNo: 'c_no', contactName: 'c_person', firstName: 'csv_first', lastName: 'csv_last', street: 'c_street', houseNo: 'csv_house', street2: 'c_street2', zip: 'c_zip', city: 'c_city', country: 'c_country', email: 'c_email', phone: 'c_phone', vatId: 'c_vat', taxNumber: 'c_taxno', iban: 'c_iban', bic: 'c_bic', leitwegId: 'c_leitweg', note: 'note' },
  product: { name: 'ed_line_name', articleNo: 'ed_article', description: 'ed_desc', unit: 'ed_unit', price: 'p_price', grossPrice: 'csv_gross', tax: 'ed_taxcase', gtin: 'p_gtin', content: 'p_content', deposit: 'p_deposit', group: 'p_group', stock: 'sk_have', minStock: 'sk_min', cost: 'sk_cost' },
}
/** Liste ablegen, kurz ansehen, übernehmen. Die Spalten ordnet das Programm selbst zu, ändern lässt sich alles. */
export function CsvImport({ kind, onClose }: { kind: ImportKind; onClose: () => void }) {
  const { t, lang, taxLabel } = useT(), toast = useToast(), { busy, run } = useBusy(), [file, setFile] = useState<Uint8Array>(), [p, setP] = useState<CsvPreview>(), [update, setUpdate] = useState(true)
  const read = (bytes: Uint8Array, m?: Mapping) => run(async () => { setP(await api.csvRead(kind, bytes, m)); setFile(bytes) })
  const go = () => run(async () => { const r = await api.csvImport(kind, file!, p!.mapping, update); toast.ok(t('csv_done', { a: r.added, u: r.updated })); onClose() })
  const n = p ? p.count - (update ? 0 : p.known) : 0
  return <Modal wide title={t(`csv_t_${kind}` as Key)} onClose={onClose} footer={p && <><Button onClick={onClose}>{t('cancel')}</Button><Button kind="primary" icon={FileSpreadsheet} busy={busy} disabled={!n} onClick={() => void go()}>{t('csv_go', { n })}</Button></>}>
    {!p ? <Drop title={t('csv_drop_t')} body={t('csv_drop_b')} accept=".csv,.txt,.tsv,.xlsx" onFiles={(f) => void read(f[0].bytes)} /> : <>
      <p><b>{t('csv_found', { n: p.count })}</b>{!!p.known && <span className="muted">, {t('csv_known', { n: p.known })}</span>}{!!p.skipped && <span className="muted">. {t('csv_skipped', { n: p.skipped })}</span>}</p>
      <div className="table-wrap"><table className="table small"><tbody>{p.sample.map((x, i) => (kind === 'contact' ? <Contact key={i} c={x as ContactRow} /> : <tr key={i}><td><b>{x.name}</b>{x.description && <small>{x.description.slice(0, 80)}</small>}</td><td>{(x as ProductRow).articleNo}</td><td>{unitLabel((x as ProductRow).unit, lang)}</td><td>{taxLabel((x as ProductRow).taxCase)}</td><td className="num">{fmtEur((x as ProductRow).price)}</td></tr>))}</tbody></table></div>
      {!!p.known && <Switch checked={update} onChange={setUpdate} label={t('csv_update')} />}
      <details className="more" open={p.mapping.name < 0 && (p.mapping.lastName ?? -1) < 0}><summary>{t('csv_columns')}</summary><div className="grid g3">{Object.entries(LABEL[kind]).map(([f, label]) => <Field key={f} label={t(label)}>{(id) => <Select id={id} value={String(p.mapping[f])} onChange={(v) => void read(file!, { ...p.mapping, [f]: Number(v) })} options={[{ value: '-1', label: t('csv_none') }, ...p.head.map((h, i) => ({ value: String(i), label: h || String(i + 1) }))]} />}</Field>)}</div></details>
    </>}
  </Modal>
}
const Contact = ({ c }: { c: ContactRow }) => <tr><td><b>{c.name}</b>{c.contactName && <small>{c.contactName}</small>}</td><td>{[c.street, [c.zip, c.city].filter(Boolean).join(' '), c.country !== 'DE' && c.country].filter(Boolean).join(', ')}</td><td>{c.email}</td><td className="tight">{c.customerNo}</td></tr>
