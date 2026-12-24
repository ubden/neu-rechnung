/** Nachgebaute Cloud-TSE zum Ausprobieren der Kasse, nur auf diesem Rechner. Schreibt zufällige Zugangsdaten in eine Datei. */
import { writeFileSync } from 'node:fs'
import { fakeFiskaly } from '../tests/fake-fiskaly.ts'

const s = await fakeFiskaly(Number(process.env.PORT ?? 5198))
if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify({ url: s.url, key: s.key, secret: s.secret }))
console.log(`TSE-Nachbau auf ${s.url}`)
setInterval(() => { for (const l of s.calls.splice(0)) console.log(l) }, 500)
