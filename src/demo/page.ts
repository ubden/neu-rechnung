import type { FileBytes, Page, PickKind } from './wire.ts'

const ACCEPT: Record<PickKind, string> = { invoice: '.xml,.pdf', backup: '.nrbackup,.db,.zip', template: '.json', image: '.png,.jpg,.jpeg', rescue: '.txt', cert: '.pfx,.p12' }
const blobUrl = (bytes: Uint8Array, type: string) => { const u = URL.createObjectURL(new Blob([bytes.slice()], { type })); setTimeout(() => { URL.revokeObjectURL(u) }, 60_000); return u }

const save = async (name: string, bytes: Uint8Array) => {
  const a = document.createElement('a')
  a.href = blobUrl(bytes, name.endsWith('.pdf') ? 'application/pdf' : 'application/octet-stream'); a.download = name; a.click()
  return name
}

export const page: Page = {
  save,
  pick: (kind) => new Promise<FileBytes[]>((ok) => {
    const i = document.createElement('input')
    i.type = 'file'; i.accept = ACCEPT[kind]; i.multiple = kind === 'invoice'
    i.onchange = async () => { ok(await Promise.all([...(i.files ?? [])].map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })))) }
    i.oncancel = () => { ok([]) }
    i.click()
  }),
  open: async (url) => { if (url.startsWith('mailto:')) location.href = url; else window.open(url, '_blank', 'noopener') },
  // Der Browser druckt aus seiner eigenen PDF-Ansicht. Hält er das neue Fenster zurück, kommt das PDF als Datei.
  print: async (bytes) => { if (!window.open(blobUrl(bytes, 'application/pdf'), '_blank')) await save('Neu-Rechnung.pdf', bytes); return true },
}
