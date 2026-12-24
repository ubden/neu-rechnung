import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

export default defineConfig({
  root: fileURLToPath(new URL('./src/ui', import.meta.url)),
  base: './',
  plugins: [react(), {
    // Vite lädt im Entwicklungsmodus Inline-Skripte. Die Inhaltsrichtlinie gilt deshalb nur für das fertige Paket.
    name: 'dev-without-csp', apply: 'serve', transformIndexHtml: (html) => html.replace(/\s*<meta http-equiv="Content-Security-Policy"[^>]*>/, ''),
  }],
  build: { outDir: fileURLToPath(new URL('./dist/ui', import.meta.url)), emptyOutDir: true, target: 'chrome140', chunkSizeWarningLimit: 1500 },
})
