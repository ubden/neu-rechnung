import { useState } from 'react'
import { CreditCard, Landmark, Pencil, Plus, Star, Trash2, Undo2 } from 'lucide-react'
import type { AppState } from '../service/types.ts'
import { accountLabel, accountTitle, bankOf, CASH, formatIban, PRIVATE, withBankName, type Account } from '../core/accounts.ts'
import { isBic, isIban } from '../core/ids.ts'
import { corporate } from '../core/legal-rules.ts'
import { api } from './api.ts'
import { Button, Field, IconButton, Modal, Select, Switch, Text, useBusy, useToast } from './ui.tsx'
import { useT } from './i18n/index.ts'

export const liveAccounts = (s: AppState): Account[] => s.accounts.filter((a) => !a.off)
/** Auswahl eines Kontos. `pays` nimmt auch Kassenbuch und private Auslage auf, `keep` eine Angabe, die es nicht mehr zur Wahl gibt. */
export function AccountSelect({ state, value, onChange, id, pays, keep }: { state: AppState; value: string; onChange: (v: string) => void; id?: string; pays?: boolean; keep?: string }) {
  const { t } = useT(), list = state.accounts.filter((a) => !a.off || a.id === keep)
  return <Select id={id} value={value} onChange={onChange} options={[...list.map((a) => ({ value: a.id, label: accountLabel(a, t('bk_account')) })), ...(pays && (state.cashbook || keep === CASH) ? [{ value: CASH, label: t('ac_cash') }] : []), ...(pays ? [{ value: PRIVATE, label: t(corporate(state.company) ? 'ac_private_corp' : 'ac_private') }] : [])]} />
}
/** Neues Konto oder Änderung. Für ein Bankkonto genügt die IBAN, alles andere ergibt sich oder ist freiwillig. */
export function AccountDialog({ account: a, wallet, state, onClose }: { account?: Account; wallet?: boolean; state: AppState; onClose: () => void }) {
  const { t } = useT(), toast = useToast(), { busy, run } = useBusy(), other = wallet || a?.kind === 'wallet', first = !state.accounts.some((x) => x.iban)
  const [x, set] = useState({ name: a?.name ?? '', iban: a?.iban ? formatIban(a.iban) : '', bic: a?.bic ?? '', bankName: a?.bankName ?? '', holder: a?.holder ?? '' }), [main, setMain] = useState(false), isMain = !!a && state.accounts[0]?.id === a.id && !!a.iban
  const badIban = !!x.iban && x.iban.replace(/\s/g, '').length >= 15 && !isIban(x.iban), badBic = !!x.bic && !isBic(x.bic), ready = other ? !!x.name.trim() : isIban(x.iban) && !badBic, u = (k: keyof typeof x) => (v: string) => set({ ...x, [k]: v })
  const save = () => void run(async () => { await api.accountSave({ ...x, id: a?.id, kind: other ? 'wallet' : 'bank' }, main); toast.ok(t('saved')); onClose() })
  return <Modal title={t(a ? 'ac_edit' : other ? 'ac_add_wallet' : 'ac_add_bank')} onClose={onClose} footer={<><Button onClick={onClose}>{t('cancel')}</Button><Button kind="primary" busy={busy} disabled={!ready} onClick={save}>{t('save')}</Button></>}>
    {other ? <Field label={t('name')} hint={t('ac_wallet_h')}>{(id) => <Text id={id} autoFocus value={x.name} onChange={u('name')} placeholder="PayPal" />}</Field> : <>
      <Field label={t('c_iban')} error={badIban ? t('i_iban_invalid') : undefined} hint={isIban(x.iban) ? bankOf(x.iban) || undefined : undefined}>{(id) => <Text id={id} autoFocus={!a} value={x.iban} onChange={(v) => set(withBankName(x, v))} placeholder="DE00 0000 0000 0000 0000 00" />}</Field>
      <Field label={t('ac_name')} optional hint={t('ac_name_h')}>{(id) => <Text id={id} value={x.name} onChange={u('name')} placeholder={accountTitle({ bankName: x.bankName, iban: x.iban }, t('ac_name_ph'))} />}</Field>
      <details className="more" open={!!(x.bic || x.bankName || x.holder)}><summary>{t('ac_print')}</summary><div className="grid g2">
        <Field label={t('co_bank')} optional>{(id) => <Text id={id} value={x.bankName} onChange={u('bankName')} />}</Field>
        <Field label={t('c_bic')} optional error={badBic ? t('i_bic_invalid') : undefined}>{(id) => <Text id={id} value={x.bic} onChange={u('bic')} />}</Field>
        <Field label={t('co_holder')} optional className="span2" hint={t('ac_holder_h')}>{(id) => <Text id={id} value={x.holder} onChange={u('holder')} />}</Field>
      </div></details>
      {!isMain && !first && <Switch checked={main} onChange={setMain} label={t('ac_main')} hint={t('ac_main_h')} />}</>}
  </Modal>
}
/** Liste der eigenen Konten in den Einstellungen */
export function AccountList({ state }: { state: AppState }) {
  const { t } = useT(), toast = useToast(), { run } = useBusy(), [edit, setEdit] = useState<Account | null>(null), [add, setAdd] = useState<'bank' | 'wallet' | null>(null), mainId = state.accounts[0]?.iban ? state.accounts[0].id : ''
  return <>
    {!!state.accounts.length && <div className="rows accounts">{state.accounts.map((a) => <div key={a.id} className={a.off ? 'void' : ''}>
      {a.iban ? <Landmark size={18} aria-hidden /> : <CreditCard size={18} aria-hidden />}<span><b>{accountTitle(a, t('bk_account'))}</b>{a.id === mainId && <span className="badge good">{t('ac_default')}</span>}{a.off && <span className="badge">{t('ac_off')}</span>}<small className="muted">{a.iban ? formatIban(a.iban) : t('ac_wallet')}</small></span>
      <span className="row-actions">{a.off ? <Button small icon={Undo2} onClick={() => void run(() => api.accountBack(a.id))}>{t('ac_back')}</Button> : <>{a.iban && a.id !== mainId && <Button small icon={Star} onClick={() => void run(async () => { await api.accountMain(a.id); toast.ok(t('ac_main_done', { n: accountTitle(a, t('bk_account')) })) })}>{t('ac_make_main')}</Button>}<IconButton icon={Pencil} label={t('ac_edit')} onClick={() => setEdit(a)} />{a.id !== mainId && <IconButton icon={Trash2} label={t('remove')} onClick={() => void run(async () => { if ((await api.accountDrop(a.id)) === 'off') toast.ok(t('ac_kept')) })} />}</>}</span></div>)}</div>}
    <div className="actions"><Button icon={Plus} onClick={() => setAdd('bank')}>{t('ac_add_bank')}</Button><Button kind="ghost" icon={Plus} onClick={() => setAdd('wallet')}>{t('ac_add_wallet')}</Button></div>
    {edit && <AccountDialog account={edit} state={state} onClose={() => setEdit(null)} />}{add && <AccountDialog wallet={add === 'wallet'} state={state} onClose={() => setAdd(null)} />}
  </>
}
