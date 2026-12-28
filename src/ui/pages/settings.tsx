import { useEffect, useState } from 'react'
import { Building2, CloudDownload, Copy, FolderOpen, HardDriveDownload, Info, PlugZap, RotateCcw, ShieldCheck, Truck } from 'lucide-react'
import type { AppState, MailSettings, Prefs } from '../../service/types.ts'
import { isEmail } from '../../core/ids.ts'
import { COPYRIGHT, SUPPORT, supportMail, WEBSITE } from '../../core/about.ts'
import { fillName, validNamePattern } from '../../core/filename.ts'
import { kindOn, MODULES, toggled, tradeModules, TRADES, tradeOf, type Trade } from '../../core/modules.ts'
import { api, switchCompany } from '../api.ts'
import { AccountList } from '../accounts.tsx'
import { CompanyAddress, CompanyContact, CompanyTax, ImageField } from '../forms.tsx'
import { Area, Button, Field, IconButton, Logo, Modal, Num, Page, Powered, Segmented, Select, Switch, Text, useBusy, useLoad, useToast } from '../ui.tsx'
import { useMay } from '../may.ts'
import { copyText } from '../clip.ts'
import { LANGS, useT, type Key, type Lang } from '../i18n/index.ts'
import type { Go } from '../app.tsx'
import { CloudRestore, CloudSection } from './cloud.tsx'
import { DevicesTab } from './devices.tsx'
import { ShopsTab } from './shops.tsx'
import { ElsterSetup, showElster } from './elster.tsx'
import { BankSync } from './fints.tsx'
import { AccountTab } from './account.tsx'
import { TeamTab } from './team.tsx'
import type { Call } from '../may.ts'
import { ONLINE } from '../net.ts'
import { UpdateSection } from '../update.tsx'

