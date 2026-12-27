import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { defineConfig, type Plugin } from 'vite'

const at = (p: string) => fileURLToPath(new URL(p, import.meta.url)).replace(/\\/g, '/'), shim = (f: string) => at(`./src/demo/shim/${f}.ts`)
const NONE = ['node:net', 'node:os', 'node:stream', 'node:stream/promises', 'node:child_process', 'koffi', 'nodemailer', 'imapflow', 'mailparser']
const NODE: Record<string, string> = { 'node:fs': 'fs', 'node:path': 'path', 'node:crypto': 'crypto', 'node:zlib': 'zlib', 'node:sqlite': 'sqlite', 'node:module': 'module', 'node:timers/promises': 'timers', ...Object.fromEntries(NONE.map((n) => [n, 'none'])) }

/** Ersetzt, was es im Browser nicht gibt. Der Dienst selbst bleibt Zeile für Zeile derselbe wie im Programm. */
const browser = (): Plugin => ({
  name: 'demo', enforce: 'pre',
  async resolveId(id, from) {
    if (NODE[id]) return shim(NODE[id])
    if (!from || from.replace(/\\/g, '/').includes('/src/demo/')) return null
    if (id === 'pdfkit') return shim('pdfkit')
    if (/\/einvoice\/model\.ts$|^\.\/model\.ts$/.test(id) && (await this.resolve(id, from, { skipSelf: true }))?.id.replace(/\\/g, '/').endsWith('/src/einvoice/model.ts')) return shim('model')
    return null
  },
})

export default defineConfig({
  root: at('./src/demo'), base: './', publicDir: at('./build/demo'),
  plugins: [browser(), react()],
  worker: { format: 'es', plugins: () => [browser()] },
  build: { outDir: at('./dist-demo'), emptyOutDir: true, target: ['chrome120', 'firefox121', 'safari17'], chunkSizeWarningLimit: 2000 },
})
