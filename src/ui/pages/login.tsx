/** Anmeldung auf dem Server: erstes Konto, Anmelden, Zugang über einen Link. Am eigenen Rechner kommt nichts davon vor. */
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Eye, EyeOff, LogIn, RotateCcw, WifiOff } from 'lucide-react'
import type { Me } from '../../service/rights.ts'
import { api, changed, flush, listen } from '../api.ts'
import { auth, CallError, setGate, showFirm, showPerson, signedIn } from '../net.ts'
import { Button, cx, Field, Logo, Modal, Powered, Switch, Text, ToastHost, useBusy, useToast } from '../ui.tsx'
import { keepPerson, left, person, sendLater, sendNow } from '../later.ts'
import { OfflineDesk } from './offline.tsx'
import { firstLang, LangCtx, LANGS, useT, type Lang } from '../i18n/index.ts'

const TOKEN = /^#\/zugang\/([\w-]{20,})$/
const token = () => TOKEN.exec(location.hash)?.[1] ?? ''
/** Vorschlag für den Anmeldenamen, damit ihn niemand tippen muss */
export const loginFrom = (name: string): string => name.trim().toLowerCase().replaceAll('ä', 'ae').replaceAll('ö', 'oe').replaceAll('ü', 'ue').replaceAll('ß', 'ss').replaceAll('ı', 'i').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '.').replace(/^\.+|\.+$/g, '')
/** Meldet ab und beginnt mit leerem Bildschirm. */
async function signOut(): Promise<void> { await auth.logout(); keepPerson(null); showFirm(''); location.hash = '#/home'; location.reload() }
/** Offene Eingaben werden vorher gesichert. Wartet noch etwas auf dem Gerät, fragt das Programm erst. */
export function useSignOut(): { go: () => void; busy: boolean; dialog: ReactNode } {
  const { t } = useT(), { busy, run } = useBusy(), [n, set] = useState(0)
  return {
    busy, go: () => void run(async () => { await flush(); await sendLater().catch(() => 0); const k = await left(); if (k) set(k); else await signOut() }),
    dialog: !!n && <Modal title={t('lg_left_t', { n })} onClose={() => set(0)} footer={<><Button busy={busy} onClick={() => void run(signOut)}>{t('lg_left_go')}</Button><Button kind="primary" onClick={() => set(0)}>{t('lg_left_stay')}</Button></>}><p>{t('lg_left_b')}</p></Modal>,
  }
}

export function Password({ id, value, onChange, fresh, autoFocus, bad }: { id: string; value: string; onChange: (v: string) => void; /** neues Passwort */ fresh?: boolean; autoFocus?: boolean; bad?: boolean }) {
  const { t } = useT(), [show, set] = useState(false), I = show ? EyeOff : Eye
  return <div className="secret"><Text id={id} type={show ? 'text' : 'password'} autoComplete={fresh ? 'new-password' : 'current-password'} required minLength={fresh ? 10 : undefined} autoFocus={autoFocus} className={cx(bad && 'bad')} value={value} onChange={onChange} />
    <button type="button" className="icon-btn" aria-label={t(show ? 'lg_hide' : 'lg_show')} title={t(show ? 'lg_hide' : 'lg_show')} onClick={() => set(!show)}><I size={17} aria-hidden /></button></div>
}
/** Ein Formular, das seinen Fehler selbst zeigt. Eine Meldung am Rand übersieht man beim Anmelden. */
function useForm(go: () => Promise<void>, hold?: (e: CallError) => boolean) {
  const { text } = useToast(), [busy, setBusy] = useState(false), [err, setErr] = useState('')
  const submit = (e?: FormEvent) => {
    e?.preventDefault(); if (busy) return
    setBusy(true); setErr(''); go().catch((x: unknown) => { if (!(x instanceof CallError && hold?.(x))) setErr(text(x)) }).finally(() => { setBusy(false) })
  }
  return { busy, submit, err: err && <p className="note bad" role="alert"><span>{err}</span></p> }
}
function Frame({ title, body, lang, setLang, children }: { title: string; body?: ReactNode; lang: Lang; setLang: (l: Lang) => void; children?: ReactNode }) {
  return <div className="gate"><main className="gate-in"><div className="brand"><Logo size={34} /><span>Neu-Rechnung</span></div><div><h1>{title}</h1>{body && <p className="muted">{body}</p>}</div>{children}</main>
    <footer className="gate-foot"><span>{LANGS.map((l) => <button key={l.value} type="button" className="link" aria-current={lang === l.value ? 'true' : undefined} onClick={() => setLang(l.value)}>{l.label}</button>)}</span><span className="powered"><Powered /></span></footer></div>
}

