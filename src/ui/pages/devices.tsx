import { useState } from 'react'
import { CreditCard, ExternalLink, PlugZap, Search, Smartphone, Unplug } from 'lucide-react'
import type { AppState, CardFound } from '../../service/types.ts'
import { api } from '../api.ts'
import { Button, Field, Num, Segmented, Select, Switch, Text, useBusy, useLoad, useToast } from '../ui.tsx'
import { useT } from '../i18n/index.ts'

const SUMUP_KEYS = 'https://me.sumup.com/settings/api-keys'
/** Alles, was am Tresen steht. Ein Gerät wird einmal verbunden, danach taucht es nur noch dort auf, wo es gebraucht wird. */
export function DevicesTab({ state }: { state: AppState }) {
  const { data: printers } = useLoad(() => api.printers())
  return <div>
    <CardSection state={state} />
    <PrinterSection state={state} printers={printers ?? []} />
  </div>
}

function CardSection({ state }: { state: AppState }) {
  const { t } = useT(), toast = useToast(), { busy, run } = useBusy(), { data: d } = useLoad(() => api.cardDevice()), [how, setHow] = useState<null | 'sumup'>(null), [found, setFound] = useState<CardFound[] | null>(null), [own, setOwn] = useState(false), [x, set] = useState({ host: '', port: '', password: '' })
  const join = async (v: { host: string; port: number; password?: string }) => { await api.cardConnect(v); setFound(null); setOwn(false); toast.ok(t('dv_card_ready')) }
  // Genau ein Gerät gefunden: Dann gibt es nichts zu fragen.
  const find = () => run(async () => { setFound(null); const l = await api.cardFind(); if (l.length === 1) await join(l[0]); else setFound(l) })
  return <section className="set"><header><h2>{t('dv_card')}</h2><p>{t('dv_card_h')}</p></header><div>
    {state.card && d ? <>
      <div className="device"><CreditCard size={20} aria-hidden /><div><b>{d.provider === 'sumup' ? d.name : t('dv_card_zvt')}</b><small className="muted">{d.provider === 'zvt' ? [d.tid && t('dv_tid', { n: d.tid }), d.host].filter(Boolean).join(', ') : t('dv_net')}</small></div></div>
      <div className="actions"><Button icon={PlugZap} busy={busy} onClick={() => void run(async () => { const r = await api.cardTest(); if (r.need === 'ok') toast.ok(t('dv_card_ok')); else toast.fail(t(r.need === 'offline' ? 'e_card_offline' : 'cf_attention')) })}>{t('dv_test')}</Button><Button kind="ghost" icon={Unplug} disabled={busy} onClick={() => void run(() => api.cardOff())}>{t('dv_off')}</Button></div>
      {d.provider === 'zvt' && <><Switch checked={d.slips} onChange={(slips) => void run(() => api.cardSet({ slips }))} label={t('dv_slips')} hint={t('dv_slips_h')} /></>}
    </> : how === 'sumup' ? <SumUpForm onClose={() => setHow(null)} />
      : <>
        <div className="actions"><Button kind="primary" icon={Search} busy={busy} onClick={() => void find()}>{t('dv_find')}</Button><Button icon={Smartphone} disabled={busy} onClick={() => setHow('sumup')}>{t('dv_sumup')}</Button>{busy && <span className="muted" role="status">{t('dv_finding')}</span>}</div>
        {!!found?.length && <div className="picks">{found.map((f) => <button key={`${f.host}:${f.port}`} type="button" disabled={busy} onClick={() => void run(() => join(f))}><span className="marks"><CreditCard size={16} aria-hidden /><b>{f.host}</b></span><span className="muted">{f.tid && t('dv_tid', { n: f.tid })}</span></button>)}</div>}
        {found && !found.length && <div className="note"><Search size={17} aria-hidden /><div><b>{t('dv_none')}</b><ul className="hints"><li>{t('dv_none_1')}</li><li>{t('dv_none_2')}</li><li>{t('dv_none_3')}</li></ul></div></div>}
        <p className="muted">{t('dv_which')}</p>
        {own ? <form className="grid dv-own" onSubmit={(e) => { e.preventDefault(); void run(() => join({ host: x.host, port: Number(x.port) || 0, password: x.password || undefined })) }}><Field label={t('dv_host')}>{(id) => <Text id={id} autoFocus placeholder="192.168.178.40" value={x.host} onChange={(host) => set({ ...x, host })} />}</Field><Field label={t('ml_port')}>{(id) => <Num id={id} max={0} placeholder="20007" value={x.port} onChange={(port) => set({ ...x, port })} />}</Field><Field label={t('dv_zvt_pass')} optional>{(id) => <Text id={id} inputMode="numeric" placeholder="000000" value={x.password} onChange={(password) => set({ ...x, password })} />}</Field><Button type="submit" busy={busy} disabled={!x.host.trim()}>{t('ti_connect')}</Button></form>
          : <div><button type="button" className="link" onClick={() => setOwn(true)}>{t('dv_own')}</button></div>}
      </>}
  </div></section>
}
function SumUpForm({ onClose }: { onClose: () => void }) {
  const { t } = useT(), toast = useToast(), { busy, run } = useBusy(), [key, setKey] = useState(''), [code, setCode] = useState('')
  return <ol className="steps">
    <li><b>{t('dv_su_1')}</b><p>{t('dv_su_1b')}</p><div><Button icon={ExternalLink} onClick={() => void run(() => api.openExternal(SUMUP_KEYS))}>{t('dv_su_open')}</Button></div></li>
    <li><b>{t('dv_su_2')}</b><p>{t('dv_su_2b')}</p></li>
    <li><b>{t('dv_su_3')}</b><form className="grid" style={{ maxWidth: 440 }} onSubmit={(e) => { e.preventDefault(); void run(async () => { await api.cardConnectSumUp(key, code); toast.ok(t('dv_card_ready')); onClose() }) }}>
      <Field label={t('dv_su_key')}>{(id) => <input id={id} className="input" type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} />}</Field><Field label={t('dv_su_code')} hint={t('dv_su_code_h')}>{(id) => <Text id={id} value={code} onChange={(v) => setCode(v.toUpperCase())} />}</Field>
      <div className="actions"><Button kind="primary" type="submit" icon={PlugZap} busy={busy} disabled={!key.trim()}>{t('ti_connect')}</Button><Button disabled={busy} onClick={onClose}>{t('cancel')}</Button></div></form></li>
  </ol>
}

