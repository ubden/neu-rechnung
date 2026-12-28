import { useEffect, useRef, useState } from 'react'
import { ExternalLink, KeyRound, Landmark, Mail, Pencil, PlugZap, RefreshCw, Smartphone, Unplug } from 'lucide-react'
import { bankGuess } from '../../bank/address.ts'
import type { BankAnswer } from '../../bank/fints.ts'
import { flickerFrames } from '../../bank/flicker.ts'
import { accountLabel, formatIban } from '../../core/accounts.ts'
import { isIban } from '../../core/ids.ts'
import type { AppState, FintsDone, FintsLink, FintsStep } from '../../service/types.ts'
import { api, CallError, changed } from '../api.ts'
import { liveAccounts } from '../accounts.tsx'
import { Button, Field, fmtDate, Menu, Modal, Select, Switch, Text, useBusy, useLoad, useToast } from '../ui.tsx'
import { useT } from '../i18n/index.ts'
import { useMay } from '../may.ts'
import { ONLINE } from '../net.ts'
import { CopyText } from './shops.tsx'

const SITE = 'https://www.fints.org/de/hersteller/produktregistrierung', OFFICE = 'registrierung@hbci-zka.de'
/** Text an die Registrierungsstelle. Er geht auf Deutsch hinaus, gleich welche Sprache eingestellt ist. */
const letter = (firm: string) => `Sehr geehrte Damen und Herren,\n\nanbei das ausgefüllte Formular. Wir nutzen das quelloffene Rechnungsprogramm „Neu-Rechnung“ (https://github.com/ubden/neu-rechnung) in unserem Betrieb. Es ruft über FinTS 3.0 mit PIN/TAN die Umsätze unserer eigenen Konten ab und löst keine Zahlungen aus.\n\nBitte teilen Sie uns die Produktregistrierungsnummer mit.\n\nMit freundlichen Grüßen\n${firm}`
const Secret = ({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) => <input id={id} className="input" type="password" autoComplete="off" value={value} onChange={(e) => onChange(e.target.value)} />
const PASSING = ['fints_offline', 'fints_down', 'fints_reply', 'fints_busy']
/** Was die Bank beim letzten Abruf gesagt hat, falls es hängt */
const useFault = () => { const toast = useToast(); return (l: FintsLink) => (l.error ? toast.text(new CallError(l.error)) : '') }

/** Sagt nach einem Abruf, was gekommen ist. */
function useReport() {
  const { t } = useT(), toast = useToast()
  return (r: FintsDone) => {
    if (r.none) { toast.fail(t('ko_no_account')); return }
    toast.ok(`${r.bank}: ${[r.added ? t('bk_done', { n: r.added }) : t('ko_nothing'), r.pending && t('bk_pending', { n: r.pending }), r.foreign && t('bk_foreign', { n: r.foreign })].filter(Boolean).join(', ')}`)
    if (r.gap) toast.fail(t('ko_gap', { d: fmtDate(r.gap) }))
  }
}

// ---- Gespräch mit der Bank ----
const SPEED = [140, 110, 85, 65, 50, 40, 30, 22]
const saved = (): { w: number; s: number } => { try { const x = JSON.parse(localStorage.getItem('neu-flicker') ?? '') as { w: number; s: number }; return { w: Math.min(420, Math.max(120, Number(x.w) || 220)), s: Math.min(SPEED.length - 1, Math.max(0, Number(x.s) || 0)) } } catch { return { w: 220, s: 4 } } }
/** Die fünf blinkenden Balken für den TAN-Generator. Breite und Tempo passt man einmal an, dann merkt sie sich das Gerät. */
function Flicker({ code }: { code: string }) {
  const { t } = useT(), [v, set] = useState(saved), bars = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const frames = flickerFrames(code); let i = 0
    const h = setInterval(() => { const f = frames[i++ % frames.length]; [...bars.current?.children ?? []].forEach((b, k) => { (b as HTMLElement).style.background = f[k] ? '#fff' : '#000' }) }, SPEED[v.s])
    return () => clearInterval(h)
  }, [code, v.s])
  const u = (x: Partial<typeof v>) => { const n = { ...v, ...x }; set(n); try { localStorage.setItem('neu-flicker', JSON.stringify(n)) } catch { /* dann eben beim nächsten Mal wieder */ } }
  return <div className="flicker"><p>{t('ko_flicker')}</p><div className="flicker-box" style={{ width: v.w }}><div className="flicker-marks" aria-hidden><i /><i /></div><div ref={bars} className="flicker-bars" role="img" aria-label={t('ko_flicker')}><i /><i /><i /><i /><i /></div></div>
    <label><span>{t('ko_size')}</span><input type="range" min={120} max={420} step={5} value={v.w} onChange={(e) => u({ w: Number(e.target.value) })} /></label>
    <label><span>{t('ko_speed')}</span><input type="range" min={0} max={SPEED.length - 1} value={v.s} onChange={(e) => u({ s: Number(e.target.value) })} /></label></div>
}
function Picture({ mime, bytes }: { mime: string; bytes: Uint8Array }) {
  const { t } = useT(), [url, set] = useState('')
  useEffect(() => { const x = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mime })); set(x); return () => URL.revokeObjectURL(x) }, [bytes, mime])
  return <><p>{t('ko_photo')}</p>{url && <img className="tan-photo" src={url} alt={t('ko_photo')} />}</>
}
type Ask = Exclude<FintsStep, { ask: 'done' }>
/**
 * Fragt nach dem, was für den Abruf fehlt, und führt durch die Freigabe der Bank. Ohne `link` wird eine neue Bank verbunden.
 * `first`: Die Bank hat schon eine Frage gestellt. `daily`: Jemand hat den täglichen Abruf gerade eingeschaltet.
 */
