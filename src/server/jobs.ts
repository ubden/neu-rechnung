/** Was am Rechner das offene Programm nebenbei erledigt, läuft auf dem Server auch ohne offenen Browser. */
import type { App } from '../service/app.ts'
import { cloudAuto } from '../service/cloud.ts'
import { fintsDaily, fintsReady } from '../service/fints.ts'
import { fetchMail, mailSettings } from '../service/mailer.ts'
import { moved } from '../service/move.ts'
import { runRecurring } from '../service/recurring.ts'
import { shopSync } from '../service/shops.ts'
import { checkAuto, watch } from '../service/watch.ts'
import type { Files } from './files.ts'
import type { Firms } from './firms.ts'

const MIN = 60_000
export interface JobOptions { firms: Firms; files: Files; changed(firm: string): void; log(text: string, e?: unknown): void; now?: () => number }
export class Jobs {
  private o: JobOptions; private now: () => number; private last = new Map<string, number>(); private timer?: NodeJS.Timeout; private busy: Promise<void> | null = null; private stopped = false
  constructor(o: JobOptions) { this.o = o; this.now = o.now ?? Date.now }
  start(): void { this.timer = setInterval(() => { void this.tick() }, MIN); this.timer.unref(); void this.tick() }
  /** Wartet auf die laufende Runde, aber nicht ewig: Ein stiller Mailserver soll das Beenden nicht aufhalten. */
  async stop(ms = 8000): Promise<void> { this.stopped = true; clearInterval(this.timer); if (this.busy) await Promise.race([this.busy, new Promise((ok) => { setTimeout(ok, ms).unref() })]) }

  /** Ist diese Arbeit für diese Firma wieder an der Reihe? */
  private due(key: string, minutes: number): boolean { const t = this.now(), l = this.last.get(key); if (l !== undefined && t - l < minutes * MIN) return false; this.last.set(key, t); return true }
  tick(): Promise<void> { return (this.busy ??= this.round().catch((e: unknown) => { this.o.log('Hintergrundarbeit', e) }).finally(() => { this.busy = null })) }
  private async round(): Promise<void> {
    this.o.files.sweep()
    // Eine Firma nach der anderen, damit nie alles zugleich läuft. Ein Fehler hält die übrigen nicht auf.
    for (const { id, app } of this.o.firms.all()) for (const [name, minutes, run] of this.list(app)) {
      if (this.stopped) return
      if (!app.setting('company') || moved(app) || !this.due(`${id}:${name}`, minutes)) continue
      try { if (await run()) this.o.changed(id) } catch (e) { this.o.log(`${name} (${id})`, e) }
    }
  }
  /** Name, Abstand in Minuten und Arbeit. Gibt sie `true` zurück, laden offene Seiten neu. */
  private list(app: App): [string, number, () => boolean | Promise<boolean>][] {
    const mail = mailSettings(app)
    return [
      ['Prüfung des Stands', 180, () => { watch(app); return false }],
      ['Sicherung', 60, async () => { await app.autoBackupSoon(); return false }],
      ['Wiederkehrende Belege', 60, () => runRecurring(app).length > 0],
      ...(mail.imap.enabled ? [['Postfach', Math.max(5, mail.imap.intervalMinutes), async () => (await fetchMail(app)).imported > 0] as [string, number, () => Promise<boolean>]] : []),
      ...(app.prefs().modules.includes('shops') ? [['Onlineshops', 15, async () => { const r = await shopSync(app); return r.added + r.billed > 0 }] as [string, number, () => Promise<boolean>]] : []),
      ...(fintsReady(app) ? [['Kontoabruf', 30, async () => await fintsDaily(app) !== null] as [string, number, () => Promise<boolean>]] : []),
      ['Cloud-Sicherung', 180, async () => { await cloudAuto(app); return false }],
      ['Wöchentliche Prüfung', 180, () => checkAuto(app)],
    ]
  }
}