type Printers = { name: string; label: string; isDefault: boolean }[]
/** Ein Drucker, der gerade nicht angeschlossen ist, bleibt trotzdem in der Auswahl. */
const options = (l: Printers, name: string) => [...(name && !l.some((p) => p.name === name) ? [{ value: name, label: name }] : []), ...l.map((p) => ({ value: p.name, label: p.label }))]
function PrinterSection({ state, printers }: { state: AppState; printers: Printers }) {
  const { t } = useT(), { run } = useBusy(), p = state.prefs, on = p.modules, uses = [...(on.includes('quick_sale') ? ['receipts' as const] : []), ...(on.includes('labels') ? ['labels' as const] : []), 'documents' as const]
  return <section className="set"><header><h2>{t('dv_printers')}</h2><p>{t('dv_printers_h')}</p></header><div>
    <div className="grid g2">{uses.map((u) => <Field key={u} label={t(`dv_p_${u}`)}>{(id) => <Select id={id} value={p.printers[u] ?? ''} onChange={(v) => void run(() => api.prefsSave({ printers: { ...p.printers, [u]: v || undefined } }))} options={[{ value: '', label: t('dv_ask') }, ...options(printers, p.printers[u] ?? '')]} />}</Field>)}</div>
    {uses.includes('receipts') && <ReceiptPrefs state={state} />}
  </div></section>
}
/** Papier und Druck der Belege, hier und direkt auf der Verkaufsseite */
export function ReceiptPrefs({ state }: { state: AppState }) {
  const { t } = useT(), { run } = useBusy(), p = state.prefs
  return <><Field label={t('sa_paper')}>{() => <Segmented label={t('sa_paper')} value={String(p.receiptPaper)} onChange={(v) => void run(() => api.prefsSave({ receiptPaper: v === '80' ? 80 : v === '58' ? 58 : 'a4' }))} options={[{ value: 'a4', label: 'A4' }, { value: '80', label: t('sa_roll', { n: 80 }) }, { value: '58', label: t('sa_roll', { n: 58 }) }]} />}</Field>
    <Switch checked={p.receiptPrint} onChange={(receiptPrint) => void run(() => api.prefsSave({ receiptPrint }))} label={t('sa_auto')} hint={t('sa_auto_h')} /></>
}
