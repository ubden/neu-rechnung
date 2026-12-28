import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, CloudDownload, FolderOpen, RotateCcw } from 'lucide-react'
import type { Company } from '../../core/types.ts'
import type { AppState } from '../../service/types.ts'
import { tradeModules, TRADES, tradeOf, type Trade } from '../../core/modules.ts'
import { isBic, isEmail, isIban, isVatId } from '../../core/ids.ts'
import { api } from '../api.ts'
import { CompanyAddress, CompanyContact, CompanyTax, ImageField } from '../forms.tsx'
import { Button, cx, Field, Logo, Menu, Powered, useBusy, useDebounced, useLoad } from '../ui.tsx'
import { PdfView } from '../pdf.tsx'
import { sampleDoc } from '../sample.ts'
import { LANGS, useT, type Key, type Lang } from '../i18n/index.ts'
import { TemplateThumbs } from './templates.tsx'
import { CloudRestore } from './cloud.tsx'

const STEPS: { t: Key; b: Key }[] = [{ t: 'wz_lang_t', b: 'wz_lang_b' }, { t: 'wz_company_t', b: 'wz_company_b' }, { t: 'wz_tax_t', b: 'wz_tax_b' }, { t: 'wz_contact_t', b: 'wz_contact_b' }, { t: 'wz_look_t', b: 'wz_look_b' }]
/** Ersteinrichtung. Rechts entsteht mit jeder Eingabe die eigene Rechnung. */
export function Wizard({ state, lang, setLang }: { state: AppState; lang: Lang; setLang: (l: Lang) => void }) {
  const { t } = useT(), [step, setStep] = useState(0), [strict, setStrict] = useState(false), [tpl, setTpl] = useState('modern'), [trade, setTrade] = useState<Trade>(tradeOf(state.prefs.modules) ?? 'all'), { busy, run } = useBusy(), [cloud, setCloud] = useState(false)
  const [c, set] = useState<Company>(state.company ?? { name: '', country: 'DE', contactName: state.me?.name, smallBusiness: false, turnoverAbove800k: false })
  const ok = [true, !!(c.name.trim() && c.street && c.zip && c.city), !!((c.vatId && isVatId(c.vatId)) || (!c.vatId && c.taxNumber)), !!(c.contactName && c.phone && isEmail(c.email) && isIban(c.iban) && (!c.bic || isBic(c.bic))), true][step]
  // Wer eine weitere Firma anlegt, kann jederzeit zur vorigen zurück.
  const back = state.companies.find((x) => !x.active && x.name)
  // Jeder Schritt beginnt im ersten Feld; Enter führt weiter.
  const form = useRef<HTMLFormElement>(null)
  useEffect(() => { form.current?.querySelector<HTMLInputElement>('input:not([type=checkbox])')?.focus() }, [step])
  const next = () => { if (!ok) { setStrict(true); return } setStrict(false); setStep(step + 1) }
  const finish = () => run(async () => { await api.prefsSave({ uiLanguage: lang, defaultTemplate: tpl, modules: tradeModules(trade, state.prefs.modules) }); await api.companySave(c) })
  const shown = useDebounced(c, 350), doc = useMemo(() => ({ ...sampleDoc(shown.smallBusiness), templateId: tpl }), [shown.smallBusiness, tpl])
  const { data: pdf } = useLoad(() => api.docPreview(doc, undefined, { ...shown, name: shown.name || 'Ihre Firma' }), [shown, doc], true)
  const p = { c, set, strict }
  return <div className="wizard">
    <form ref={form} className="wz-form" onSubmit={(e) => { e.preventDefault(); if (step === 4) void finish(); else next() }}>
      {back && <div><Button kind="ghost" small icon={ArrowLeft} busy={busy} onClick={() => void run(() => api.companyDiscard())}>{t('fi_back', { n: back.name })}</Button></div>}
      <header>{step === 0 ? <Logo size={46} /> : <span className="muted">{t('wz_step', { a: step, b: 4 })}</span>}<h1>{t(STEPS[step].t)}</h1><p>{t(STEPS[step].b)}</p></header>
      {step === 0 && <div className="langs" role="radiogroup" aria-label={t('language')}>{LANGS.map(({ value: v, label: l }) => <button key={v} type="button" role="radio" aria-checked={lang === v} className={cx('choice', lang === v && 'on')} onClick={() => setLang(v)}>{l}</button>)}</div>}
      {step === 1 && <><CompanyAddress {...p} /><Field label={t('wz_trade')} hint={t('wz_trade_h')}>{() => <div className="trades" role="radiogroup" aria-label={t('wz_trade')}>{(Object.keys(TRADES) as Trade[]).map((v) => <button key={v} type="button" role="radio" aria-checked={trade === v} className={cx('choice', trade === v && 'on')} onClick={() => setTrade(v)}>{t(`tr_${v}`)}</button>)}</div>}</Field></>}{step === 2 && <CompanyTax {...p} />}{step === 3 && <CompanyContact {...p} />}
      {step === 4 && <><Field label={t('co_logo')} optional hint={t('co_logo_h')}>{() => <ImageField value={c.logo} set={(v) => set({ ...c, logo: v })} />}</Field><TemplateThumbs value={tpl} onChange={setTpl} company={shown} /></>}
      <div className="wz-nav">
        {step === 0 ? <Menu kind="ghost" icon={RotateCcw} label={t('wz_restore')} items={[{ label: t('cl_from_file'), call: 'restore' as const, icon: FolderOpen, onClick: () => void run(async () => { await api.restore() }) }, { label: t('cl_from_cloud'), call: 'cloudOpen' as const, icon: CloudDownload, onClick: () => setCloud(true) }]} /> : <Button kind="ghost" onClick={() => { setStrict(false); setStep(step - 1) }}>{t('back')}</Button>}
        <Button kind="primary" type="submit" busy={busy}>{t(step === 0 ? 'wz_start' : step === 4 ? 'wz_finish' : 'next')}</Button>
      </div>
      {step === 0 && <p className="powered"><Powered /></p>}
    </form>
    {cloud && <CloudRestore replace={false} onClose={() => setCloud(false)} />}
    <div className="wz-paper" aria-hidden><PdfView bytes={pdf} maxPages={1} /></div>
  </div>
}
