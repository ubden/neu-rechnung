/** Was Node von Haus aus mitbringt und der Dienst erwartet. Muss vor allem anderen laden. */
import { Buffer } from 'buffer'

const g = globalThis as unknown as Record<string, unknown>
g.Buffer = Buffer
g.global = globalThis
g.process = { env: {}, platform: 'browser', versions: {}, argv: [], cwd: () => '/', nextTick: (f: (...a: unknown[]) => void, ...a: unknown[]) => { queueMicrotask(() => f(...a)) } }
