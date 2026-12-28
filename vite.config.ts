import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

// Im Netz öffnen auch Firefox, Safari und ältere Telefone die Seite, nicht nur das mitgelieferte Chromium.
export default defineConfig(({ mode }) => ({
  root: fileURLToPath(new URL('./src/ui', import.meta.url)),
  base: './',
  plugins: [react(), {
    // Vite lädt im Entwicklungsmodus Inline-Skripte. Die Inhaltsrichtlinie gilt deshalb nur für das fertige Paket.
    name: 'dev-without-csp', apply: 'serve', transformIndexHtml: (html) => html.replace(/\s*<meta http-equiv="Content-Security-Policy"[^>]*>/, ''),
  }],
  build: { outDir: fileURLToPath(new URL(mode === 'server' ? './dist-server/ui' : './dist/ui', import.meta.url)), emptyOutDir: true, target: mode === 'server' ? ['chrome120', 'edge120', 'firefox121', 'safari17.2'] : 'chrome140', chunkSizeWarningLimit: 1500 },
}))
