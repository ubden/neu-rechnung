/** Die Schaltfläche „Als App installieren“. Nur Browser, die das selbst anbieten, melden sich hier. Safari kennt nur den Weg über sein Menü. */
import { useSyncExternalStore } from 'react'
import { ONLINE } from './net.ts'

interface Offer extends Event { prompt(): Promise<unknown> }
let offer: Offer | null = null
const ears = new Set<() => void>(), set = (o: Offer | null) => { offer = o; for (const f of ears) f() }
if (ONLINE) {
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); set(e as Offer) }); window.addEventListener('appinstalled', () => { set(null) })
  // Ohne HTTPS gibt es keinen Hintergrunddienst. Alles andere geht auch ohne ihn.
  if (window.isSecureContext && 'serviceWorker' in navigator) window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => undefined) })
}
export function useInstall(): (() => void) | null {
  const o = useSyncExternalStore((f) => { ears.add(f); return () => { ears.delete(f) } }, () => offer)
  return o && (() => { set(null); void o.prompt() })
}