function BankDialog({ state, link, first, daily, onClose }: { state: AppState; link?: FintsLink; first?: Ask; daily?: boolean; onClose: () => void }) {
  const { t } = useT(), toast = useToast(), report = useReport(), own = liveAccounts(state).filter((a) => a.iban && bankGuess(a.iban).blz)
  const [pick, setPick] = useState(link ? '' : own[0]?.id ?? 'other'), [typed, setTyped] = useState(''), iban = own.find((a) => a.id === pick)?.iban ?? typed, guess = bankGuess(iban)
  const [x, set] = useState<{ url?: string; login?: string; pin: string; keep: boolean }>({ pin: '', keep: daily ?? link?.saved ?? false }), [step, setStep] = useState<Ask | null>(first ?? null), [error, setError] = useState(''), [busy, setBusy] = useState(false), [tan, setTan] = useState(''), [edit, setEdit] = useState(false)
  const url = x.url ?? guess.url, user = x.login ?? guess.login, bad = pick === 'other' && typed.replace(/\s/g, '').length >= 15 && !guess.blz
  const run = useRef<string | undefined>(undefined), gone = useRef(false)
  useEffect(() => { gone.current = false; if (first) run.current = first.run; return () => { gone.current = true; if (run.current) void api.fintsStop(run.current).catch(() => undefined) } }, [])
  const next = async (p: Promise<FintsStep>) => {
    setBusy(true); setError('')
    try {
      const r = await p
      if (r.ask === 'done') { run.current = undefined; report(r); if (!gone.current) onClose(); return }
      // Das Fenster ist schon zu: Die Bank soll nicht weiter auf eine Antwort warten.
      if (gone.current) { void api.fintsStop(r.run).catch(() => undefined); return }
      run.current = r.run; setTan(''); setStep(r)
    } catch (e) { run.current = undefined; changed(); if (gone.current) return; setStep(null); set((v) => ({ ...v, pin: '' })); setError(toast.text(e)) } finally { setBusy(false) }
  }
  const answer = (a: BankAnswer = {}) => void next(api.fintsAnswer(run.current!, a))
  useEffect(() => { if (step?.ask !== 'app') return; const h = setTimeout(() => answer(), step.wait * 1000); return () => clearTimeout(h) }, [step])
  const start = () => void next(link ? api.fintsFetch(link.id, { pin: x.pin, keep: x.keep }) : api.fintsConnect({ iban, url, login: user, pin: x.pin, keep: x.keep })), ready = !!x.pin && (!!link || !!(guess.blz && url.trim() && user.trim())), name = link?.bank ?? guess.name
  const text = step && 'text' in step && step.text ? <p className="bank-says">{step.text}</p> : null
  return <Modal title={link ? t('ko_pull_t', { n: link.bank }) : t('ko_add')} onClose={onClose} footer={<><Button onClick={onClose}>{t('cancel')}</Button>{step ? step.ask === 'tan' && <Button kind="primary" busy={busy} disabled={!tan.trim()} onClick={() => answer({ tan })}>{t('ko_send_tan')}</Button> : <Button kind="primary" icon={link ? RefreshCw : PlugZap} busy={busy} disabled={!ready} onClick={start}>{t(link ? 'ko_pull' : 'ko_connect')}</Button>}</>}>
    {error && <div className="note bad" role="alert"><Unplug size={17} aria-hidden /><span>{error}</span></div>}
    {!step ? <>
      {!link && <>
        {own.length > 0 && <Field label={t('bk_account')}>{(id) => <Select id={id} value={pick} onChange={(v) => { setPick(v); set({ ...x, url: undefined, login: undefined }) }} options={[...own.map((a) => ({ value: a.id, label: accountLabel(a, t('bk_account')) })), { value: 'other', label: t('ko_other') }]} />}</Field>}
        {pick === 'other' && <Field label={t('c_iban')} error={bad ? t(isIban(typed) ? 'ko_only_de' : 'i_iban_invalid') : undefined} hint={name || undefined}>{(id) => <Text id={id} placeholder="DE00 0000 0000 0000 0000 00" value={typed} onChange={setTyped} />}</Field>}
        {guess.blz && (guess.url && !edit ? <p className="muted">{t('ko_url')}: {guess.url} <button type="button" className="link" onClick={() => setEdit(true)}>{t('ko_change')}</button></p> : <Field label={t('ko_url')} hint={t('ko_url_h')}>{(id) => <Text id={id} inputMode="url" placeholder="https://" value={url} onChange={(v) => set({ ...x, url: v })} />}</Field>)}
        <Field label={t('ko_login')} hint={t(guess.login ? 'ko_login_ing' : 'ko_login_h')}>{(id) => <Text id={id} value={user} onChange={(login) => set({ ...x, login })} />}</Field></>}
      <Field label={t('ko_pin')} hint={link ? t('ko_pin_for', { d: link.login }) : t('ko_pin_h')}>{(id) => <Secret id={id} value={x.pin} onChange={(pin) => set({ ...x, pin })} />}</Field>
      <Switch checked={x.keep} onChange={(keep) => set({ ...x, keep })} label={t('ko_keep')} hint={t(ONLINE ? 'ko_keep_server' : 'ko_keep_h')} />
      {busy && <p className="muted" role="status">{t('ko_talking')}</p>}
    </> : step.ask === 'app' ? <div className="card-step" role="status"><Smartphone size={30} className="pulse" aria-hidden /><div><b>{t('ko_app_t')}</b>{text}<p>{t('ko_app_b')}</p></div></div>
      : step.ask === 'method' ? <><p>{t('ko_method')}</p><div className="grid">{step.options.map((o) => <button key={o.id} type="button" className="choice" disabled={busy} onClick={() => answer({ method: o.id })}><b>{o.name}</b><small>{t(o.app ? 'ko_by_app' : 'ko_by_tan')}</small></button>)}</div></>
      : step.ask === 'media' ? <><p>{t('ko_media')}</p><div className="grid">{step.options.map((o) => <button key={o} type="button" className="choice" disabled={busy} onClick={() => answer({ media: o })}><b>{o}</b></button>)}</div></>
      : <>{text}{step.image ? <Picture {...step.image} /> : step.flicker ? <Flicker code={step.flicker} /> : null}<Field label={t('ko_tan')} hint={[step.name, step.media].filter(Boolean).join(', ') || undefined}>{(id) => <Text key={step.text} id={id} autoFocus autoComplete="one-time-code" value={tan} onChange={setTan} />}</Field></>}
  </Modal>
}