function LoginForm({ me, onDone }: { /** Wer hier schon gearbeitet hat und nur neu bestätigen muss */ me?: Pick<Me, 'name' | 'login'>; onDone: () => void }) {
  const { t } = useT(), [login, setLogin] = useState(me?.login ?? ''), [password, setPassword] = useState(''), [keep, setKeep] = useState(false), [code, setCode] = useState<string | null>(null), form = useRef<HTMLFormElement>(null)
  const f = useForm(async () => { await auth.login({ login, password, keep, ...(code ? { code } : {}) }); onDone() }, (e) => { if (e.code !== 'login_code') return false; setCode(''); return true })
  // Sechs Ziffern sind ein vollständiger Code, ein Klick mehr bringt nichts.
  useEffect(() => { if (/^\d{6}$/.test(code ?? '')) form.current?.requestSubmit() }, [code])
  return <form ref={form} className="stack wide" onSubmit={f.submit}>
    {code === null ? <>
      {me ? <><b>{me.name}</b><input hidden readOnly autoComplete="username" value={login} /></> : <Field label={t('lg_login')}>{(id) => <Text id={id} autoComplete="username" autoCapitalize="none" autoFocus required value={login} onChange={setLogin} />}</Field>}
      <Field label={t('lg_password')}>{(id) => <Password id={id} value={password} onChange={setPassword} autoFocus={!!me} />}</Field>
      <Switch checked={keep} onChange={setKeep} label={t('lg_keep')} hint={t('lg_keep_h')} />
    </> : <Field label={t('lg_code')} hint={t('lg_code_h')}>{(id) => <Text id={id} autoComplete="one-time-code" autoFocus required value={code} onChange={(v) => setCode(v.trim())} />}</Field>}
    {f.err}
    <Button type="submit" kind="primary" icon={LogIn} busy={f.busy}>{t('lg_go')}</Button>
    {code !== null && <button type="button" className="link" onClick={() => setCode(null)}>{t('back')}</button>}
  </form>
}
function SetupForm({ onDone }: { onDone: () => void }) {
  const { t } = useT(), [x, set] = useState({ code: '', name: '', login: '', password: '' }), [own, setOwn] = useState(false), login = own ? x.login : loginFrom(x.name)
  const f = useForm(async () => { await auth.setup({ ...x, login }); onDone() })
  return <form className="stack wide" onSubmit={f.submit}>
    <Field label={t('lg_setup_code')} hint={t('lg_setup_code_h')}>{(id) => <Text id={id} autoComplete="off" autoCapitalize="characters" autoFocus required value={x.code} onChange={(code) => set({ ...x, code })} />}</Field>
    <Field label={t('lg_name')}>{(id) => <Text id={id} autoComplete="name" required value={x.name} onChange={(name) => set({ ...x, name })} />}</Field>
    <Field label={t('lg_login')} hint={t('lg_login_h')}>{(id) => <Text id={id} autoComplete="username" autoCapitalize="none" required value={login} onChange={(v) => { setOwn(true); set({ ...x, login: v }) }} />}</Field>
    <Field label={t('lg_password')} hint={t('lg_password_h')}>{(id) => <Password id={id} fresh value={x.password} onChange={(password) => set({ ...x, password })} />}</Field>
    {f.err}<Button type="submit" kind="primary" busy={f.busy}>{t('lg_setup_go')}</Button>
  </form>
}
type Person = { name: string; login: string; fresh: boolean }
function LinkForm({ who, link, onDone }: { who: Person; link: string; onDone: (signedIn: boolean) => void }) {
  const { t } = useT(), [password, set] = useState(''), f = useForm(async () => { onDone((await auth.linkUse(link, password)).signedIn) })
  return <form className="stack wide" onSubmit={f.submit}>
    <Field label={t('lg_login')} hint={t('lg_login_keep')}>{(id) => <input id={id} className="input" readOnly autoComplete="username" value={who.login} />}</Field>
    <Field label={t('lg_password_new')} hint={t('lg_password_h')}>{(id) => <Password id={id} fresh autoFocus value={password} onChange={set} />}</Field>
    {f.err}<Button type="submit" kind="primary" busy={f.busy}>{t('lg_link_go')}</Button>
  </form>
}
/** Liegt über der Arbeit, wenn die Sitzung mittendrin endet. Dahinter bleibt alles stehen, auch halb Getipptes. */
function Again({ me, onDone }: { me: Me; onDone: () => void }) {
  const { t } = useT(), ref = useRef<HTMLDialogElement>(null), show = () => { if (ref.current && !ref.current.open) ref.current.showModal() }
  useEffect(() => { show(); return () => ref.current?.close() }, [])
  // Esc schließt dieses Fenster nicht. Manche Browser tun es beim zweiten Mal trotzdem, dann kommt es wieder.
  return <dialog ref={ref} className="gate-over" aria-label={t('lg_again_t')} onCancel={(e) => { e.preventDefault() }} onClose={show}><div className="gate-in"><div><h1>{t('lg_again_t')}</h1><p className="muted">{t('lg_again_b')}</p></div><LoginForm me={me} onDone={onDone} />
    <button type="button" className="link" onClick={() => { showFirm(''); location.reload() }}>{t('lg_other')}</button></div></dialog>
}

