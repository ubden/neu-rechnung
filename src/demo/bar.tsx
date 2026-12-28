import { useEffect, useState } from 'react'
import { Download } from 'lucide-react'
import { RELEASES } from '../core/about.ts'
import { api } from '../ui/api.ts'
import { LangCtx, LANGS, type Lang } from '../ui/i18n/index.ts'
import { Button, cx, Modal } from '../ui/ui.tsx'
import { LEGAL, say, topic, type DemoText } from './texts.ts'

const LATEST = `${RELEASES}/latest`, download = () => { window.open(LATEST, '_blank', 'noopener') }
/** Seiten, auf denen man sonst Zugangsdaten einträgt */
const CAREFUL = /^#\/(shops|settings\/(mail|shops|devices|backup)|till)/
/** Seiten mit einem Feld für Dateien und das Beispiel dafür */
const SAMPLES: [RegExp, string, DemoText][] = [[/^#\/bank(\/bank)?$/, 'Kontoauszug.xml', 'sample_bank'], [/^#\/(inbox|check)$/, 'E-Rechnung.xml', 'sample_invoice']]

/** Legt eine Beispieldatei in das Dateifeld der Seite, als hätte man sie ausgewählt. */
async function drop(name: string): Promise<void> {
  const input = document.querySelector<HTMLInputElement>('main .drop input[type=file]'), box = new DataTransfer()
  if (!input) return
  box.items.add(new File([await (await fetch(`./samples/${name}`)).blob()], name)); input.files = box.files; input.dispatchEvent(new Event('change', { bubbles: true }))
}

/** Leiste über dem Programm: Was die Demo ist, Sprache, Herunterladen. Dazu die Hinweise, die nur hier vorkommen. */
export function Bar({ start, ready }: { start: Lang; ready: Promise<void> }) {
  const [lang, setLang] = useState(start), [on, setOn] = useState(false), [at, setAt] = useState(location.hash), [only, setOnly] = useState<string>(), [broken, setBroken] = useState(false)
  const s = (k: DemoText, x?: string) => say(lang, k, x), hint = SAMPLES.find(([r]) => r.test(at))
  useEffect(() => {
    const l: [string, (e: Event) => void][] = [['hashchange', () => { setAt(location.hash) }], ['demo-only', (e) => { setOnly((e as CustomEvent<string>).detail) }], ['demo-failed', () => { setBroken(true) }], ['demo-lang', (e) => { setLang((e as CustomEvent<Lang>).detail) }]]
    for (const [n, f] of l) addEventListener(n, f)
    void ready.then(() => { setOn(true) })
    return () => { for (const [n, f] of l) removeEventListener(n, f) }
  }, [])
  useEffect(() => { document.documentElement.lang = lang }, [lang])
  // Der Hinweis hat schon alles gesagt, die Fehlermeldung am Rand verschwindet mit ihm.
  const close = () => { setOnly(undefined); document.querySelector<HTMLElement>('.toast.bad .icon-btn')?.click() }
  return <LangCtx.Provider value={lang}>
    <div className={cx('demo-bar', broken && 'bad')}>
      <b>{s('mode')}</b>
      <p>{s(broken ? 'broken' : CAREFUL.test(at) ? 'careful' : 'about')}{!broken && <> <strong>{s('full')}</strong></>}{hint && on && !broken && <> <button type="button" className="link" onClick={() => void drop(hint[1])}>{s(hint[2])}</button></>}</p>
      <div className="demo-lang" role="radiogroup" aria-label="Sprache, Language, Dil">{LANGS.map((l) => <button key={l.value} type="button" role="radio" aria-checked={l.value === lang} aria-label={l.label} title={l.label} disabled={!on} onClick={() => void api.prefsSave({ uiLanguage: l.value })}>{l.value.toUpperCase()}</button>)}</div>
      <nav>{(['imprint', 'privacy'] as const).map((k) => LEGAL[k] && <a key={k} href={LEGAL[k]} target="_blank" rel="noopener">{s(k)}</a>)}</nav>
      <Button kind="primary" small icon={Download} onClick={download} title={s('get')}>{s('get_bar')}</Button>
    </div>
    {only && <Modal title={s('only_t')} onClose={close} footer={<><Button onClick={close}>{s('later')}</Button><Button kind="primary" icon={Download} onClick={() => { download(); close() }}>{s('get')}</Button></>}><p>{s('only_b', s(topic(only)))}</p></Modal>}
  </LangCtx.Provider>
}
