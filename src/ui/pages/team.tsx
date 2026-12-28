/** Wer in dieser Firma was darf. Nur auf dem Server. */
import { useState } from 'react'
import { Link2, Lock, LockOpen, Pencil, Plus, Trash2, UserPlus } from 'lucide-react'
import type { MemberInput, TeamRow } from '../../server/admin.ts'
import type { OwnRole } from '../../server/staff.ts'
import { complete, IMPLIES, isRole, RIGHTS, ROLES, type Right } from '../../service/rights.ts'
import { addDays, localToday } from '../../core/calc.ts'
import { auth } from '../net.ts'
import { Button, cx, DateInput, Field, fmtDate, IconButton, Menu, Modal, Switch, Text, useBusy, useLoad, useToast } from '../ui.tsx'
import { useT } from '../i18n/index.ts'
import { LinkBox, useWhen } from './account.tsx'
import { loginFrom } from './login.tsx'

const roleIds = Object.keys(ROLES) as (keyof typeof ROLES)[]
const useRole = (roles: OwnRole[]) => { const { t } = useT(); return (r: string) => (isRole(r) ? t(`ro_${r}`) : roles.find((x) => x.id === r)?.name ?? r) }

export function TeamTab() {
  const { t } = useT(), when = useWhen(), { data: d, reload } = useLoad(() => auth.team()), [edit, setEdit] = useState<TeamRow | 'new' | null>(null), [role, setRole] = useState<Partial<OwnRole> | null>(null), [link, setLink] = useState<{ name: string; url: string; fresh: boolean } | null>(null), nameOf = useRole(d?.roles ?? [])
  if (!d) return null
  const close = () => { setEdit(null); reload() }
  return <>
    <section className="set"><header><h2>{t('bn_t')}</h2><p>{t('bn_h')}</p></header><div>
      <div className="table-wrap"><table className="table"><tbody>{d.rows.map((r) => <tr key={r.user.id} className={cx('go', r.user.off && 'void')} tabIndex={0} onClick={() => setEdit(r)} onKeyDown={(e) => { if (e.key === 'Enter') setEdit(r) }}>
        <td><b>{r.user.name}</b><small>{r.user.login}{r.user.id === d.self && `, ${t('bn_you')}`}</small></td><td>{nameOf(r.role)}{(r.years || r.until) && <small>{[r.years?.join(', '), r.until && t('bn_until', { d: fmtDate(r.until) })].filter(Boolean).join(', ')}</small>}</td>
        <td className="tight">{r.user.off ? <span className="badge bad">{t('bn_off')}</span> : !r.user.active ? <span className="badge info">{t('bn_invited')}</span> : r.user.lastAt && <span className="muted">{when(r.user.lastAt)}</span>}</td></tr>)}</tbody></table></div>
      <div><Button kind="primary" icon={UserPlus} onClick={() => setEdit('new')}>{t('bn_add')}</Button></div></div></section>
    <section className="set"><header><h2>{t('bn_roles')}</h2><p>{t('bn_roles_h')}</p></header><div>
      {!!d.roles.length && <div className="rows">{d.roles.map((r) => <div key={r.id}><span><b>{r.name}</b><small className="muted block">{r.rights.map((x) => t(`rt_${x}`)).join(', ')}</small></span>{d.admin && <IconButton icon={Pencil} label={t('edit')} onClick={() => setRole(r)} />}</div>)}</div>}
      {d.admin ? <div><Button icon={Plus} onClick={() => setRole({ name: '', rights: [] })}>{t('bn_role_new')}</Button></div> : !d.roles.length && <p className="muted">{t('bn_roles_none')}</p>}</div></section>
    {edit && <MemberDialog row={edit === 'new' ? undefined : edit} roles={d.roles} self={d.self} admin={d.admin} onClose={() => setEdit(null)} onDone={close} onLink={(l) => { close(); setLink(l) }} />}
    {role && <RoleDialog role={role} onClose={() => setRole(null)} onDone={() => { setRole(null); reload() }} />}
    {link && <Modal title={t(link.fresh ? 'bn_link_t' : 'bn_reset_t', { n: link.name })} onClose={() => setLink(null)} footer={<Button kind="primary" onClick={() => setLink(null)}>{t('bn_link_ok')}</Button>}><p>{t('bn_link_b')}</p><LinkBox link={link.url} mail={{ subject: 'Neu-Rechnung', body: t('bn_mail_b', { n: link.name, l: link.url }) }} /></Modal>}
  </>
}

