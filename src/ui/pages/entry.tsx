import { useEffect, useMemo, useRef, useState } from 'react'
import { FileDown, Trash2, X } from 'lucide-react'
import type { EntryDetail, EntryInput, EntryTax, IncomingDetail } from '../../service/types.ts'
import { bareName, CATEGORIES, category, GROUPS, guessCategory, nearTurn, type CategoryId } from '../../core/categories.ts'
import { dec, localToday, m2, taxIn } from '../../core/calc.ts'
import { readReceipt } from '../../core/receipt.ts'
import { guessVat, KIND_LABEL, VAT_KINDS, type VatKind } from '../../core/vat.ts'
import { PRIVATE } from '../../core/accounts.ts'
import { AccountSelect } from '../accounts.tsx'
import { api } from '../api.ts'
import { Button, Combo, cx, DateInput, Drop, Field, fmtDate, fmtEur, fmtNum, IconButton, Modal, Num, Segmented, Select, Switch, Text, useBusy, useDebounced, useLoad, useToast } from '../ui.tsx'
import { isPdfName, isPhotoName, photo, type FileIn } from '../files.ts'
import { pdfLines, PdfView } from '../pdf.tsx'
import { useT, type Key } from '../i18n/index.ts'
import { InvoiceView } from './inbox.tsx'

/** Alle Kategorien in Gruppen. Bei Geldeingängen stehen die Einnahmen vorn. */
export function CategorySelect({ value, onChange, id, inflow }: { value: CategoryId; onChange: (v: CategoryId) => void; id?: string; inflow?: boolean }) {
  const { t, lang } = useT(), groups = inflow ? [...GROUPS].sort((a, b) => Number(b === 'income') - Number(a === 'income') || Number(b === 'neutral') - Number(a === 'neutral')) : GROUPS
  return <select id={id} className="input" value={value} onChange={(e) => onChange(e.target.value as CategoryId)}>{groups.map((g) => <optgroup key={g} label={t(`cg_${g}` as Key)}>{(Object.keys(CATEGORIES) as CategoryId[]).filter((c) => category(c).group === g).map((c) => <option key={c} value={c}>{category(c).label[lang]}</option>)}</optgroup>)}</select>
}
/** Nutzungsdauer mit den üblichen Werten der AfA-Tabelle, damit niemand nachschlagen muss. */
export function YearsField({ value, onChange }: { value: number | null; onChange: (v: number | null) => void }) {
  const { t } = useT(), usual = [['xp_y_pc', 1], ['xp_y_phone', 5], ['xp_y_car', 6], ['xp_y_desk', 13]] as const
  return <Field label={t('xp_years')} hint={t('xp_years_h')}>{(id) => <><div className="checks">{usual.map(([k, n]) => <button key={k} type="button" className={cx('chip', value === n && 'on')} onClick={() => onChange(n)}>{t(k)}: {n}</button>)}</div><Num id={id} max={0} value={value === null ? '' : String(value)} onChange={(v) => onChange(v ? Number(v) : null)} /></>}</Field>
}
/** Welche Angabe zu dieser Kategorie in die Notiz gehört */
export const noteKey = (c: CategoryId): Key | null => (c === 'meals' ? 'xp_meals' : c === 'mileage' || c === 'perdiem' ? 'xp_trip' : null)
export const noteHint = (c: CategoryId): Key | null => (c === 'meals' ? 'xp_meals_h' : c === 'gifts' || c === 'gifts_over' ? 'xp_gift_h' : c === 'income' ? 'xp_income_h' : null)

/** Schuldet der Käufer die Steuer, gehört der Einkauf trotzdem in die Voranmeldung. Gefragt wird nur, wo sonst Steuer üblich wäre. */
export function NoVatField({ value, onChange, small }: { value: VatKind | ''; onChange: (v: VatKind | '') => void; small: boolean }) {
  const { t, lang } = useT()
  return <Field label={t('vt_why')} hint={value ? t(small ? 'vt_why_small' : 'vt_why_h') : undefined}>{(id) => <Select<VatKind | ''> id={id} value={value} onChange={onChange} options={[{ value: '', label: t('vt_why_none') }, ...VAT_KINDS.map((k) => ({ value: k, label: KIND_LABEL[k][lang] }))]} />}</Field>
}
/** Regelmäßige Zahlungen, bei denen die Zehn-Tage-Regel am Jahreswechsel eine Rolle spielt */
const REGULAR = new Set<CategoryId>(['rent', 'telecom', 'premises', 'fees', 'leasing', 'car_lease', 'car_tax', 'it', 'staff', 'interest', 'vat_paid', 'vat_refund'])