// ---- Bankseite ----
/** Holt die Umsätze. Ist die PIN gespeichert, genügt der Klick. */
function usePull() {
  const report = useReport(), { busy, run } = useBusy(), [open, setOpen] = useState<{ link: FintsLink; first?: Ask } | null>(null)
  const pull = (link: FintsLink) => { if (!link.saved) { setOpen({ link }); return } void run(async () => { try { const r = await api.fintsFetch(link.id); if (r.ask === 'done') report(r); else setOpen({ link, first: r }) } catch (e) { changed(); throw e } }) }
  return { busy, pull, open, close: () => setOpen(null) }
}
/** Schaltfläche der Bankseite. Ohne verbundene Bank gibt es sie nicht. */
export function PullButton({ state }: { state: AppState }) {
  const { t } = useT(), may = useMay(), { data: s } = useLoad(() => api.fints()), { busy, pull, open, close } = usePull()
  if (!s?.ready || !s.links.length || !may('fintsFetch')) return null
  return <>{s.links.length === 1 ? <Button icon={RefreshCw} busy={busy} onClick={() => pull(s.links[0])}>{t('ko_pull')}</Button> : <Menu icon={RefreshCw} label={t('ko_pull')} items={s.links.map((l) => ({ label: l.bank, icon: Landmark, disabled: busy, onClick: () => pull(l) }))} />}
    {open && <BankDialog state={state} {...open} onClose={close} />}</>
}
/** Hinweis auf der Bankseite, wenn es ohne Zutun nicht weitergeht */
export function PullNotes() {
  const { data: s } = useLoad(() => api.fints()), fault = useFault()
  if (!s?.ready) return null
  return <>{s.links.filter((l) => l.error && !PASSING.includes(l.error.code)).map((l) => <div key={l.id} className="note warn" role="status"><Unplug size={17} aria-hidden /><span>{l.bank}: {fault(l)}</span></div>)}</>
}

