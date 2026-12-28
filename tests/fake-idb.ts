/** Gerade so viel IndexedDB, wie die Warteschlange braucht. `full`: Das Gerät hat keinen Platz mehr. */
export function fakeIndexedDb(full = false) {
  const rows = new Map<string, unknown>(), later = (f: () => void) => { queueMicrotask(f) }, quota = Object.assign(new Error('voll'), { name: 'QuotaExceededError' })
  const db = {
    createObjectStore: () => undefined, close: () => undefined,
    transaction: () => {
      const t: { oncomplete?: () => void; onabort?: () => void; error: unknown; objectStore: () => object } = { error: null, objectStore: () => ({ put: (v: { id: string }) => act(() => { if (full) throw quota; rows.set(v.id, structuredClone(v)) }), delete: (k: string) => act(() => { rows.delete(k) }), getAll: () => act(() => { if (full) throw quota; return [...rows.values()].map((v) => structuredClone(v)) }) }) }
      const act = (f: () => unknown) => { const r: { result?: unknown } = {}; try { r.result = f(); later(() => { later(() => t.oncomplete?.()) }) } catch (e) { t.error = e; later(() => { later(() => t.onabort?.()) }) } return r }
      return t
    },
  }
  return { open: () => { const r: { result: typeof db; onupgradeneeded?: () => void; onsuccess?: () => void } = { result: db }; later(() => { r.onupgradeneeded?.(); r.onsuccess?.() }); return r } }
}
