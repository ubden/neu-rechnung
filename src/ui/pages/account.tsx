/** Mein Konto: Name, Passwort, zweiter Faktor und angemeldete Geräte. Nur auf dem Server. */
import { useState } from 'react'
import { Copy, KeyRound, LogOut, MonitorSmartphone, ShieldCheck, ShieldOff, Smartphone } from 'lucide-react'
import { auth } from '../net.ts'
import { copyText } from '../clip.ts'
import { useInstall } from '../install.ts'
import { Button, Field, IconButton, Modal, Text, useBusy, useLoad, useToast } from '../ui.tsx'
import { useT } from '../i18n/index.ts'
import { Password, useSignOut } from './login.tsx'

export const useWhen = () => { const { locale } = useT(); return (s: string) => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(s)) }

export function AccountTab() {
  const { t } = useT(), when = useWhen(), toast = useToast(), { busy, run } = useBusy(), { data: a, reload } = useLoad(() => auth.account()), leave = useSignOut(), [name, setName] = useState<string>(), [dlg, setDlg] = useState<'password' | 'on' | 'off' | null>(null)
  if (!a) return null
  const done = () => { setDlg(null); reload() }
  return <>
    <section className="set"><header><h2>{t('kt_t')}</h2><p>{t('kt_h')}</p></header><div>
      <form className="grid g2" onSubmit={(e) => { e.preventDefault(); void run(async () => { await auth.rename(name ?? a.user.name); toast.ok(t('saved')); setName(undefined); reload() }) }}>
        <Field label={t('lg_name')}>{(id) => <Text id={id} autoComplete="name" value={name ?? a.user.name} onChange={setName} />}</Field>
        <Field label={t('lg_login')}>{(id) => <Text id={id} value={a.user.login} disabled onChange={() => {}} />}</Field>
        {name !== undefined && name.trim() !== a.user.name && <div><Button type="submit" kind="primary" busy={busy} disabled={!name.trim()}>{t('save')}</Button></div>}
      </form>
      <div className="actions"><Button icon={KeyRound} onClick={() => setDlg('password')}>{t('kt_pw')}</Button><Button icon={LogOut} busy={leave.busy} onClick={leave.go}>{t('lg_out')}</Button></div>{leave.dialog}</div></section>
    <section className="set"><header><h2>{t('kt_2fa')}</h2><p>{t('kt_2fa_h')}</p></header><div>
      <p className="marks">{a.user.totp ? <><ShieldCheck size={18} aria-hidden />{t('kt_2fa_on')}</> : <><ShieldOff size={18} aria-hidden />{t('kt_2fa_off')}</>}</p>
      <div><Button onClick={() => setDlg(a.user.totp ? 'off' : 'on')}>{t(a.user.totp ? 'kt_2fa_stop' : 'kt_2fa_go')}</Button></div></div></section>
    <section className="set"><header><h2>{t('kt_dev')}</h2><p>{t('kt_dev_h')}</p></header><div><div className="rows">{a.sessions.map((s) => <div key={s.id}><span className="marks"><MonitorSmartphone size={16} aria-hidden /><span>{s.agent}<small className="muted block">{s.current ? t('kt_dev_this') : t('kt_dev_last', { d: when(s.seenAt) })}</small></span></span>
      {!s.current && <Button small busy={busy} onClick={() => void run(async () => { await auth.sessionEnd(s.id); reload() })}>{t('lg_out')}</Button>}</div>)}</div></div></section>
    <PhoneSection />
    {dlg === 'password' && <PasswordDialog onClose={() => setDlg(null)} onDone={() => { toast.ok(t('kt_pw_ok')); done() }} />}
    {dlg === 'on' && <FactorDialog onClose={() => setDlg(null)} onDone={done} />}
    {dlg === 'off' && <OffDialog onClose={() => setDlg(null)} onDone={done} />}
  </>
}
function PhoneSection() {
  const { t } = useT(), { data } = useLoad(() => auth.phone(), [], true), install = useInstall()
  return <section className="set"><header><h2>{t('ph_t')}</h2><p>{t('ph_h')}</p></header><div>
    {data?.qr ? <div className="factor"><img alt={t('kt_qr')} src={`data:image/svg+xml;utf8,${encodeURIComponent(data.qr)}`} width={150} height={150} /><div className="stack"><p>{t('ph_b')}</p></div></div> : data && <p>{t('ph_no')}</p>}
    {install && <div><Button icon={Smartphone} onClick={install}>{t('ph_go')}</Button></div>}</div></section>
}
function PasswordDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { t } = useT(), { busy, run } = useBusy(), [old, setOld] = useState(''), [next, setNext] = useState('')
  return <Modal title={t('kt_pw')} onClose={onClose} footer={<><Button onClick={onClose}>{t('cancel')}</Button><Button kind="primary" busy={busy} disabled={!old || !next} onClick={() => void run(async () => { await auth.password(old, next); onDone() })}>{t('save')}</Button></>}>
    <Field label={t('kt_pw_old')}>{(id) => <Password id={id} value={old} onChange={setOld} />}</Field><Field label={t('lg_password_new')} hint={t('lg_password_h')}>{(id) => <Password id={id} fresh value={next} onChange={setNext} />}</Field><p className="muted">{t('kt_pw_h')}</p>
  </Modal>
}
/** Erst abscannen und bestätigen, dann die Ersatzcodes. Ohne sie wäre mit dem Telefon auch der Zugang weg. */
function FactorDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { t } = useT(), toast = useToast(), { busy, run } = useBusy(), { data: x } = useLoad(() => auth.totpNew(), [], true), [code, setCode] = useState(''), [password, setPassword] = useState(''), [codes, setCodes] = useState<string[]>()
  if (codes) return <Modal title={t('kt_codes_t')} onClose={onDone} footer={<><Button icon={Copy} onClick={() => void run(async () => { await copyText(codes.join('\r\n')); toast.ok(t('ti_copied')) })}>{t('copy')}</Button><Button kind="primary" onClick={onDone}>{t('kt_codes_ok')}</Button></>}><p>{t('kt_codes_b')}</p><div className="codes">{codes.map((c) => <code key={c}>{c}</code>)}</div></Modal>
  if (!x) return null
  return <Modal title={t('kt_2fa')} onClose={onClose} footer={<><Button onClick={onClose}>{t('cancel')}</Button><Button kind="primary" busy={busy} disabled={code.trim().length < 6 || !password} onClick={() => void run(async () => { setCodes(await auth.totpOn(x.secret, code, password)) })}>{t('kt_2fa_go')}</Button></>}>
    <p>{t('kt_2fa_b')}</p>
    <div className="factor"><img alt={t('kt_qr')} src={`data:image/svg+xml;utf8,${encodeURIComponent(x.qr)}`} width={176} height={176} /><div className="stack"><p className="muted">{t('kt_secret')}</p><code>{x.secret.match(/.{1,4}/g)!.join(' ')}</code></div></div>
    <div className="grid g2"><Field label={t('lg_code')}>{(id) => <Text id={id} inputMode="numeric" autoComplete="one-time-code" value={code} onChange={setCode} />}</Field><Field label={t('kt_pw_old')}>{(id) => <Password id={id} value={password} onChange={setPassword} />}</Field></div>
  </Modal>
}
function OffDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { t } = useT(), { busy, run } = useBusy(), [password, set] = useState('')
  return <Modal title={t('kt_2fa')} onClose={onClose} footer={<><Button onClick={onClose}>{t('cancel')}</Button><Button kind="danger" busy={busy} disabled={!password} onClick={() => void run(async () => { await auth.totpOff(password); onDone() })}>{t('kt_2fa_stop')}</Button></>}><p>{t('kt_2fa_stop_b')}</p><Field label={t('kt_pw_old')}>{(id) => <Password id={id} value={password} onChange={set} />}</Field></Modal>
}
/** Einmal sichtbarer Link zum Weitergeben */
export function LinkBox({ link, mail }: { link: string; /** Betreff und Text für eine E-Mail */ mail: { subject: string; body: string } }) {
  const { t } = useT(), toast = useToast(), { run } = useBusy()
  return <><div className="copy"><code>{link}</code><IconButton icon={Copy} label={t('copy')} onClick={() => void run(async () => { await copyText(link); toast.ok(t('ti_copied')) })} /></div>
    <p><a href={`mailto:?subject=${encodeURIComponent(mail.subject)}&body=${encodeURIComponent(mail.body)}`}>{t('bn_mail')}</a></p></>
}