const TABS = ['me', 'company', 'bank', 'modules', 'docs', 'mail', 'devices', 'shops', 'users', 'look', 'backup', 'about'] as const
/** Welcher Aufruf hinter einer Seite steht. Wer ihn auf dem Server nicht machen darf, sieht sie nicht. */
const BEHIND: Partial<Record<(typeof TABS)[number], Call>> = { company: 'companySave', bank: 'accountSave', modules: 'prefsSave', docs: 'prefsSave', mail: 'mailSave', devices: 'cardDevice', shops: 'shopConnect', backup: 'backup' }
type Tab = (typeof TABS)[number]
export function SettingsPage({ state, go, tab: want }: { state: AppState; go: Go; tab?: string }) {
  const { t } = useT(), may = useMay(), tabs = TABS.filter((v) => (v === 'me' ? !!state.me : v === 'users' ? !!state.me?.rights.includes('users') : (v !== 'shops' || v === want || state.prefs.modules.includes('shops')) && (!BEHIND[v] || may(BEHIND[v])))), tab: Tab = tabs.find((v) => v === want) ?? (tabs.includes('company') ? 'company' : tabs[0]!)
  return <Page title={t('nav_settings')}><Segmented<Tab> label={t('nav_settings')} value={tab} onChange={(v) => go({ page: 'settings', tab: v })} options={tabs.map((v) => ({ value: v, label: t(`se_${v}` as Key) }))} />
    {tab === 'me' ? <AccountTab /> : tab === 'users' ? <TeamTab /> : tab === 'company' ? <CompanyTab state={state} go={go} /> : tab === 'bank' ? <BankTab state={state} go={go} /> : tab === 'modules' ? <ModulesTab state={state} /> : tab === 'docs' ? <DocsTab state={state} /> : tab === 'mail' ? <MailTab /> : tab === 'devices' ? <DevicesTab state={state} go={go} /> : tab === 'shops' ? <ShopsTab state={state} go={go} /> : tab === 'look' ? <LookTab state={state} /> : tab === 'backup' ? <BackupTab state={state} /> : <AboutTab state={state} />}</Page>
}
function CompanyTab({ state, go }: { state: AppState; go: Go }) {
  const { t } = useT(), may = useMay(), toast = useToast(), { busy, run } = useBusy(), [c, set] = useState(state.company!), p = { c, set }
  return <><form onSubmit={(e) => { e.preventDefault(); void run(async () => { await api.companySave(c); toast.ok(t('saved')) }) }}>
    <section className="set"><header><h2>{t('se_company')}</h2><p>{t('wz_company_b')}</p></header><div><CompanyAddress {...p} /><Field label={t('co_logo')} optional hint={t('co_logo_h')}>{() => <ImageField value={c.logo} set={(logo) => set({ ...c, logo })} />}</Field></div></section>
    <section className="set"><header><h2>{t('wz_tax_t')}</h2></header><div><CompanyTax {...p} /></div></section>
    <section className="set"><header><h2>{t('co_contact_t')}</h2><p>{t('co_contact_b')}</p></header><div><CompanyContact {...p} more /><p className="muted">{t('ac_moved')} <button type="button" className="link" onClick={() => go({ page: 'settings', tab: 'bank' })}>{t('se_bank')}</button></p></div></section>
    <div className="actions" style={{ justifyContent: 'flex-end' }}><Button kind="primary" type="submit" busy={busy}>{t('save')}</Button></div>
    <section className="set"><header><h2>{t('fi_t')}</h2><p>{t('fi_h')}</p></header><div>{state.companies.length > 1 && <div className="rows">{state.companies.map((x) => <div key={x.id}><b>{x.name || t('fi_new')}</b>{x.active ? <span className="muted">{t('fi_active')}</span> : <Button small onClick={() => void run(() => switchCompany(() => api.companySelect(x.id)))}>{t('fi_switch')}</Button>}</div>)}</div>}{(!state.me || state.me.admin) && <div><Button icon={Building2} busy={busy} onClick={() => void run(() => switchCompany(() => api.companyAdd()))}>{t('fi_add')}</Button></div>}</div></section></form>
    {showElster(state) && may('elsterOn') && <ElsterSetup />}</>
}
/** Eigene Konten und der Umgang mit Bargeld */
function BankTab({ state, go }: { state: AppState; go: Go }) {
  const { t } = useT(), may = useMay(), { run } = useBusy(), on = state.prefs.modules, turn = (m: 'cashbook' | 'till', v: boolean) => run(() => api.prefsSave({ modules: toggled(on, m, v) }))
  return <>
    <section className="set"><header><h2>{t('ac_t')}</h2><p>{t('ac_b')}</p></header><div><AccountList state={state} /></div></section>
    {on.includes('bank') && may('fintsOn') && <BankSync state={state} />}
    <section className="set"><header><h2>{t('cb_t')}</h2><p>{t('cb_rule')}</p></header><div>
      {state.till === 'ready' ? <div className="note good"><span>{t('cb_by_till')} <button type="button" className="link" onClick={() => go({ page: 'till' })}>{t('ac_open_till')}</button></span></div> : <>
        <Switch checked={on.includes('cashbook')} onChange={(v) => void turn('cashbook', v)} label={t('cb_way_book')} hint={t('cb_way_book_h')} />
        {!ONLINE && <Switch checked={on.includes('till')} onChange={(v) => void turn('till', v)} label={t('cb_way_till')} hint={t('cb_way_till_h')} />}
        <div className="actions">{on.includes('cashbook') && <Button onClick={() => go({ page: 'bank', tab: 'cash' })}>{t('ac_open_book')}</Button>}{!ONLINE && on.includes('till') && <Button onClick={() => go({ page: 'till' })}>{t('cb_till_setup')}</Button>}</div></>}
      <p className="muted">{t('cb_2028')}</p></div></section>
  </>
}
function ModulesTab({ state }: { state: AppState }) {
  const { t } = useT(), { run } = useBusy(), on = state.prefs.modules, save = (modules: Prefs['modules']) => void run(() => api.prefsSave({ modules }))
  return <section className="set"><header><h2>{t('se_modules')}</h2><p>{t('mo_h')}</p></header><div>
    <Field label={t('mo_trade')}>{() => <Segmented<Trade | ''> label={t('mo_trade')} value={tradeOf(on) ?? ''} onChange={(v) => v && save(tradeModules(v, on))} options={(Object.keys(TRADES) as Trade[]).map((v) => ({ value: v, label: t(`tr_${v}`) }))} />}</Field>
    {MODULES.filter((m) => !ONLINE || m !== 'till').map((m) => <Switch key={m} checked={on.includes(m)} onChange={(v) => save(toggled(on, m, v))} label={t(`md_${m}`)} hint={t(`mdb_${m}`)} />)}
  </div></section>
}
const NAMES = ['{BELEGART}_{NUMMER}', '{NUMMER}_{KUNDE}', '{DATUM}_{NUMMER}_{KUNDE}', '{BELEGART}_{NUMMER}_{KUNDE}']
/** Fertige Muster mit Beispiel, damit niemand Platzhalter tippen muss. */
function FileNameField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { t } = useT(), [own, setOwn] = useState(!NAMES.includes(value)), date = new Date().toISOString().slice(0, 10)
  const show = (f: string) => `${fillName(f, { BELEGART: 'Rechnung', NUMMER: `RE-${date.slice(0, 4)}-0042`, DATUM: date, JAHR: date.slice(0, 4), MONAT: date.slice(5, 7), KUNDE: 'Muster GmbH', KUNDENNUMMER: '10001' })}.pdf`
  return <><Field label={t('fn_label')} hint={own && validNamePattern(value) ? show(value) : undefined}>{(id) => <Select id={id} value={own ? 'own' : value} onChange={(v) => { setOwn(v === 'own'); if (v !== 'own') onChange(v) }} options={[...NAMES.map((v) => ({ value: v, label: show(v) })), { value: 'own', label: t('fn_own') }]} />}</Field>
    {own && <Field label={t('fn_own')} error={validNamePattern(value) ? undefined : t('e_file_name', { NUMMER: '{NUMMER}' })} hint={t('fn_vars')}>{(id) => <Text id={id} value={value} onChange={onChange} />}</Field>}</>
}
function DocsTab({ state }: { state: AppState }) {
  const { t } = useT(), toast = useToast(), { busy, run } = useBusy(), [p, set] = useState<Prefs>(state.prefs), u = (x: Partial<Prefs>) => set({ ...p, ...x }), [start, setStart] = useState<Record<string, string>>({})
  const all = ['invoice', 'quote', 'order', 'delivery', 'proforma', 'self_billing', 'dunning'] as const, series = all.filter((s) => s === 'dunning' || kindOn(s, state.prefs.modules)), { data: next } = useLoad(async () => Object.fromEntries(await Promise.all(series.map(async (s) => [s, await api.numberPeek(s)] as const))))
  return <div>
    <section className="set"><header><h2>{t('se_docs')}</h2></header><div className="grid g2"><Field label={t('se_paydays')}>{(id) => <Num id={id} max={0} value={String(p.paymentDays)} onChange={(v) => u({ paymentDays: Math.min(365, Number(v) || 0) })} />}</Field><Field label={t('se_default_format')}>{(id) => <Select id={id} value={p.defaultEFormat} onChange={(defaultEFormat) => u({ defaultEFormat })} options={(['zugferd', 'xrechnung-cii', 'xrechnung-ubl'] as const).map((v) => ({ value: v, label: t(`f_${v}` as Key) }))} />}</Field><Field label={t('ed_doclang')}>{(id) => <Select id={id} value={p.docLanguage} onChange={(docLanguage) => u({ docLanguage })} options={[{ value: 'de', label: t('dl_de') }, { value: 'de-tr', label: t('dl_de-tr') }]} />}</Field><FileNameField value={p.fileName} onChange={(fileName) => u({ fileName })} /></div></section>
    <section className="set"><header><h2>{t('se_numbers')}</h2><p>{t('se_numbers_h', { YYYY: '{YYYY}', MM: '{MM}', NNNN: '{NNNN}' })}</p></header><div>{series.map((s) => <div key={s} className="grid" style={{ gridTemplateColumns: 'minmax(0,1fr) 170px' }}><Field label={t(`ns_${s}` as Key)} hint={next && t('se_next', { n: next[s].number })}>{(id) => <Text id={id} value={p.numberFormats[s]} onChange={(v) => u({ numberFormats: { ...p.numberFormats, [s]: v } })} />}</Field><Field label={t('se_start')}>{(id) => <div style={{ display: 'flex', gap: 6 }}><Num id={id} max={0} placeholder={next ? String(next[s].seq) : ''} value={start[s] ?? ''} onChange={(v) => setStart({ ...start, [s]: v })} /><Button disabled={!start[s]} onClick={() => void run(async () => { const n = await api.numberSet(s, Number(start[s])); setStart({ ...start, [s]: '' }); toast.ok(t('se_next', { n })) })}>OK</Button></div>}</Field></div>)}<p className="muted">{t('se_start_h')}</p></div></section>
    <div className="actions" style={{ justifyContent: 'flex-end' }}><Button kind="primary" busy={busy} onClick={() => void run(async () => { await api.prefsSave(p); toast.ok(t('saved')) })}>{t('save')}</Button></div></div>
}
function LookTab({ state }: { state: AppState }) {
  const { t, lang } = useT(), { run } = useBusy()
  return <section className="set"><header><h2>{t('se_look')}</h2><p>{t('se_look_h')}</p></header><div>
    <Field label={t('language')}>{() => <Segmented<Lang> label={t('language')} value={lang} onChange={(uiLanguage) => void run(() => api.prefsSave({ uiLanguage }))} options={LANGS} />}</Field>
    <Field label={t('theme')}>{() => <Segmented label={t('theme')} value={state.prefs.theme} onChange={(theme) => void run(() => api.prefsSave({ theme }))} options={(['system', 'light', 'dark'] as const).map((v) => ({ value: v, label: t(`theme_${v}` as Key) }))} />}</Field>
  </div></section>
}
function MailTab() {
  const { t } = useT(), toast = useToast(), { busy, run } = useBusy(), { data } = useLoad(() => api.mail()), { data: meta } = useLoad(() => api.meta()), [s, set] = useState<MailSettings>(), [pw, setPw] = useState({ smtp: '', imap: '' }), [preset, setPreset] = useState(''), [folders, setFolders] = useState<string[]>([])
  useEffect(() => { if (data && !s) set(data) }, [data])
  if (!s || !meta) return null
  const apply = (id: string, base = s) => { const p = meta.presets.find((x) => x.id === id); setPreset(id); if (!p) return; set({ ...base, smtp: { ...base.smtp, ...p.smtp, user: base.fromAddress }, imap: p.imap ? { ...base.imap, ...p.imap, user: base.fromAddress } : { ...base.imap, enabled: false, host: '' } }) }
  const address = (v: string) => { const x = { ...s, fromAddress: v }, hit = isEmail(v) && meta.presets.find((p) => p.domains.includes(v.split('@')[1].toLowerCase())); if (hit) apply(hit.id, x); else set({ ...x, smtp: { ...x.smtp, user: x.smtp.user === s.fromAddress ? v : x.smtp.user }, imap: { ...x.imap, user: x.imap.user === s.fromAddress ? v : x.imap.user } }) }
  const hint = meta.presets.find((p) => p.id === preset)?.hint, imapPw = pw.imap || (!s.imap.hasPassword || pw.smtp ? pw.smtp : '')
  const save = () => run(async () => { const r = await api.mailSave(s, { ...(pw.smtp ? { smtp: pw.smtp } : {}), ...(s.imap.enabled && imapPw ? { imap: imapPw } : {}) }); set(r); setPw({ smtp: '', imap: '' }); toast.ok(t('saved')) })
  const server = (k: 'smtp' | 'imap') => <div className="grid" style={{ gridTemplateColumns: 'minmax(0,1fr) 90px 150px' }}><Field label={t('ml_host')}>{(id) => <Text id={id} value={s[k].host} onChange={(host) => set({ ...s, [k]: { ...s[k], host: host.trim() } })} />}</Field><Field label={t('ml_port')}>{(id) => <Text id={id} inputMode="numeric" value={String(s[k].port)} onChange={(v) => set({ ...s, [k]: { ...s[k], port: Number(v.replace(/\D/g, '')) || 0 } })} />}</Field><Field label={t('ml_secure')}>{(id) => <Select id={id} value={s[k].secure ? 'ssl' : 'starttls'} onChange={(v) => set({ ...s, [k]: { ...s[k], secure: v === 'ssl' } })} options={[{ value: 'ssl', label: t('ml_ssl') }, { value: 'starttls', label: t('ml_starttls') }]} />}</Field></div>
  const login = (k: 'smtp' | 'imap') => <div className="grid g2"><Field label={t('ml_user')}>{(id) => <Text id={id} value={s[k].user} onChange={(user) => set({ ...s, [k]: { ...s[k], user } })} />}</Field><Field label={t('ml_pass')}>{(id) => <Text id={id} type="password" autoComplete="new-password" placeholder={s[k].hasPassword ? t('ml_pass_set') : k === 'imap' && pw.smtp ? t('ml_same_pass') : ''} value={pw[k]} onChange={(v) => setPw({ ...pw, [k]: v })} />}</Field></div>
  return <form onSubmit={(e) => { e.preventDefault(); void save() }}>
    <section className="set"><header><h2>{t('se_mail')}</h2></header><div><div className="grid g2"><Field label={t('ml_from')} error={s.fromAddress && !isEmail(s.fromAddress) ? t('i_email_invalid') : undefined}>{(id) => <Text id={id} type="email" value={s.fromAddress} onChange={address} />}</Field><Field label={t('ml_provider')}>{(id) => <Select id={id} value={preset} onChange={(v) => apply(v)} options={[{ value: '', label: '–' }, ...meta.presets.map((p) => ({ value: p.id, label: p.label }))]} />}</Field><Field label={t('ml_fromname')} optional>{(id) => <Text id={id} value={s.fromName} onChange={(fromName) => set({ ...s, fromName })} />}</Field></div><Switch checked={!!s.bcc} onChange={(v) => set({ ...s, bcc: v ? s.fromAddress : undefined })} label={t('ml_bcc')} />{s.bcc !== undefined && <Field label={t('ml_bcc_to')} error={s.bcc && !isEmail(s.bcc) ? t('i_email_invalid') : undefined}>{(id) => <Text id={id} type="email" value={s.bcc} onChange={(bcc) => set({ ...s, bcc })} />}</Field>}{hint && <div className="note"><Info size={17} aria-hidden /><span>{t(hint as Key)}</span></div>}</div></section>
    <section className="set"><header><h2>{t('ml_out')}</h2></header><div>{server('smtp')}{login('smtp')}<div><Button icon={PlugZap} busy={busy} onClick={() => void run(async () => { await api.mailTestSmtp(s, pw.smtp || undefined); toast.ok(t('ml_ok')) })}>{t('ml_test')}</Button></div></div></section>
    <section className="set"><header><h2>{t('ml_in')}</h2><p>{t('ml_imap_h')}</p></header><div><Switch checked={s.imap.enabled} onChange={(enabled) => set({ ...s, imap: { ...s.imap, enabled } })} label={t('ml_imap_on')} />{s.imap.enabled && <>{server('imap')}{login('imap')}<div className="grid g2"><Field label={t('ml_folder')}>{(id) => (folders.length ? <Select id={id} value={s.imap.folder} onChange={(folder) => set({ ...s, imap: { ...s.imap, folder } })} options={[...new Set([s.imap.folder, ...folders])].map((f) => ({ value: f, label: f }))} /> : <Text id={id} value={s.imap.folder} onChange={(folder) => set({ ...s, imap: { ...s.imap, folder } })} />)}</Field><Field label={t('ml_since')}>{(id) => <Num id={id} max={0} value={String(s.imap.sinceDays)} onChange={(v) => set({ ...s, imap: { ...s.imap, sinceDays: Math.max(1, Number(v) || 1) } })} />}</Field></div><Switch checked={s.imap.plainPdf} onChange={(plainPdf) => set({ ...s, imap: { ...s.imap, plainPdf } })} label={t('ml_plain')} /><div><Button icon={PlugZap} busy={busy} onClick={() => void run(async () => { const r = await api.mailTestImap(s, imapPw || undefined); setFolders(r.folders); toast.ok(t('ml_ok')) })}>{t('ml_test')}</Button></div></>}</div></section>
    <section className="set"><header><h2>{t('ed_texts')}</h2><p>{t('ml_vars', {})}</p></header><div><Field label={t('ml_subject')}>{(id) => <Text id={id} value={s.subject} onChange={(subject) => set({ ...s, subject })} />}</Field><Field label={t('ml_body')}>{(id) => <Area id={id} rows={7} value={s.body} onChange={(body) => set({ ...s, body })} />}</Field></div></section>
    <div className="actions" style={{ justifyContent: 'flex-end' }}><Button kind="primary" type="submit" busy={busy}>{t('save')}</Button></div></form>
}
function BackupTab({ state }: { state: AppState }) {
  const { t, locale } = useT(), toast = useToast(), { busy, run } = useBusy(), [ask, setAsk] = useState(false), [move, setMove] = useState(false), [cloud, setCloud] = useState(false), { data: cl } = useLoad(() => api.cloud()), p = state.prefs
  return <div>
    <section className="set"><header><h2>{t('bk_now')}</h2><p>{t('bk_now_h')}</p></header><div><div className="actions"><Button kind="primary" icon={HardDriveDownload} busy={busy} onClick={() => void run(async () => { const f = await api.backup(); if (f) toast.ok(t('file_saved', { p: f })) })}>{t('bk_now')}</Button><span className="muted">{p.lastBackup ? t('bk_last', { d: new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(p.lastBackup)) }) : t('bk_never')}</span></div><p className="muted">{t('bk_retention')}</p></div></section>
    <section className="set"><header><h2>{t('bk_auto')}</h2><p>{t('bk_auto_h')}</p></header><div>{state.me && <p className="marks"><ShieldCheck size={18} aria-hidden />{t('kt_2fa_on')}</p>}<div className="actions"><Button call="backupDir" icon={FolderOpen} onClick={() => void run(() => api.backupDir())}>{t('bk_pick')}</Button>{p.backupDir && <><span className="path">{p.backupDir}</span><Button small kind="ghost" onClick={() => void run(() => api.prefsSave({ backupDir: undefined }))}>{t('remove')}</Button></>}</div></div></section>
    <CloudSection />
    <section className="set"><header><h2>{t('bk_restore')}</h2><p>{t('bk_restore_h')}</p></header><div><div className="actions"><Button icon={RotateCcw} onClick={() => setAsk(true)}>{t('cl_from_file')}</Button><Button icon={CloudDownload} onClick={() => setCloud(true)}>{t('cl_from_cloud')}</Button><Button call="showData" kind="ghost" icon={FolderOpen} onClick={() => void run(() => api.showData())}>{t('bk_folder')}</Button></div></div></section>
    <section className="set"><header><h2>{t('um_t')}</h2><p>{t('um_h')}</p></header><div>{state.moved ? <><p>{t('um_bar', { d: new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(state.moved.at)) })}</p><div className="actions"><Button icon={HardDriveDownload} busy={busy} onClick={() => void run(async () => { const f = await api.backup(); if (f) toast.ok(t('file_saved', { p: f })) })}>{t('um_again')}</Button><Button kind="ghost" onClick={() => setMove(true)}>{t('um_back')}</Button></div></> : <div><Button icon={Truck} onClick={() => setMove(true)}>{t('um_go')}</Button></div>}</div></section>
    {move && (state.moved ? <Modal title={t('um_back')} onClose={() => setMove(false)} footer={<><Button onClick={() => setMove(false)}>{t('cancel')}</Button><Button kind="primary" busy={busy} onClick={() => void run(async () => { await api.moveBack(); setMove(false) })}>{t('um_back')}</Button></>}><p>{t('um_back_c')}</p></Modal>
      : <Modal title={t('um_t')} onClose={() => setMove(false)} footer={<><Button onClick={() => setMove(false)}>{t('cancel')}</Button><Button kind="primary" icon={HardDriveDownload} busy={busy} onClick={() => void run(async () => { const f = await api.moveOut(); setMove(false); if (f) toast.ok(t('file_saved', { p: f })) })}>{t('um_go')}</Button></>}><p>{t('um_how')}</p><p className="muted">{t('um_lock')}</p></Modal>)}
    {cloud && <CloudRestore replace active={!!cl?.active} onClose={() => setCloud(false)} />}
    {ask && <Modal title={t('bk_restore')} onClose={() => setAsk(false)} footer={<><Button onClick={() => setAsk(false)}>{t('cancel')}</Button><Button kind="primary" busy={busy} onClick={() => void run(async () => { const f = await api.restore(); setAsk(false); if (f) toast.ok(t('bk_restore_ok', { p: f })) })}>{t('bk_restore')}</Button></>}><p>{t('bk_restore_confirm')}</p><p className="muted">{t('bk_restore_h')}</p></Modal>}</div>
}
function AboutTab({ state }: { state: AppState }) {
  const { t } = useT(), toast = useToast(), { run } = useBusy(), { data } = useLoad(() => api.meta()), [read, setRead] = useState<'licence' | 'parts'>()
  const info = `Neu-Rechnung ${state.version}\r\n${data?.system ?? ''}\r\n${data?.rules ?? ''}`, copy = (v: string) => void run(async () => { await copyText(v); toast.ok(t('ti_copied')) })
  return <div>
    <div className="about"><Logo size={52} /><div><h2>Neu-Rechnung</h2><p>{t('ab_version')} {state.version}</p><p className="muted"><Powered /></p></div></div>
    {!ONLINE && <UpdateSection />}
    <section className="set"><header><h2>{t('ab_help')}</h2><p>{t('ab_help_h')}</p></header><div className="contact">
      <div><span>{t('ab_web')}</span><button type="button" className="link" onClick={() => void run(() => api.openExternal(WEBSITE))}>www.ubden.com</button></div>
      <div><span>{t('ab_mail')}</span><button type="button" className="link" onClick={() => void run(() => api.openExternal(supportMail(`Neu-Rechnung ${state.version}`, info)))}>{SUPPORT}</button><IconButton icon={Copy} label={t('ab_copy_mail')} onClick={() => copy(SUPPORT)} /></div>
      <p className="muted">{t('ab_mail_h')}</p>
    </div></section>
    <section className="set"><header><h2>{t('ab_program')}</h2></header><div>
      <dl className="dl"><dt>{t('rules_used')}</dt><dd>{data?.rules}</dd><dt>{t('ab_system')}</dt><dd>{data?.system}</dd>{state.dataDir && <><dt>{t('data_folder')}</dt><dd>{state.dataDir}</dd></>}</dl>
      <div className="actions"><Button icon={Copy} disabled={!data} onClick={() => copy(info)}>{t('ab_copy')}</Button><Button call="showData" kind="ghost" icon={FolderOpen} onClick={() => void run(() => api.showData())}>{t('bk_folder')}</Button></div>
    </div></section>
    <section className="set"><header><h2>{t('ab_terms')}</h2><p>{t('ab_terms_h')}</p></header><div>
      <ul className="about-list"><li>{t('ab_l_use')}</li><li>{t('ab_l_share')}</li><li>{t('ab_l_liable')}</li><li>{t('ab_l_brand')}</li><li>{t('ab_l_parts')}</li></ul>
      <p className="muted">{t('ab_l_text')}</p>
      <div className="actions"><Button onClick={() => setRead('licence')}>{t('ab_read')}</Button><Button kind="ghost" onClick={() => setRead('parts')}>{t('ab_parts')}</Button></div>
      <p className="muted">{COPYRIGHT}</p>
    </div></section>
    <section className="set"><header><h2>{t('ab_data')}</h2></header><div><p>{t('ab_local')}</p><p className="muted">{t('ab_law')}</p></div></section>
    {read && <Legal which={read} onClose={() => setRead(undefined)} />}
  </div>
}
function Legal({ which, onClose }: { which: 'licence' | 'parts'; onClose: () => void }) {
  const { t } = useT(), { data } = useLoad(() => api.legal(which), [which])
  return <Modal wide title={t(which === 'licence' ? 'ab_licence' : 'ab_parts')} onClose={onClose} footer={<Button kind="primary" onClick={onClose}>{t('close')}</Button>}><pre className="legal-text">{data}</pre></Modal>
}