export type EntrySource = { id: number } | { file: FileIn } | { incomingId: number } | { blank: true }
type Mode = '19' | '7' | '0' | 'mix'
interface Form { supplier: string; number: string; date: string; dueDate: string; category: CategoryId; gross: string; mode: Mode; taxes: EntryTax[]; /** Warum keine Steuer auf dem Beleg steht */ vat: VatKind | ''; years: number | null; taxYear: number | null; note: string; iban: string; paid: boolean; paidDate: string; /** Womit bezahlt, leer für unverändert */ way: string; files: FileIn[] }
const modeOf = (l: EntryTax[]): Mode => (!l.length ? '0' : l.length === 1 && (l[0].rate === '19' || l[0].rate === '7') ? l[0].rate : 'mix')
const single = (gross: string, mode: Mode): EntryTax[] => (gross && (mode === '19' || mode === '7') ? [{ rate: mode, tax: taxIn(gross, mode) }] : [])
const blank = (): Form => ({ supplier: '', number: '', date: localToday(), dueDate: '', category: 'other', gross: '', mode: '19', taxes: [], vat: '', years: null, taxYear: null, note: '', iban: '', paid: true, paidDate: localToday(), way: '', files: [] })
const fromInput = (x: EntryInput): Form => ({ ...blank(), supplier: x.supplier, number: x.number ?? '', date: x.date, dueDate: x.dueDate ?? '', category: x.category, gross: x.gross, mode: modeOf(x.taxes ?? []), taxes: x.taxes ?? [], vat: x.vat ?? '', years: x.years ?? null, taxYear: x.taxYear ?? null, note: x.note ?? '', iban: x.iban ?? '', paid: !!x.paidDate, paidDate: x.paidDate || localToday() })
interface Loaded { form: Form; read: boolean; entry?: EntryDetail; incoming?: IncomingDetail; guessed: boolean }

async function load(src: EntrySource, own: string): Promise<Loaded> {
  if ('id' in src) {
    const entry = await api.entry(src.id), incoming = entry.incomingId === null ? undefined : await api.incomingGet(entry.incomingId)
    return { entry, incoming, read: false, guessed: true, form: { ...fromInput({ ...entry, files: [] }), paid: entry.status === 'paid', way: entry.way?.id ?? '' } }
  }
  const incoming = 'incomingId' in src ? await api.incomingGet(src.incomingId) : undefined, input = incoming ? await api.entryFrom(incoming.id) : null
  if (input) return { incoming, read: false, guessed: true, form: fromInput(input) }
  const file = 'file' in src ? src.file : incoming?.isPdf ? await api.incomingBytes(incoming.id) : undefined, form = blank()
  if ('file' in src) form.files = [src.file]
  // Eine Rechnung auf Papier oder als PDF: Text lesen, der Rest bleibt für die Eingabe leer.
  const g = file && (incoming || isPdfName(file.name)) ? readReceipt(await pdfLines(file.bytes), own, localToday()) : {}, read = !!g.gross
  const hit = guessCategory(g.supplier ?? ''), small = !g.taxes && !!g.gross
  Object.assign(form, { supplier: g.supplier ?? '', number: g.number ?? '', gross: g.gross ?? '', iban: g.iban ?? '', dueDate: g.dueDate ?? '', ...(g.date ? { date: g.date, paidDate: g.date } : {}), ...(hit ? { category: hit.category } : {}), paid: !g.dueDate })
  form.taxes = g.taxes ?? []; form.mode = g.taxes ? modeOf(g.taxes) : small ? '0' : hit?.tax ?? '19'; form.vat = form.taxes.length ? '' : g.vat ?? ''; if (form.vat) form.mode = '0'
  return { incoming, read, guessed: false, form }
}