type At = 'wait' | 'offline' | 'setup' | 'login' | 'link' | 'in' | 'nofirm'
export function Gate({ children }: { children: (onMe: (me: Me | undefined) => void) => ReactNode }) {
  const [lang, setLang] = useState<Lang>(firstLang), [at, setAt] = useState<At>(token() ? 'link' : 'wait'), [out, setOut] = useState(false), me = useRef<Me | undefined>(undefined), [down, setDown] = useState(false)
  useEffect(() => { document.documentElement.lang = lang }, [lang])
  const look = async () => { try { const i = await auth.info(); setAt(i.setup ? 'setup' : i.signedIn ? 'in' : 'login') } catch { setAt('offline') } }
  useEffect(() => {
    let h: ReturnType<typeof setTimeout> | undefined
    setGate({
      out: () => { if (me.current) { setLang(document.documentElement.lang as Lang); setOut(true) } else setAt('login') }, noFirm: () => { setAt('nofirm') },
      // Ein kurzer Aussetzer ist keine Meldung wert.
      line: (on) => { clearTimeout(h); h = on ? undefined : setTimeout(() => { if (me.current) setLang(document.documentElement.lang as Lang); setDown(true) }, 4000); if (on) setDown(false) },
    })
    if (!token()) void look()
    const f = () => { if (token()) location.reload() }; window.addEventListener('hashchange', f); return () => { window.removeEventListener('hashchange', f) }
  }, [])
  const hold = useRef(false)
  useEffect(() => { if (at !== 'offline') return; const h = setInterval(() => { if (!hold.current) void look() }, 5000); return () => clearInterval(h) }, [at])
  useEffect(() => { if (at === 'in') listen() }, [at])
  const enter = () => { signedIn(); setAt('in') }
  // Wer neu ist, hat die Sprache gerade hier gewählt. Danach gilt, was die Person in den Einstellungen sagt.
  const start = () => { signedIn(); void api.prefsSave({ uiLanguage: lang }).catch(() => undefined).then(() => { setAt('in') }) }
  // Meldet sich jemand anderes an, gehört der alte Bildschirm nicht mehr dazu.
  const back = async () => { const a = await auth.account(); if (a.user.id !== me.current?.id) { showFirm(''); location.reload(); return } setOut(false); signedIn(); sendNow(); changed() }
  return <>
    {at === 'in' && children((x) => { me.current = x; showPerson(x?.id ?? '') })}
    {(at !== 'in' || out || down) && <LangCtx.Provider value={lang}><ToastHost><Door hold={(on) => { hold.current = on }} at={at} lang={lang} setLang={setLang} enter={enter} start={start} look={() => void look()} setAt={setAt} />
      {out && me.current && <Again me={me.current} onDone={() => void back()} />}{down && !out && at === 'in' && <Down />}</ToastHost></LangCtx.Provider>}
  </>
}
function Down() { const { t } = useT(); return <div className="gate-line" role="status"><WifiOff size={16} aria-hidden />{t('lg_down')}</div> }
function Door({ hold, at, lang, setLang, enter, start, look, setAt }: { hold: (on: boolean) => void; at: At; lang: Lang; setLang: (l: Lang) => void; enter: () => void; start: () => void; look: () => void; setAt: (a: At) => void }) {
  const { t } = useT(), { text } = useToast(), leave = useSignOut(), p = { lang, setLang }, [link] = useState(token), [who, setWho] = useState<Person | null>(null), [bad, setBad] = useState<unknown>()
  useEffect(() => { if (at === 'link') auth.linkInfo(link).then(setWho, setBad) }, [at])
  // Der Link gilt nur einmal und soll nicht im Verlauf stehen bleiben.
  const clean = () => { history.replaceState(null, '', '#/home') }
  if (at === 'setup') return <Frame {...p} title={t('lg_setup_t')} body={t('lg_setup_b')}><SetupForm onDone={start} /></Frame>
  if (at === 'login') return <Frame {...p} title={t('lg_t')}><LoginForm onDone={enter} /><p className="muted">{t('lg_lost')}</p></Frame>
  const here = person()
  if (at === 'offline' && here && (here.receipt || here.time)) return <Frame {...p} title={t('lg_off_t')} body={t('lt_b')}><OfflineDesk p={here} retry={look} hold={hold} /></Frame>
  if (at === 'offline') return <Frame {...p} title={t('lg_off_t')} body={t('lg_off_b')}><Button icon={RotateCcw} onClick={look}>{t('lg_retry')}</Button></Frame>
  if (at === 'nofirm') return <Frame {...p} title={t('lg_nofirm_t')} body={t('lg_nofirm_b')}><Button busy={leave.busy} onClick={leave.go}>{t('lg_out')}</Button>{leave.dialog}</Frame>
  if (at !== 'link') return null
  if (bad) return <Frame {...p} title={t('lg_link_bad')} body={text(bad)}><Button kind="primary" onClick={() => { clean(); look() }}>{t('lg_t')}</Button></Frame>
  return who && <Frame {...p} title={t(who.fresh ? 'lg_link_t' : 'lg_reset_t', { n: who.name })} body={t(who.fresh ? 'lg_link_b' : 'lg_reset_b')}><LinkForm who={who} link={link} onDone={(inside) => { clean(); if (inside) (who.fresh ? start : enter)(); else setAt('login') }} /></Frame>
}
