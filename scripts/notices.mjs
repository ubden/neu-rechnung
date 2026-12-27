/** Sammelt die Lizenztexte aller ausgelieferten Pakete: `npm run notices` schreibt THIRD_PARTY_NOTICES.md. Die Demo nennt ein anderes Ziel und ihre zusätzlichen Pakete. */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

const [to = 'THIRD_PARTY_NOTICES.md', ...more] = process.argv.slice(2), root = process.cwd(), pkg = JSON.parse(readFileSync('package.json', 'utf8')), seen = new Map()
const visit = (name, from) => {
  for (let d = from; ; d = dirname(d)) {
    const dir = join(d, 'node_modules', name)
    if (existsSync(join(dir, 'package.json'))) {
      const j = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')), key = `${j.name} ${j.version}`
      if (seen.has(key)) return
      const files = readdirSync(dir).filter((f) => /^(licen[cs]e|copying|notice)/i.test(f) && !/\.(js|ts)$/i.test(f)).sort()
      seen.set(key, { license: typeof j.license === 'string' ? j.license : j.license?.type ?? (j.licenses ?? []).map((x) => x.type).join(' OR '), author: typeof j.author === 'string' ? j.author : j.author?.name, text: files.map((f) => readFileSync(join(dir, f), 'utf8').replace(/\r\n/g, '\n').trim()).join('\n\n') })
      for (const n of Object.keys(j.dependencies ?? {})) visit(n, dir)
      return
    }
    if (dirname(d) === d) return
  }
}
for (const n of [...Object.keys(pkg.dependencies), 'react', 'react-dom', 'lucide-react', 'pdfjs-dist', ...more]) visit(n, root)
const out = [readFileSync('packaging/notices-head.md', 'utf8').trim(), '', '## npm-Pakete', '']
for (const [k, v] of [...seen].sort(([a], [b]) => a.localeCompare(b))) {
  if (!v.license && !v.text) throw new Error(`Keine Lizenz gefunden: ${k}`)
  out.push(`### ${k}`, '', `Lizenz: ${v.license?.startsWith('SEE') ? 'siehe Text' : v.license}${v.author ? `, Urheber: ${v.author.replace(/\s*<[^>]*>/, '')}` : ''}`, '', ...(v.text ? ['```text', v.text, '```', ''] : []))
}
writeFileSync(to, out.join('\n'))
console.log(`${seen.size} Pakete`)
