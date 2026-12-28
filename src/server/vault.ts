/** Verschlüsselt gespeicherte Passwörter mit einem Schlüssel, der nur in einer eigenen Datei liegt und in keiner Sicherung steht. */
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import type { Secrets } from '../service/app.ts'

/** Liest den Schlüssel oder legt ihn beim ersten Start an. */
export function keyFile(path: string): Buffer {
  if (!existsSync(path)) writeFileSync(path, `${randomBytes(32).toString('base64')}\n`, { flag: 'wx', mode: 0o600 })
  const key = Buffer.from(readFileSync(path, 'utf8').trim(), 'base64')
  if (key.length !== 32) throw new Error(`Die Schlüsseldatei ${path} ist beschädigt.`)
  return key
}
export function vault(key: Buffer): Secrets {
  return {
    encrypt: async (s) => {
      const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', key, iv), out = Buffer.concat([c.update(s, 'utf8'), c.final()])
      return `srv1:${Buffer.concat([iv, c.getAuthTag(), out]).toString('base64')}`
    },
    decrypt: async (s) => {
      // Nach einem Umzug vom Rechner sind dessen Passwörter mit dem Schlüssel des Betriebssystems verschlossen.
      if (!s.startsWith('srv1:')) throw new Error('foreign secret')
      const b = Buffer.from(s.slice(5), 'base64'), d = createDecipheriv('aes-256-gcm', key, b.subarray(0, 12))
      d.setAuthTag(b.subarray(12, 28))
      return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8')
    },
  }
}
