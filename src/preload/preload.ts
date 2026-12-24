/** Einzige Verbindung der Oberfläche nach außen: ein Aufruf mit Namen, den der Hauptprozess prüft. */
import { contextBridge, ipcRenderer } from 'electron'

let flush: (() => Promise<void>) | undefined
ipcRenderer.on('neu-flush', () => { void Promise.resolve(flush?.()).catch(() => undefined).then(() => ipcRenderer.send('neu-flushed')) })
contextBridge.exposeInMainWorld('neu', {
  call: (name: string, args: unknown[]) => ipcRenderer.invoke('neu', name, args) as Promise<unknown>,
  onFlush: (f: () => Promise<void>) => { flush = f },
})
