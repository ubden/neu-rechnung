/** Die Demo im Browser ersetzt einige Teile von Node. Hier zeigt sich, ob der Ersatz dasselbe tut. */
import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { deflateRawSync, inflateRawSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { DESKTOP_ONLY, SILENT } from '../src/demo/desktop.ts'
import * as crypto from '../src/demo/shim/crypto.ts'
import * as fs from '../src/demo/shim/fs.ts'
import * as path from '../src/demo/shim/path.ts'
import * as sqlite from '../src/demo/shim/sqlite.ts'
import * as zlib from '../src/demo/shim/zlib.ts'
import { createApi, type Host } from '../src/service/api.ts'
import { newApp } from './service-helpers.ts'

describe('Demo im Browser', () => {
  it('rechnet Prüfsummen und packt wie Node', () => {
    const b = new TextEncoder().encode('Rechnung für Müller ✓'.repeat(500))
    expect(crypto.createHash('sha256').update(b).digest('hex')).toBe(createHash('sha256').update(b).digest('hex'))
    expect(Buffer.from(inflateRawSync(zlib.deflateRawSync(b))).equals(Buffer.from(b))).toBe(true)
    expect(Buffer.from(zlib.inflateRawSync(deflateRawSync(b))).equals(Buffer.from(b))).toBe(true)
  })
  it('kennt Ordner und Dateien im Arbeitsspeicher', () => {
    const p = path.join('/Demo', 'a', '..', 'b', 'x.txt'); expect([p, path.basename(p), path.dirname(p)]).toEqual(['/Demo/b/x.txt', 'x.txt', '/Demo/b'])
    fs.mkdirSync('/Demo/b', { recursive: true }); fs.writeFileSync(p, 'Hallo'); expect(fs.readFileSync(p, 'utf8')).toBe('Hallo'); expect(fs.readdirSync('/Demo/b')).toEqual(['x.txt'])
    fs.rmSync(p); expect(fs.existsSync(p)).toBe(false); expect(() => fs.readFileSync(p)).toThrow(/ENOENT/)
  })
  it('liest und schreibt dieselbe Datenbank wie das Programm', () => {
    const run = (D: new (p: string) => Pick<DatabaseSync, 'exec' | 'prepare' | 'close'>, at: string) => {
      const db = new D(at); db.exec('CREATE TABLE t (id INTEGER PRIMARY KEY, n INTEGER, s TEXT, b BLOB)')
      const r = db.prepare('INSERT INTO t (n, s, b) VALUES (?,?,?)').run(3, 'Ö', new Uint8Array([1, 2])); db.prepare('INSERT INTO t (n, s) VALUES (?,?)').run(null, null)
      const out = [Number(r.changes), Number(r.lastInsertRowid), db.prepare('SELECT typeof(n) t, n, s, b FROM t ORDER BY id').all().map((x) => ({ ...x })), db.prepare('SELECT 1 FROM t WHERE id = 9').get()]
      db.close(); return out
    }
    expect(run(sqlite.DatabaseSync as never, '/t.db')).toEqual(run(DatabaseSync, ':memory:'))
    const again = new sqlite.DatabaseSync('/t.db'); expect(again.prepare('SELECT count(*) n FROM t').get()).toEqual({ n: 2 })
  })
  it('sperrt nur Aufrufe, die es gibt', () => {
    const app = newApp(), api = createApi(app, {} as Host)
    for (const n of [...DESKTOP_ONLY, ...SILENT]) expect(Object.hasOwn(api, n), n).toBe(true)
  })
})
