import { afterAll, describe, expect, it } from 'vitest'
import { Bridge } from '../src/db/pg.ts'

const open: Bridge[] = [], late = () => { const b = new Bridge(undefined, { thread: new URL('./late-thread.ts', import.meta.url) }); open.push(b); return b }
const ask = (b: Bridge, sql: string, n: number) => b.call({ sql, params: [n], schema: 's' }).rows
afterAll(async () => { for (const b of open) await b.stop() })

describe('Brücke zur Datenbank', () => {
  it('ordnet jede Antwort ihrer Frage zu, auch wenn ein Weckruf zu spät kommt', () => {
    const b = late(), wrong: number[] = []
    for (let n = 1; n <= 5000; n++) if (ask(b, 'wert', n)?.[0][0] !== n) wrong.push(n)
    expect(wrong).toEqual([])
  })
  it('hält an, statt mit einer fremden oder fehlenden Antwort weiterzuarbeiten', () => {
    for (const sql of ['vertauscht', 'stumm']) {
      const b = late(); let told = 0; b.onDead = () => { told++ }; expect(ask(b, 'wert', 7)).toEqual([[7]])
      expect(() => ask(b, sql, 8), sql).toThrow(expect.objectContaining({ code: 'NR_DEAD' })); expect(() => ask(b, 'wert', 9), sql).toThrow('does not answer'); expect([b.dead, told]).toEqual([true, 1])
    }
  })
})
