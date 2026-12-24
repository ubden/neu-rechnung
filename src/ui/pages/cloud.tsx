import { useEffect, useState, type ClipboardEvent } from 'react'
import { Cloud, CloudUpload, FolderSync, KeyRound, RotateCcw } from 'lucide-react'
import { splitKeys } from '../../cloud/presets.ts'
import type { CloudBackup, CloudInput, CloudState } from '../../service/cloud.ts'
import { api } from '../api.ts'
import { Button, cx, Field, Menu, Modal, Select, Text, useBusy, useLoad, useToast } from '../ui.tsx'
import { useT, type Key } from '../i18n/index.ts'
import { fmtSize } from './internal.tsx'

type Form = { provider: string; region: string; endpoint: string; bucket: string; accessKey: string; secret: string }
const EMPTY: Form = { provider: '', region: '', endpoint: '', bucket: '', accessKey: '', secret: '' }
const codeOf = (e: unknown) => (e as { code?: string }).code
const useWhen = () => { const { locale } = useT(); return (s: string) => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(s)) }

function Target({ data, f, set, askBucket }: { data: CloudState; f: Form; set: (f: Form) => void; askBucket: boolean }) {
  const { t } = useT(), p = data.providers.find((x) => x.id === f.provider), folder = data.folders.some((x) => x.id === f.provider)
  const paste = (e: ClipboardEvent) => { const k = splitKeys(e.clipboardData.getData('text')); if (k) { e.preventDefault(); set({ ...f, accessKey: k[0], secret: k[1] }) } }
  const choice = (id: string, label: string, sub: string) => <button key={id} type="button" role="radio" aria-checked={f.provider === id} className={cx('choice', f.provider === id && 'on')} onClick={() => set({ ...EMPTY, provider: id, region: data.providers.find((x) => x.id === id)?.regions[0].id ?? '' })}><b>{label}</b><small>{sub}</small></button>
  return <>
    <div className="formats" role="radiogroup" aria-label={t('cl_where')}>
      {data.folders.map((x) => choice(x.id, x.label, t('cl_found')))}{data.providers.map((x) => choice(x.id, x.label, x.regions.map((r) => r.label).join(', ')))}{choice('other', t('cl_other'), t('cl_other_h'))}
    </div>
    {f.provider && !folder && <div className="grid">
      {p && p.regions.length > 1 && <Field label={t('cl_region')}>{(id) => <Select id={id} value={f.region} onChange={(region) => set({ ...f, region })} options={p.regions.map((r) => ({ value: r.id, label: r.label }))} />}</Field>}
      {!p && <Field label={t('cl_endpoint')}>{(id) => <Text id={id} value={f.endpoint} placeholder="https://s3.…" onChange={(endpoint) => set({ ...f, endpoint })} />}</Field>}
      <div className="grid g2"><Field label={t('cl_access')} hint={t('cl_paste')}>{(id) => <Text id={id} value={f.accessKey} onPaste={paste} onChange={(accessKey) => set({ ...f, accessKey })} />}</Field><Field label={t('cl_secret')}>{(id) => <Text id={id} type="password" autoComplete="new-password" value={f.secret} onPaste={paste} onChange={(secret) => set({ ...f, secret })} />}</Field></div>
      {askBucket && <Field label={t('cl_bucket')} hint={t('cl_bucket_h')}>{(id) => <Text id={id} value={f.bucket} onChange={(bucket) => set({ ...f, bucket })} />}</Field>}
      {p?.help && <p><button type="button" className="link" onClick={() => void api.openExternal(p.help!)}>{t('cl_help', { n: p.label })}</button></p>}
    </div>}
  </>
}
const ready = (f: Form, data: CloudState) => data.folders.some((x) => x.id === f.provider) || !!(f.provider && f.accessKey && f.secret && (f.provider !== 'other' || f.endpoint))

