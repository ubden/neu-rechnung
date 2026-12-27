import { unzipSync } from 'fflate'
import { writeFileSync } from './shim/fs.ts'

/** Lädt ein Paket und legt seinen Inhalt in den Arbeitsspeicher. */
export async function load(url: string, into: string): Promise<void> {
  const r = await fetch(url)
  if (!r.ok) throw new Error(`${url}: ${r.status}`)
  for (const [name, data] of Object.entries(unzipSync(new Uint8Array(await r.arrayBuffer())))) if (!name.endsWith('/')) writeFileSync(`${into}/${name}`, data)
}
