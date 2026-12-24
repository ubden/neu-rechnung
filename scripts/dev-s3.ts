/** Kleiner S3-Speicher zum Ausprobieren der Cloud-Sicherung, nur auf diesem Rechner. Schreibt zufällige Schlüssel in eine Datei. */
import { writeFileSync } from 'node:fs'
import { fakeS3 } from '../tests/fake-s3.ts'

const s = await fakeS3('eu-test-1', Number(process.env.PORT ?? 5199))
if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify({ endpoint: s.url, accessKey: s.accessKey, secret: s.secret }))
console.log(`S3-Testspeicher auf ${s.url}`)
setInterval(() => { for (const l of s.log.splice(0)) console.log(l) }, 500)