const year = Number(localToday().slice(0, 4))
function MemberDialog({ row: r, roles, self, admin, onClose, onDone, onLink }: { row?: TeamRow; roles: OwnRole[]; self: string; admin: boolean; onClose: () => void; onDone: () => void; onLink: (l: { name: string; url: string; fresh: boolean }) => void }) {
  const { t } = useT(), toast = useToast(), { busy, run } = useBusy(), [name, setName] = useState(''), [login, setLogin] = useState<string>(), [role, setRole] = useState(r?.role ?? 'office'), [years, setYears] = useState(r?.years ?? [year - 1, year - 2, year - 3]), [until, setUntil] = useState(r?.until ?? ''), [ask, setAsk] = useState<'drop' | 'phone' | null>(null)
  const audit = role === 'auditor', shut = audit && !until ? addDays(localToday(), 90) : until, me = r?.user.id === self, x: MemberInput = { role, years: audit ? years : null, until: shut || null }
  const save = () => run(async () => {
    if (r) { await auth.memberSet(r.user.id, x); onDone(); return }
    const a = await auth.memberAdd({ ...x, name, login: login ?? loginFrom(name) }); if (a.link) onLink({ name, url: a.link, fresh: true }); else { toast.ok(t('bn_known', { n: name })); onDone() }
  })
  const link = (phone: boolean) => run(async () => { onLink({ name: r!.user.name, url: await auth.memberLink(r!.user.id, phone), fresh: !r!.user.active }) })
  if (ask && r) return <Modal title={t(ask === 'drop' ? 'bn_drop' : 'bn_phone')} onClose={() => setAsk(null)} footer={<><Button onClick={() => setAsk(null)}>{t('cancel')}</Button><Button kind="danger" busy={busy} onClick={() => void (ask === 'phone' ? link(true) : run(async () => { await auth.memberDrop(r.user.id); onDone() }))}>{t(ask === 'drop' ? 'bn_drop' : 'bn_phone')}</Button></>}><p>{t(ask === 'drop' ? 'bn_drop_b' : 'bn_phone_b', { n: r.user.name })}</p></Modal>
  return <Modal wide title={r ? r.user.name : t('bn_add')} onClose={onClose} footer={<>
    {r && !me && <span className="left"><Menu kind="ghost" label={t('more')} items={[
      ...(r.mine && !r.user.off ? [{ label: t(r.user.active ? 'bn_reset' : 'bn_link_new'), icon: Link2, onClick: () => void link(false) }] : []), ...(r.mine && !r.user.off && r.user.totp ? [{ label: t('bn_phone'), icon: LockOpen, onClick: () => setAsk('phone') }] : []),
      ...(r.mine ? [{ label: t(r.user.off ? 'bn_unlock' : 'bn_lock'), icon: r.user.off ? LockOpen : Lock, onClick: () => void run(async () => { await auth.memberOff(r.user.id, !r.user.off); onDone() }) }] : []),
      { label: t('bn_drop'), icon: Trash2, danger: true, onClick: () => setAsk('drop') }]} /></span>}
    <Button onClick={onClose}>{t('cancel')}</Button><Button kind="primary" busy={busy} disabled={(!r && !name.trim()) || (audit && !years.length)} onClick={() => void save()}>{t(r ? 'save' : 'bn_add_go')}</Button></>}>
    {!r && <div className="grid g2"><Field label={t('name')}>{(id) => <Text id={id} value={name} onChange={setName} />}</Field><Field label={t('lg_login')} hint={t('bn_login_h')}>{(id) => <Text id={id} autoCapitalize="none" value={login ?? loginFrom(name)} onChange={setLogin} />}</Field></div>}
    <div className="grid g2" role="radiogroup" aria-label={t('bn_role')}>{[...roleIds.map((id) => ({ id: id as string, name: t(`ro_${id}`), body: t(`roh_${id}`) })), ...roles.map((o) => ({ id: o.id, name: o.name, body: o.rights.map((k) => t(`rt_${k}`)).join(', ') }))].map((o) => <button key={o.id} type="button" role="radio" aria-checked={role === o.id} className={cx('choice', role === o.id && 'on')} onClick={() => setRole(o.id)}><b>{o.name}</b><small>{o.body}</small></button>)}</div>
    {audit && <Field label={t('bn_years')} hint={t('bn_years_h')}>{() => <div className="checks">{Array.from({ length: 11 }, (_, i) => year - i).map((y) => <button key={y} type="button" className={cx('chip', years.includes(y) && 'on')} aria-pressed={years.includes(y)} onClick={() => setYears(years.includes(y) ? years.filter((k) => k !== y) : [...years, y].sort((a, b) => b - a))}>{y}</button>)}</div>}</Field>}
    {(audit || role === 'advisor' || !!until) && <Field label={t('bn_ends')} optional={!audit} hint={audit ? t('bn_ends_h') : undefined}>{(id) => <DateInput id={id} min={localToday()} value={shut} onChange={setUntil} />}</Field>}
    {r && admin && !me && <Switch checked={r.user.admin} onChange={(on) => void run(async () => { await auth.memberAdmin(r.user.id, on); onDone() })} label={t('bn_admin')} hint={t('bn_admin_h')} />}
  </Modal>
}
function RoleDialog({ role, onClose, onDone }: { role: Partial<OwnRole>; onClose: () => void; onDone: () => void }) {
  const { t } = useT(), { busy, run } = useBusy(), [name, setName] = useState(role.name ?? ''), [on, set] = useState<Right[]>(role.rights ?? [])
  // Was ein anderes gewähltes Recht voraussetzt, ist immer dabei. Wer es abwählt, wählt auch das andere ab.
  const turn = (r: Right, v: boolean) => set(v ? complete([...on, r]) : on.filter((k) => k !== r && !needs(k, r)))
  return <Modal wide title={role.id ? role.name! : t('bn_role_new')} onClose={onClose} footer={<>{role.id && <Button className="left danger" kind="ghost" icon={Trash2} busy={busy} onClick={() => void run(async () => { await auth.roleDrop(role.id!); onDone() })}>{t('delete')}</Button>}<Button onClick={onClose}>{t('cancel')}</Button><Button kind="primary" busy={busy} disabled={!name.trim() || !on.length} onClick={() => void run(async () => { await auth.roleSave({ ...(role.id ? { id: role.id } : {}), name, rights: on }); onDone() })}>{t('save')}</Button></>}>
    <Field label={t('name')}>{(id) => <Text id={id} value={name} onChange={setName} />}</Field>
    <div className="grid g2">{RIGHTS.map((r) => <Switch key={r} checked={on.includes(r)} onChange={(v) => turn(r, v)} label={t(`rt_${r}`)} hint={t(`rth_${r}`)} />)}</div>
  </Modal>
}
/** Setzt `r` das Recht `on` voraus, auch über Umwege? */
const needs = (r: Right, on: Right): boolean => !!IMPLIES[r]?.some((x) => x === on || needs(x, on))
