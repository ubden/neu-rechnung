/** Baut Hauptprozess, Vorschaltskript und Prüf-Thread nach dist/main. Die Oberfläche baut Vite nach dist/ui. */
import { rmSync } from 'node:fs'
import { build } from 'esbuild'
import { build as vite } from 'vite'

const node = { bundle: true, platform: 'node', target: 'node24', packages: 'external', external: ['electron'], legalComments: 'none', logLevel: 'warning', sourcemap: false }
rmSync('dist/main', { recursive: true, force: true })
await Promise.all([
  build({ ...node, format: 'esm', entryPoints: { main: 'src/main/main.ts', validator: 'src/validation/worker.ts', eric: 'src/elster/worker.ts' }, outdir: 'dist/main', outExtension: { '.js': '.mjs' } }),
  build({ ...node, format: 'cjs', entryPoints: { preload: 'src/preload/preload.ts' }, outdir: 'dist/main', outExtension: { '.js': '.cjs' } }),
  vite({ configFile: 'vite.config.ts', logLevel: 'warn' }),
])
