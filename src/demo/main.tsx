import { createRoot } from 'react-dom/client'
import '../ui/styles.css'
import './demo.css'
import { EN } from '../ui/i18n/en.ts'
import type { Lang } from '../ui/i18n/index.ts'
import { M } from '../ui/i18n/messages.ts'
import { Bar } from './bar.tsx'
import { SILENT } from './desktop.ts'
import { page } from './page.ts'
import { say, TOAST } from './texts.ts'
import type { FromWorker, Reply, ToWorker } from './wire.ts'
import checkerUrl from './checker.ts?worker&url'

const base = new URL('./', location.href).href, wanted = new URLSearchParams(location.search).get('lang') ?? navigator.language.slice(0, 2)
const lang = (['de', 'tr', 'en'].includes(wanted) ? wanted : 'de') as Lang, note = document.querySelector('.demo-wait p')
if (note) note.textContent = say(lang, 'loading')
Object.assign(M, { e_demo_only: [TOAST.de, TOAST.tr] }); Object.assign(EN, { e_demo_only: TOAST.en })

const failed = (why: string) => { console.error(why); if (note) note.textContent = say(lang, 'failed'); dispatchEvent(new Event('demo-failed')) }
const calls = new Map<number, (r: Reply) => void>()
let next = 1, tell: (m: ToWorker, move?: Transferable[]) => void = () => undefined
const emit = (name: string, detail: string) => { dispatchEvent(new CustomEvent(name, { detail })) }
/** Die gewählte Sprache steht in der Adresse. So überlebt sie das Neuladen und lässt sich verschicken. */
const speak = (now: Lang) => { emit('demo-lang', now); const u = new URL(location.href); if (now !== (u.searchParams.get('lang') ?? lang)) { u.searchParams.set('lang', now); history.replaceState(null, '', u) } }
window.neu = {
  call: (name, args) => new Promise((ok) => {
    const id = next++
    calls.set(id, (r) => {
      if (!r.ok && r.error.code === 'demo_only' && !SILENT.has(name)) emit('demo-only', name)
      if (r.ok && name === 'state') speak((r.value as { prefs: { uiLanguage: Lang } }).prefs.uiLanguage)
      ok(r)
    })
    tell({ call: id, name, args })
  }),
  onFlush: () => undefined,
}

/** Startet den Dienst und die amtliche Prüfung, jeden in seinem eigenen Thread. */
function begin(): Promise<void> {
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }), checker = new Worker(`${base}checker.js`), line = new MessageChannel()
  tell = (m, move = []) => { worker.postMessage(m, move) }
  return new Promise((ok) => {
    worker.onmessage = async (e: MessageEvent<FromWorker>) => {
      const m = e.data
      if ('ready' in m) ok()
      else if ('failed' in m) failed(m.failed)
      else if ('reply' in m) { calls.get(m.reply)?.(m.result); calls.delete(m.reply) }
      else try { tell({ answer: m.ask, value: await (page[m.what] as (...a: unknown[]) => Promise<unknown>)(...m.args) }) } catch (x) { tell({ answer: m.ask, error: (x as Error).message }) }
    }
    worker.onerror = (e) => { failed(e.message) }
    tell({ start: { base, lang, checker: line.port1 } }, [line.port1])
    checker.postMessage({ base, url: new URL(checkerUrl, import.meta.url).href, port: line.port2 }, [line.port2])
  })
}
const ready = begin()
createRoot(document.getElementById('demo')!).render(<Bar start={lang} ready={ready} />)
await ready
await import('../ui/main.tsx')
