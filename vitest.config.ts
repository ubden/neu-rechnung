import { defineConfig } from 'vitest/config'
// Der Schalter umgeht einen Absturz von Node 24 beim Aufräumen von WebAssembly in mehreren Fäden, siehe nodejs/node#66366 und src/server/main.ts.
export default defineConfig({ test: { execArgv: ['--no-wasm-code-gc'], include: ['tests/**/*.test.ts'], testTimeout: 60_000, hookTimeout: 60_000, pool: 'forks', maxWorkers: 4 } })