export function EntryDialog({ src, at, more, onClose, onDone }: { src: EntrySource; at?: string; more?: boolean; onClose: () => void; onDone?: (id: number) => void }) {
  const { t } = useT(), toast = useToast(), { busy, run } = useBusy(), [l, setL] = useState<Loaded>(), [f, setF] = useState<Form>(), [ask, setAsk] = useState(false), [into, setInto] = useState<number | null>()
  const { data: known } = useLoad(() => api.suppliers()), { data: co } = useLoad(() => api.state()), touched = useRef({ cat: false, paid: false }), small = !!co?.company?.smallBusiness
  useEffect(() => { let stop = false; void api.state().then((s) => load(src, s.company?.name ?? '')).then((x) => { if (!stop) { touched.current = { cat: x.guessed, paid: x.guessed }; setL(x); setF(x.form) } }, (e: unknown) => { toast.fail(e); onClose() }); return () => { stop = true } }, [])
  // Erst kam die Zahlung vom Konto, jetzt der Beleg dazu: Beides soll ein Eintrag werden.
  const probe = useDebounced(f ? { supplier: f.supplier, gross: f.gross, date: f.date, iban: f.iban } : null, 250), late = !('id' in src) && !('blank' in src), { data: gaps } = useLoad(async () => (late && probe ? await api.entryGaps(probe) : []), [late, JSON.stringify(probe)])
  // Bekannte Lieferanten bringen ihre letzte Einordnung mit.
  const apply = (x: Form, name: string): Form => {
    if (touched.current.cat) return x
    const s = known?.find((k) => bareName(k.name) === bareName(name) && bareName(name)), g = s ? null : guessCategory(name), guessed = s ? '' : guessVat(name, g?.category)
    if (!s && !g && guessed === x.vat) return x
    const cat = s?.category ?? g?.category ?? x.category, vat = s ? s.vat : guessed, mode = l?.read ? x.mode : s ? (s.taxRate === 'mix' ? '0' : s.taxRate) : vat ? '0' : g?.tax ?? x.mode
    return { ...x, category: cat, years: s?.years ?? x.years, ...(l?.read ? (x.taxes.length || x.vat ? {} : { vat }) : { mode, vat, taxes: single(x.gross, mode) }) }
  }
  useEffect(() => { if (known && l && !l.guessed) setF((x) => (x ? apply(x, x.supplier) : x)) }, [known, l])
  if (!l || !f) return null
  const chosen = into === undefined ? gaps?.find((g) => g.sure) : gaps?.find((g) => g.id === into)
  const c = category(f.category), entry = l.entry, bank = !!entry?.bank || !!chosen, set = (x: Partial<Form>) => setF({ ...f, ...x }), taxed = c.tax !== undefined && !small, per = c.per, plain = !!per || f.category === 'perdiem'
  const tax = f.taxes.reduce((s, x) => s.plus(dec(x.tax)), dec(0)), net = dec(f.gross).minus(taxed ? tax : 0), hasVat = !!co?.prefs.modules.includes('vat'), rates = [...new Set(['19', '7', ...(hasVat && c.dir === 'out' ? ['import'] : []), ...f.taxes.map((x) => x.rate)])]
  const setCat = (v: CategoryId) => { touched.current.cat = true; const n = category(v), mode = f.mode === '0' && n.tax && n.tax !== '0' && !l.read && !entry ? n.tax : f.mode; set({ category: v, ...(n.tax === undefined ? { mode: '0', taxes: [], vat: '' } : mode !== f.mode ? { mode, taxes: single(f.gross, mode) } : {}), years: v === 'asset' ? f.years : null }) }
  const setGross = (gross: string) => set({ gross, taxes: f.mode === 'mix' ? f.taxes : single(gross, f.mode) }), setMode = (mode: Mode) => set({ mode, vat: '', taxes: mode === 'mix' ? f.taxes : single(f.gross, mode) })
  const setDate = (date: string) => set({ date, ...(touched.current.paid || entry ? {} : { paidDate: date }) })
  const when = bank ? (entry ?? chosen)!.paidDate ?? '' : f.paid ? f.paidDate : '', own = Number(when.slice(0, 4)), turn = when ? nearTurn(when) : null, vat = f.category === 'vat_paid' || f.category === 'vat_refund'
  // Umsatzsteuer von Anfang Januar gehört im Regelfall noch zum alten Jahr.
  const counts = turn && f.taxYear === turn.other ? turn.other : f.taxYear === null && !entry && vat && turn && turn.other < own ? turn.other : own, big = net.abs().gt(800), nk = noteKey(f.category), nh = noteHint(f.category)
  const yearField = turn && <Field label={t('xp_year_t')} hint={t('xp_year_h')}>{() => <Segmented label={t('xp_year_t')} value={String(counts)} onChange={(v) => set({ taxYear: Number(v) })} options={[turn.other, own].sort((a, b) => a - b).map((y) => ({ value: String(y), label: String(y) }))} />}</Field>
  // Fehlt noch etwas, zum Beispiel bei einem Foto, kommt es aus der Zahlung.
  const join = (v: string) => { const g = gaps?.find((x) => String(x.id) === v); setInto(g?.id ?? null); if (g) { touched.current.cat = true; set({ supplier: f.supplier || g.supplier, category: g.category, years: g.years, taxYear: g.taxYear, ...(f.gross ? {} : { gross: g.gross, date: g.date, mode: modeOf(g.taxes), taxes: g.taxes }) }) } }
  const way = f.way || co?.accounts.find((a) => !a.off)?.id || PRIVATE
  const ready = (plain || !!f.supplier.trim()) && !!f.date && !!f.gross && !dec(f.gross).eq(0) && (f.category !== 'asset' || !!f.years)
  const save = () => run(async () => {
    const id = await api.entrySave({
      id: entry?.id ?? chosen?.id, incomingId: l.incoming?.id, supplier: f.supplier.trim() || c.label.de, number: f.number, date: f.date, dueDate: f.dueDate || null, category: f.category, gross: f.gross, taxes: taxed ? f.taxes : [], vat: f.vat, years: f.years, taxYear: turn ? counts : null, note: f.note, iban: f.iban, files: f.files,
      ...(bank ? {} : { paidDate: f.paid ? f.paidDate : '', ...(f.paid && !entry?.till && !plain ? { paidWith: way } : {}) }),
    })
    if (!entry && l.incoming?.status === 'new') await api.incomingStatus(l.incoming.id, 'checked')
    toast.ok(t('saved')); (onDone ?? onClose)(id)
  })
  const drop = (list: FileIn[]) => void run(async () => { const next: FileIn[] = []; for (const x of list) { if (isPdfName(x.name)) next.push(x); else if (isPhotoName(x.name)) next.push(await photo(x).catch(() => x)); else toast.fail(t('e_entry_file', { d: x.name })) } if (next.length) setF((o) => o && { ...o, files: [...o.files, ...next] }) })
  const foot = <>{entry && <Button call="entryVoid" kind="ghost" className="danger left" icon={Trash2} onClick={() => setAsk(true)}>{t('xp_remove')}</Button>}<Button onClick={onClose}>{t(more ? 'skip' : 'cancel')}</Button><Button call="entrySave" kind="primary" busy={busy} disabled={!ready} onClick={() => void save()}>{t(more ? 'xp_next' : 'save')}</Button></>
  return <Modal wide title={at ?? t(entry ? 'xp_edit' : 'xp_new')} onClose={onClose} footer={foot}><div className={cx('entry', plain && 'plain')}>
    <div className="grid">
      {l.read && <p className="muted">{t('xp_read')}</p>}
      {entry?.late && <p className="muted">{t('mc_was_late')}</p>}
      {entry?.closed ? <div className="note"><span>{t('mc_edit')}</span></div> : !!co?.closed && f.date.slice(0, 7) <= co.closed && f.date !== '' && <div className="note"><span>{t('mc_late')}</span></div>}
      {!!gaps?.length && <Field label={t('xp_into')}>{(id) => <Select id={id} value={String(chosen?.id ?? '')} onChange={join} options={[{ value: '', label: t('xp_into_no') }, ...gaps.slice(0, 60).map((g) => ({ value: String(g.id), label: `${fmtEur(g.gross)}, ${g.supplier}, ${fmtDate(g.date)}` }))]} />}</Field>}
      {!plain && <Field label={t('xp_from')}>{(id) => <Combo id={id} value={f.supplier} onText={(supplier) => setF(apply({ ...f, supplier }, supplier))} options={(known ?? []).map((s) => ({ key: s.name, label: s.name, sub: category(s.category).label[co?.prefs.uiLanguage ?? 'de'], item: s }))} onPick={(s) => setF(apply({ ...f, supplier: s.name, iban: f.iban || s.iban }, s.name))} />}</Field>}
      <Field label={t('category')} hint={nh ? t(nh) : undefined}>{(id) => <CategorySelect id={id} value={f.category} onChange={setCat} />}</Field>
      {nk && <Field label={t(nk)}>{(id) => <Text id={id} value={f.note} onChange={(note) => set({ note })} />}</Field>}
      <div className="grid g2">
        {per ? <Field label={t(per.unit === 'day' ? 'xp_day' : 'xp_km')} hint={f.gross ? `${fmtEur(f.gross)}` : undefined}>{(id) => <Num id={id} max={per.unit === 'day' ? 0 : 1} value={f.gross ? dec(f.gross).div(per.rate).round(1).toString() : ''} onChange={(v) => set({ gross: v ? m2(dec(v).times(per.rate)) : '', mode: '0', taxes: [] })} />}</Field>
          : <Field label={t('xp_gross')} hint={taxed && !tax.eq(0) ? t('xp_vat_in', { d: fmtEur(m2(tax)) }) : dec(f.gross).lt(0) ? undefined : t('xp_gross_h')}>{(id) => <Num id={id} min={2} max={2} value={f.gross} onChange={setGross} />}</Field>}
        <Field label={t(plain ? 'date' : 'xp_date')}>{(id) => <DateInput id={id} value={f.date} onChange={setDate} />}</Field>
      </div>
      {taxed && <Field label={t('xp_tax')}>{() => <Segmented<Mode> label={t('xp_tax')} value={f.mode} onChange={setMode} options={[{ value: '19', label: '19 %' }, { value: '7', label: '7 %' }, { value: '0', label: t('xp_t0') }, { value: 'mix', label: t('xp_mix') }]} />}</Field>}
      {taxed && f.mode === 'mix' && <div className="grid g2">{rates.map((r) => <Field key={r} label={r === 'import' ? t('vt_import') : `${t('tax')} ${fmtNum(r, 0, 2)} %`}>{(id) => <Num id={id} min={2} max={2} value={f.taxes.find((x) => x.rate === r)?.tax} onChange={(v) => set({ taxes: [...f.taxes.filter((x) => x.rate !== r), ...(v ? [{ rate: r, tax: v }] : [])] })} />}</Field>)}</div>}
      {hasVat && c.dir === 'out' && c.tax !== undefined && (f.vat || (taxed && f.mode === '0' && c.tax !== '0')) && <NoVatField small={small} value={f.vat} onChange={(vat) => { touched.current.cat = true; set({ vat }) }} />}
      {f.category === 'gwg' && big && <div className="note warn"><span>{t('xp_to_asset')} <button type="button" className="link" onClick={() => setCat('asset')}>{t('xp_switch')}</button></span></div>}
      {f.category === 'asset' && <YearsField value={f.years} onChange={(years) => set({ years })} />}
      {f.category === 'asset' && !!f.gross && !big && <div className="note"><span>{t('xp_to_gwg')} <button type="button" className="link" onClick={() => setCat('gwg')}>{t('xp_switch')}</button></span></div>}
      {bank ? <p className="muted">{t((entry ?? chosen)!.bank ? 'xp_paid_bank' : 'xp_paid_at', { d: fmtDate((entry ?? chosen)!.paidDate ?? '') })}</p> : !plain && <><Switch checked={f.paid} onChange={(paid) => { touched.current.paid = true; set({ paid, ...(paid && entry && !entry.paidDate ? { paidDate: localToday() } : {}) }) }} label={t('xp_paid')} hint={f.paid ? undefined : t('xp_paid_h')} />{f.paid && <div className="grid g2"><Field label={t('xp_paid_on')}>{(id) => <DateInput id={id} value={f.paidDate} onChange={(paidDate) => { touched.current.paid = true; set({ paidDate }) }} />}</Field>{co && !entry?.till && <Field label={t('ac_paid_with')} hint={way === PRIVATE ? t('ac_private_h') : undefined}>{(id) => <AccountSelect id={id} state={co} pays keep={entry?.way?.id} value={way} onChange={(v) => set({ way: v })} />}</Field>}</div>}</>}
      {!plain && REGULAR.has(f.category) && yearField}
      {!plain && <details className="more"><summary>{t('ed_more')}</summary><div className="grid g2">{!REGULAR.has(f.category) && yearField}<Field label={t('xp_number')} optional>{(id) => <Text id={id} value={f.number} onChange={(number) => set({ number })} />}</Field><Field label={t('due')} optional>{(id) => <DateInput id={id} value={f.dueDate} onChange={(dueDate) => set({ dueDate })} />}</Field>{!nk && <Field label={t('note')} optional className="span2">{(id) => <Text id={id} value={f.note} onChange={(note) => set({ note })} />}</Field>}</div></details>}
    </div>
    {!plain && <Receipt l={l} files={f.files} onDrop={drop} onRemove={(i) => set({ files: f.files.filter((_, k) => k !== i) })} onGone={() => void api.entry(entry!.id).then((e) => setL({ ...l, entry: e }))} />}
  </div>
    {ask && <Modal title={t('xp_remove')} onClose={() => setAsk(false)} footer={<><Button onClick={() => setAsk(false)}>{t('cancel')}</Button><Button kind="danger" busy={busy} onClick={() => void run(async () => { await api.entryVoid(entry!.id); onClose() })}>{t('xp_remove')}</Button></>}><p>{t('xp_remove_b', { n: `${entry!.supplier}, ${fmtEur(entry!.gross)}` })}</p></Modal>}
  </Modal>
}

