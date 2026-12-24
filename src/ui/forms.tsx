import { ImagePlus, Trash2 } from 'lucide-react'
import type { Company, FieldIssue, Party } from '../core/types.ts'
import { isBic, isEmail, isIban, isLeitwegId, isVatId } from '../core/ids.ts'
import { Button, Field, IconButton, pickImage, Select, Switch, Text } from './ui.tsx'
import { isKey, useT, type Key } from './i18n/index.ts'

const CODES = ['DE', 'AT', 'BE', 'BG', 'CH', 'CY', 'CZ', 'DK', 'EE', 'ES', 'FI', 'FR', 'GB', 'GR', 'HR', 'HU', 'IE', 'IT', 'LI', 'LT', 'LU', 'LV', 'MT', 'NL', 'NO', 'PL', 'PT', 'RO', 'SE', 'SI', 'SK', 'TR', 'UA', 'US']
export function useCountries() {
  const { locale } = useT(), n = new Intl.DisplayNames([locale], { type: 'region' })
  return CODES.map((c) => ({ value: c, label: n.of(c) ?? c })).sort((a, b) => (a.value === 'DE' ? -1 : b.value === 'DE' ? 1 : a.label.localeCompare(b.label)))
}
/** Text zu einem Prüfhinweis; bei reinen Prädikaten wird der Feldname vorangestellt. */
export function useIssue() {
  const { t } = useT()
  return (i: FieldIssue, withField = true): string => {
    const k = `i_${i.code}`, text = isKey(k) ? t(k, i.params) : i.code
    if (!withField || /^[A-ZÄÖÜ„"0-9§]/.test(text)) return text
    const [a, b, c] = i.field.split('.'), F: Record<string, Key> = { name: 'c_company', street: 'c_street', zip: 'c_zip', city: 'c_city', email: 'c_email', vatId: 'c_vat', taxNumber: 'c_taxno', phone: 'c_phone', iban: 'c_iban', bic: 'c_bic', country: 'c_country', leitwegId: 'c_leitweg', contactName: 'co_contact', creditorId: 'co_creditor', dueDate: 'ed_due', date: 'ed_date', mandateRef: 'ed_mandate', skonto: 'ed_skonto', qty: 'ed_qty', discountPct: 'ed_discount', unitPrice: 'ed_price', serviceDate: 'ed_service' }
    if (a === 'lines' && b) return `${t('line_n', { n: Number(b) + 1 })}: ${t(c === 'name' ? 'ed_line_name' : F[c] ?? 'ed_lines')} ${text}`
    const owner = a === 'company' ? `${t('company_prefix')}: ` : a === 'partner' ? `${t('partner')}: ` : ''
    return `${owner}${t(F[b ?? a] ?? 'ed_lines')} ${text}`
  }
}
export function PartyFields({ p, set, supplier, compact }: { p: Party; set: (x: Party) => void; supplier?: boolean; compact?: boolean }) {
  const { t } = useT(), countries = useCountries(), u = (k: keyof Party) => (v: string) => set({ ...p, [k]: v || undefined })
  return <div className="grid g2">
    <Field label={t('c_company')} className="span2">{(id) => <Text id={id} value={p.name} onChange={(v) => set({ ...p, name: v })} autoFocus />}</Field>
    <Field label={t('c_street')} className="span2">{(id) => <Text id={id} value={p.street} onChange={u('street')} />}</Field>
    <div className="zipcity"><Field label={t('c_zip')}>{(id) => <Text id={id} value={p.zip} onChange={u('zip')} />}</Field><Field label={t('c_city')}>{(id) => <Text id={id} value={p.city} onChange={u('city')} />}</Field></div>
    <Field label={t('c_country')}>{(id) => <Select id={id} value={p.country || 'DE'} onChange={(v) => set({ ...p, country: v })} options={countries} />}</Field>
    <Field label={t('c_email')} error={p.email && !isEmail(p.email) ? t('i_email_invalid') : undefined}>{(id) => <Text id={id} type="email" value={p.email} onChange={u('email')} />}</Field>
    <Field label={t('c_vat')} optional error={p.vatId && !isVatId(p.vatId) ? t('i_vat_invalid') : undefined}>{(id) => <Text id={id} value={p.vatId} onChange={u('vatId')} placeholder="DE123456789" />}</Field>
    <div className="span2"><Switch checked={!!p.isPrivate} onChange={(v) => set({ ...p, isPrivate: v || undefined })} label={t('c_private')} /></div>
    {(!compact || supplier) && <>
      <Field label={t('c_person')} optional>{(id) => <Text id={id} value={p.contactName} onChange={u('contactName')} />}</Field>
      <Field label={t('c_phone')} optional>{(id) => <Text id={id} value={p.phone} onChange={u('phone')} />}</Field>
      <Field label={t('c_taxno')} optional>{(id) => <Text id={id} value={p.taxNumber} onChange={u('taxNumber')} />}</Field>
      <Field label={t('c_register')} optional>{(id) => <Text id={id} value={p.registerId} onChange={u('registerId')} placeholder="HRB 12345" />}</Field>
      <Field label={t('c_iban')} optional error={p.iban && !isIban(p.iban) ? t('i_iban_invalid') : undefined}>{(id) => <Text id={id} value={p.iban} onChange={u('iban')} />}</Field>
      <Field label={t('c_bic')} optional error={p.bic && !isBic(p.bic) ? t('i_bic_invalid') : undefined}>{(id) => <Text id={id} value={p.bic} onChange={u('bic')} />}</Field>
    </>}
    {!compact && <>
      <Field label={t('c_leitweg')} optional hint={t('c_leitweg_hint')} warn={p.leitwegId && !isLeitwegId(p.leitwegId) ? t('i_leitweg_invalid') : undefined}>{(id) => <Text id={id} value={p.leitwegId} onChange={u('leitwegId')} />}</Field>
      <Field label={t('c_no')} hint={t('c_no_hint')}>{(id) => <Text id={id} value={p.customerNo} onChange={u('customerNo')} />}</Field>
      <Field label={t('c_street2')} optional className="span2">{(id) => <Text id={id} value={p.street2} onChange={u('street2')} />}</Field>
    </>}
  </div>
}
type CP = { c: Company; set: (c: Company) => void; strict?: boolean }
const upd = ({ c, set }: CP) => (k: keyof Company) => (v: string) => set({ ...c, [k]: v || undefined } as Company)
const LEGAL = ['', 'Einzelunternehmen', 'GbR', 'eGbR', 'e. K.', 'OHG', 'KG', 'UG (haftungsbeschränkt)', 'GmbH', 'GmbH & Co. KG', 'AG', 'PartG', 'e. V.', 'Freiberufler']
export function CompanyAddress(x: CP) {
  const { t } = useT(), u = upd(x), { c, set, strict } = x, countries = useCountries(), miss = (v?: string) => (strict && !v?.trim() ? t('fill_in') : undefined)
  const corp = /GmbH|UG|AG|KG|OHG|e\. K\.|eGbR/.test(c.legalForm ?? '')
  return <div className="grid g2">
    <Field label={t('c_company')} className="span2" error={miss(c.name)}>{(id) => <Text id={id} value={c.name} onChange={(v) => set({ ...c, name: v })} />}</Field>
    <Field label={t('co_legal')}>{(id) => <Select id={id} value={c.legalForm ?? ''} onChange={u('legalForm')} options={LEGAL.map((v) => ({ value: v, label: v || '–' }))} />}</Field>
    <Field label={t('c_country')}>{(id) => <Select id={id} value={c.country || 'DE'} onChange={(v) => set({ ...c, country: v })} options={countries} />}</Field>
    <Field label={t('c_street')} className="span2" error={miss(c.street)}>{(id) => <Text id={id} value={c.street} onChange={u('street')} />}</Field>
    <div className="zipcity span2"><Field label={t('c_zip')} error={miss(c.zip)}>{(id) => <Text id={id} value={c.zip} onChange={u('zip')} />}</Field><Field label={t('c_city')} error={miss(c.city)}>{(id) => <Text id={id} value={c.city} onChange={u('city')} />}</Field></div>
    {corp && <>
      <Field label={t('c_register')}>{(id) => <Text id={id} value={c.registerId} onChange={u('registerId')} placeholder="HRB 12345" />}</Field>
      <Field label={t('co_court')}>{(id) => <Text id={id} value={c.registerCourt} onChange={u('registerCourt')} placeholder="Amtsgericht …" />}</Field>
      <Field label={t('co_managers')} className="span2">{(id) => <Text id={id} value={c.managers} onChange={u('managers')} />}</Field>
    </>}
  </div>
}
export function CompanyTax(x: CP) {
  const { t } = useT(), u = upd(x), { c, set, strict } = x
  return <div className="grid">
    <div className="grid g2">
      <Field label={t('c_vat')} error={c.vatId ? (isVatId(c.vatId) ? undefined : t('i_vat_invalid')) : strict && !c.taxNumber ? t('fill_in') : undefined}>{(id) => <Text id={id} value={c.vatId} onChange={u('vatId')} placeholder="DE123456789" />}</Field>
      <Field label={t('c_taxno')} error={strict && !c.vatId && !c.taxNumber ? t('fill_in') : undefined}>{(id) => <Text id={id} value={c.taxNumber} onChange={u('taxNumber')} placeholder="12/345/67890" />}</Field>
    </div>
    <Switch checked={c.smallBusiness} onChange={(v) => set({ ...c, smallBusiness: v })} label={t('co_small')} hint={t('co_small_h')} />
    <Switch checked={c.turnoverAbove800k} onChange={(v) => set({ ...c, turnoverAbove800k: v })} label={t('co_800k')} hint={t('co_800k_h')} />
  </div>
}
export function CompanyContact(x: CP & { more?: boolean }) {
  const { t } = useT(), u = upd(x), { c, strict, more } = x, miss = (v?: string) => (strict && !v?.trim() ? t('fill_in') : undefined)
  return <div className="grid g2">
    <Field label={t('co_contact')} className="span2" error={miss(c.contactName)}>{(id) => <Text id={id} value={c.contactName} onChange={u('contactName')} />}</Field>
    <Field label={t('c_phone')} error={miss(c.phone)}>{(id) => <Text id={id} type="tel" value={c.phone} onChange={u('phone')} />}</Field>
    <Field label={t('c_email')} error={c.email && !isEmail(c.email) ? t('i_email_invalid') : miss(c.email)}>{(id) => <Text id={id} type="email" value={c.email} onChange={u('email')} />}</Field>
    <Field label={t('c_iban')} className="span2" error={(c.iban || strict) && !isIban(c.iban) ? t('i_iban_invalid') : undefined}>{(id) => <Text id={id} value={c.iban} onChange={u('iban')} placeholder="DE00 0000 0000 0000 0000 00" />}</Field>
    <Field label={t('c_bic')} optional error={c.bic && !isBic(c.bic) ? t('i_bic_invalid') : undefined}>{(id) => <Text id={id} value={c.bic} onChange={u('bic')} />}</Field>
    <Field label={t('co_bank')} optional>{(id) => <Text id={id} value={c.bankName} onChange={u('bankName')} />}</Field>
    {more && <>
      <Field label={t('co_holder')} optional>{(id) => <Text id={id} value={c.accountHolder} onChange={u('accountHolder')} />}</Field>
      <Field label={t('co_creditor')} optional>{(id) => <Text id={id} value={c.creditorId} onChange={u('creditorId')} placeholder="DE98ZZZ09999999999" />}</Field>
      <Field label={t('co_web')} optional className="span2">{(id) => <Text id={id} value={c.website} onChange={u('website')} />}</Field>
    </>}
  </div>
}
export function ImageField({ value, set, label }: { value?: string; set: (v?: string) => void; label?: string }) {
  const { t } = useT()
  return <div className="logo-box">{value && <img src={value} alt="" />}<Button icon={ImagePlus} onClick={() => void pickImage().then((v) => { if (v) set(v) })}>{label ?? t('co_logo_pick')}</Button>{value && <IconButton icon={Trash2} label={t('remove')} onClick={() => set(undefined)} />}</div>
}