// ---- Einstellungen ----
function LinkRow({ l, state }: { l: FintsLink; state: AppState }) {
  const { t, locale } = useT(), fault = useFault(), { busy: saving, run } = useBusy(), { busy, pull, open, close } = usePull(), [off, setOff] = useState(false), [daily, setDaily] = useState(false)
  return <div className="bank-link">
    <div className="device"><Landmark size={20} aria-hidden /><div><b>{l.bank}</b><small className="muted">{[l.login, l.methodName, l.lastOk ? t('ko_last', { d: new Date(l.lastOk).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' }) }) : t('ko_never')].filter(Boolean).join(', ')}</small></div></div>
    {l.error && <div className="note warn" role="status"><Unplug size={17} aria-hidden /><span>{fault(l)}</span></div>}
    {(l.accounts.length > 1 || !l.accounts[0]?.on) && <div className="bank-accounts"><p className="muted">{t('ko_accounts')}</p>{l.accounts.map((a) => <Switch key={a.iban} checked={a.on} onChange={(v) => void run(() => api.fintsAccount(l.id, a.iban, v))} label={a.name || t('bk_account')} hint={formatIban(a.iban)} />)}</div>}
    <Switch checked={l.saved} onChange={(v) => (v ? setDaily(true) : void run(() => api.fintsForget(l.id)))} label={t('ko_daily')} hint={t(ONLINE ? 'ko_daily_server' : 'ko_daily_h')} />
    <div className="actions"><Button call="fintsFetch" icon={RefreshCw} busy={busy} onClick={() => pull(l)}>{t('ko_pull')}</Button><Button kind="ghost" icon={Unplug} disabled={saving} onClick={() => setOff(true)}>{t('dv_off')}</Button></div>
    {(open || daily) && <BankDialog state={state} link={l} first={open?.first} daily={daily || undefined} onClose={() => { close(); setDaily(false) }} />}
    {off && <Modal title={t('ko_off_t', { n: l.bank })} onClose={() => setOff(false)} footer={<><Button onClick={() => setOff(false)}>{t('cancel')}</Button><Button kind="danger" busy={saving} onClick={() => void run(async () => { await api.fintsOff(l.id); setOff(false) })}>{t('dv_off')}</Button></>}><p>{t('ko_off_b')}</p></Modal>}
  </div>
}
/** Kontoabruf einrichten: einschalten, eigene Nummer beantragen und eintragen, Bank verbinden. Sonst zeigt sich davon nirgends etwas. */
export function BankSync({ state }: { state: AppState }) {
  const { t } = useT(), { data: s } = useLoad(() => api.fints()), { busy, run } = useBusy(), toast = useToast(), [no, setNo] = useState(''), [edit, setEdit] = useState(false), [add, setAdd] = useState(false), [off, setOff] = useState(false)
  if (!s) return null
  const firm = state.company?.name ?? '', site = (url: string) => void run(() => api.openExternal(url)), turn = (on: boolean) => void run(async () => { await api.fintsOn(on); setOff(false) })
  const number = <form className="inline" onSubmit={(e) => { e.preventDefault(); void run(async () => { await api.fintsNumber(no); setNo(''); setEdit(false); toast.ok(t('saved')) }) }}><Field label={t('ko_no')} hint={t('ko_no_h')}>{(id) => <Text id={id} value={no} onChange={setNo} />}</Field><Button type="submit" kind="primary" busy={busy} disabled={no.replace(/[\s-]/g, '').length < 10}>{t('save')}</Button></form>
  return <section className="set"><header><h2>{t('ko_t')} <span className="badge">Beta</span></h2><p>{t('ko_b')}</p></header><div>
    <Switch checked={s.on} onChange={(v) => (!v && s.links.length ? setOff(true) : turn(v))} label={t('ko_on')} hint={s.on ? undefined : t('ko_on_h')} />
    {s.on && !s.ready && <ol className="steps">
      <li><b>{t('ko_1')}</b><p>{t('ko_1b')}</p><p className="muted">{t('ko_product')}</p><CopyText value="Neu-Rechnung" /><div className="actions"><Button icon={ExternalLink} onClick={() => site(SITE)}>{t('ko_site')}</Button><Button icon={Mail} onClick={() => site(`mailto:${OFFICE}?subject=${encodeURIComponent('Registrierung eines FinTS-Produkts')}&body=${encodeURIComponent(letter(firm))}`)}>{t('ko_mail')}</Button></div></li>
      <li><b>{t('ko_2')}</b><p>{t('ko_2b')}</p>{number}</li>
      <li><b>{t('ko_add')}</b><p>{t('ko_3b')}</p></li></ol>}
    {s.ready && <>
      {s.links.map((l) => <LinkRow key={l.id} l={l} state={state} />)}
      <div className="actions"><Button kind={s.links.length ? 'plain' : 'primary'} icon={PlugZap} onClick={() => setAdd(true)}>{t(s.links.length ? 'ko_add_more' : 'ko_add')}</Button></div>
      {edit ? number : <p className="muted number-line"><KeyRound size={15} aria-hidden /> {t('ko_no')} {s.number} <Button small kind="ghost" icon={Pencil} onClick={() => setEdit(true)}>{t('ko_change')}</Button></p>}</>}
    {add && <BankDialog state={state} onClose={() => setAdd(false)} />}
    {off && <Modal title={t('ko_stop_t')} onClose={() => setOff(false)} footer={<><Button onClick={() => setOff(false)}>{t('cancel')}</Button><Button kind="danger" busy={busy} onClick={() => turn(false)}>{t('ko_stop')}</Button></>}><p>{t('ko_stop_b')}</p></Modal>}
  </div></section>
}
