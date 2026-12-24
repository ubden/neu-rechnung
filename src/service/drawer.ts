/** Kassenlade am Bondrucker. Sie springt auf, wenn Bargeld die Hand wechselt. Klemmt sie, hält das keinen Verkauf auf. */
import { AppError } from '../core/errors.ts'
import { drawerPulse } from '../devices/raw.ts'
import type { Host } from './api.ts'
import type { App } from './app.ts'

/** Drucker, an dem die Lade hängt: der eigens gewählte, sonst der Bondrucker */
const printerOf = (app: App): string | undefined => { const { drawer, printers } = app.prefs(); return drawer.printer || printers.receipts }
async function pulse(app: App, host: Host): Promise<void> {
  const name = printerOf(app)
  if (!name) throw new AppError('drawer_printer')
  await host.raw(name, drawerPulse(name))
}
/** Nach einem Vorgang mit Bargeld. `false`: Die Lade ließ sich nicht öffnen. */
export async function drawerAfter(app: App, host: Host, at: { doc?: number; nr?: number }): Promise<boolean | undefined> {
  if (!app.prefs().drawer.on || !app.prefs().modules.includes('till')) return undefined
  const r = app.db.get<{ cash: string }>(`SELECT cash FROM till_receipts WHERE ${at.nr === undefined ? 'doc_id' : 'id'} = ? ORDER BY id DESC LIMIT 1`, at.nr ?? at.doc)
  if (!r || Number(r.cash) === 0) return undefined
  // Ein ausgeschalteter Netzwerkdrucker kann lange brauchen, bis er sich nicht meldet.
  return Promise.race([pulse(app, host).then(() => true, () => false), new Promise<undefined>((ok) => { setTimeout(ok, 2500, undefined).unref() })])
}
/** Öffnet die Lade ohne Verkauf, etwa zum Wechseln. Das steht danach im Änderungsprotokoll. */
export async function drawerOpen(app: App, host: Host): Promise<void> { await pulse(app, host); app.db.tx(() => app.db.audit('drawer_open', 'till', null, { printer: printerOf(app) })) }