/** Der Beleg neben dem Formular: neue Datei, gespeicherte Datei oder die E-Rechnung aus dem Eingang. */
function Receipt({ l, files, onDrop, onRemove, onGone }: { l: Loaded; files: FileIn[]; onDrop: (f: FileIn[]) => void; onRemove: (i: number) => void; onGone: () => void }) {
  const { t } = useT(), toast = useToast(), { run } = useBusy(), saved = l.entry?.files ?? [], [sel, setSel] = useState(0), n = saved.length + files.length, at = Math.min(sel, Math.max(0, n - 1)), old = saved[at] as (typeof saved)[number] | undefined, fresh = files[at - saved.length] as FileIn | undefined
  const { data: bytes } = useLoad(async () => (old ? await api.entryFile(old.id) : undefined), [old?.id]), { data: inc } = useLoad(async () => (l.incoming?.isPdf ? await api.incomingBytes(l.incoming.id) : undefined), [l.incoming?.id]), show = old ? bytes : fresh
  const names = [...saved.map((x) => x.name), ...files.map((x) => x.name)], accept = '.pdf,.png,.jpg,.jpeg,.webp'
  return <div className="receipt">
    {n > 0 && <div className="files">{names.map((name, i) => <button key={`${i}${name}`} type="button" className={cx('chip', i === at && 'on')} onClick={() => setSel(i)}>{name}</button>)}
      {old && <IconButton icon={FileDown} label={t('save')} onClick={() => void run(async () => { const p = await api.entryFileSave(old.id); if (p) toast.ok(t('file_saved', { p })) })} />}<IconButton call="entrySave" icon={X} label={t('delete')} onClick={() => { if (old) void run(async () => { await api.entryFileVoid(old.id); onGone() }); else onRemove(at - saved.length) }} /></div>}
    {show ? <div className="view"><FileView file={show} /></div> : l.incoming ? <div className="view">{l.incoming.isPdf ? <PdfView bytes={inc?.bytes} /> : l.incoming.parsed && <InvoiceView p={l.incoming.parsed} />}</div> : null}
    {!l.incoming && <Drop call="entrySave" compact={n > 0} title={t(n ? 'add' : 'xp_no_preview')} body={n ? '' : t('xp_no_preview_b')} accept={accept} onFiles={onDrop} />}
  </div>
}
function FileView({ file }: { file: FileIn }) {
  const url = useMemo(() => (isPdfName(file.name) ? '' : URL.createObjectURL(new Blob([file.bytes.slice()]))), [file])
  useEffect(() => () => { if (url) URL.revokeObjectURL(url) }, [url])
  return url ? <img src={url} alt={file.name} /> : <PdfView bytes={file.bytes} maxPages={10} />
}
