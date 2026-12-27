/**
 * Nach dem Signieren: node scripts/signed.mjs <Ordner> [--trusted]
 * Eine Signatur verändert die Datei. In latest.yml müssen deshalb Prüfsumme und Größe des signierten Setups stehen, sonst lehnt das Programm das Update ab.
 * Mit --trusted muss Windows der Signatur auch vertrauen. Testsignaturen von SignPath bestehen das nicht.
 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/** Trägt Prüfsumme und Größe in die Update-Datei ein. Version, Name und Datum bleiben. */
export function refresh(yml, name, bytes) {
  const sha512 = createHash('sha512').update(bytes).digest('base64'), sums = yml.match(/^( *)sha512: .+$/gm) ?? [], sizes = yml.match(/^( *)size: \d+$/gm) ?? []
  if (sums.length !== 2 || sizes.length !== 1 || !yml.includes(`url: ${name}\n`) || !yml.includes(`path: ${name}\n`)) throw new Error(`latest.yml passt nicht zu ${name}.`)
  return yml.replace(/^( *)sha512: .+$/gm, `$1sha512: ${sha512}`).replace(/^( *)size: \d+$/gm, `$1size: ${bytes.length}`)
}
/** Liest die Signatur mit den Mitteln von Windows. */
const signature = (file) => JSON.parse(execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '$s = Get-AuthenticodeSignature -LiteralPath $env:NR_FILE; @{ status = "$($s.Status)"; signer = "$($s.SignerCertificate.Subject)"; stamp = "$($s.TimeStamperCertificate.Subject)" } | ConvertTo-Json -Compress'], { encoding: 'utf8', env: { ...process.env, NR_FILE: file } }))

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = resolve(process.argv[2] ?? 'release'), trusted = process.argv.includes('--trusted'), { version } = JSON.parse(readFileSync(join(import.meta.dirname, '../package.json'), 'utf8')), name = `Neu-Rechnung-Setup-${version}.exe`
  for (const file of [join(dir, 'win-unpacked/Neu-Rechnung.exe'), join(dir, name)]) {
    const s = signature(file)
    console.log(file, s)
    if (!s.signer) throw new Error(`${file} ist nicht signiert.`)
    if (trusted && (s.status !== 'Valid' || !s.stamp || !/SignPath Foundation/.test(s.signer))) throw new Error(`Windows vertraut der Signatur von ${file} nicht.`)
  }
  const yml = join(dir, 'latest.yml')
  writeFileSync(yml, refresh(readFileSync(yml, 'utf8'), name, readFileSync(join(dir, name))))
  console.log(readFileSync(yml, 'utf8'))
}