/** Zwei Schritte: verbinden, Rettungsdatei speichern. Danach läuft die erste Sicherung sofort. */
function Setup({ data, step: start, onClose }: { data: CloudState; step: 1 | 2; onClose: () => void }) {
  const { t } = useT(), toast = useToast(), { busy, run } = useBusy(), [step, setStep] = useState(start), [ask, setAsk] = useState(false), [f, set] = useState<Form>({ ...EMPTY, provider: data.folders[0]?.id ?? '' })
  const connect = () => run(async () => { try { await api.cloudConnect(f); setStep(2) } catch (e) { if (codeOf(e) === 'cloud_bucket_name') setAsk(true); throw e } })
  const finish = () => run(async () => { if (await api.cloudRescue()) { try { await api.cloudRun(); toast.ok(t('cl_done')) } finally { onClose() } } })
  return step === 1
    ? <Modal key={1} wide title={t('cl_where')} onClose={onClose} footer={<><Button onClick={onClose}>{t('cancel')}</Button><Button kind="primary" icon={Cloud} busy={busy} disabled={!ready(f, data)} onClick={() => void connect()}>{t('cl_connect')}</Button></>}><div className="stack"><Target data={data} f={f} set={set} askBucket={ask} /></div></Modal>
    : <Modal key={2} title={t('cl_rescue_t')} onClose={onClose} footer={<Button kind="primary" icon={KeyRound} busy={busy} onClick={() => void finish()}>{t('cl_rescue_save')}</Button>}><p>{t('cl_rescue_b')}</p><p className="muted">{t('cl_rescue_w')}</p></Modal>
}
/** Holt einen Stand zurück. Mit Rettungsdatei genügt ein Klick, ohne sie braucht es Zugang und Schlüssel. */
export function CloudRestore({ replace, active, onClose }: { replace: boolean; active?: boolean; onClose: () => void }) {
  const { t } = useT(), when = useWhen(), toast = useToast(), { busy, run } = useBusy(), { data } = useLoad(() => api.cloud()), [list, setList] = useState<CloudBackup[]>(), [pick, setPick] = useState(''), [ask, setAsk] = useState(false), [f, set] = useState<Form>(EMPTY), [key, setKey] = useState('')
  const show = (l: CloudBackup[] | null) => { if (l) { setList(l); setPick(l[0].key) } }
  useEffect(() => { if (active) void api.cloudFind(null).then(show, () => undefined) }, [])
  const search = () => run(async () => { try { show(await api.cloudFind({ ...(f as CloudInput), key })) } catch (e) { if (codeOf(e) === 'cloud_bucket_name') setAsk(true); throw e } })
  const restore = () => run(async () => { const p = await api.cloudRestore(pick); onClose(); if (replace) toast.ok(t('bk_restore_ok', { p })) })
  if (!data) return null
  if (list) return <Modal key="l" title={t('cl_pick')} onClose={onClose} footer={<><Button onClick={onClose}>{t('cancel')}</Button><Button kind="primary" icon={RotateCcw} busy={busy} onClick={() => void restore()}>{t('bk_restore')}</Button></>}>
    <div className="stack scroll" role="radiogroup" aria-label={t('cl_pick')}>{list.map((b, i) => <button key={b.key} type="button" role="radio" aria-checked={pick === b.key} className={cx('choice', pick === b.key && 'on')} onClick={() => setPick(b.key)}><b>{when(b.at)}</b><small>{[i === 0 && t('cl_newest'), fmtSize(b.size)].filter(Boolean).join(', ')}</small></button>)}</div>
    {replace && <p className="muted">{t('bk_restore_h')}</p>}
  </Modal>
  return <Modal key="o" wide title={t('cl_from_cloud')} onClose={onClose} footer={<Button onClick={onClose}>{t('cancel')}</Button>}>
    <p>{t('cl_open_b')}</p><div className="actions"><Button kind="primary" icon={KeyRound} busy={busy} onClick={() => void run(async () => show(await api.cloudOpen()))}>{t('cl_relink')}</Button></div>
    <details><summary>{t('cl_manual')}</summary><div className="stack"><Target data={data} f={f} set={set} askBucket={ask} />{f.provider && <><Field label={t('cl_key')}>{(id) => <Text id={id} value={key} placeholder="XXXX-XXXX-…" onChange={setKey} />}</Field><div className="actions"><Button busy={busy} disabled={!ready(f, data) || !key} onClick={() => void search()}>{t('cl_search')}</Button></div></>}</div></details>
  </Modal>
}
export function CloudSection() {
  const { t } = useT(), when = useWhen(), toast = useToast(), { busy, run } = useBusy(), { data } = useLoad(() => api.cloud()), [open, setOpen] = useState<0 | 1 | 2>(0), [off, setOff] = useState(false), a = data?.active
  return <section className="set"><header><h2>{t('cl_t')}</h2><p>{t('cl_h')}</p></header><div>
    {!data ? null : !a ? <div className="actions"><Button icon={Cloud} onClick={() => setOpen(1)}>{t('cl_setup')}</Button></div> : <>
      <div className="cloud-at"><FolderSync size={20} aria-hidden /><div><b>{a.label}</b>{a.place && <span className="muted">{a.place}</span>}<span>{a.lastOk ? t('cl_last', { d: when(a.lastOk), s: fmtSize(a.lastSize ?? 0) }) : t('bk_never')}</span></div></div>
      {!a.rescued ? <div className="note warn"><KeyRound size={18} aria-hidden /><span>{t('cl_n_rescue')}</span></div> : a.lastError && <div className="note warn"><Cloud size={18} aria-hidden /><span>{t('cl_error', { e: t(`e_${a.lastError.code}` as Key, { d: a.lastError.detail ?? '' }) })}</span></div>}
      <div className="actions">{!a.rescued ? <Button kind="primary" icon={KeyRound} onClick={() => setOpen(2)}>{t('cl_rescue_t')}</Button>
        : a.lastError?.code === 'cloud_reenter' ? <Button kind="primary" icon={KeyRound} busy={busy} onClick={() => void run(async () => { if (await api.cloudRelink()) { await api.cloudRun(); toast.ok(t('cl_ok')) } })}>{t('cl_relink')}</Button>
        : <Button icon={CloudUpload} busy={busy} onClick={() => void run(async () => { await api.cloudRun(); toast.ok(t('cl_ok')) })}>{t('cl_now')}</Button>}
        <Menu kind="ghost" label={t('more')} items={[...(a.rescued ? [{ label: t('cl_rescue_t'), icon: KeyRound, onClick: () => void run(async () => { const p = await api.cloudRescue(); if (p) toast.ok(t('file_saved', { p })) }) }] : []), { label: t('cl_change'), icon: Cloud, onClick: () => setOpen(1) }, { label: t('cl_off'), danger: true, onClick: () => setOff(true) }]} /></div></>}
    {data && open > 0 && <Setup data={data} step={open as 1 | 2} onClose={() => setOpen(0)} />}
    {off && <Modal title={t('cl_t')} onClose={() => setOff(false)} footer={<><Button onClick={() => setOff(false)}>{t('cancel')}</Button><Button kind="danger" busy={busy} onClick={() => void run(async () => { await api.cloudOff(); setOff(false) })}>{t('cl_off')}</Button></>}><p>{t('cl_off_b')}</p></Modal>}
  </div></section>
}
