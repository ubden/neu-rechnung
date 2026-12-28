import { readdirSync, readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { BRAND, COPYRIGHT, SUPPORT, SUPPORT_MAIL, supportMail, WEBSITE } from '../src/core/about.ts'
import { linkOk } from '../src/core/links.ts'
import { VERSION } from '../src/service/app.ts'
import { createApi, type Host } from '../src/service/api.ts'
import { newApp } from './service-helpers.ts'

const opened: string[] = [], app = newApp(), api = createApi(app, { openExternal: async (u: string) => { opened.push(u) } } as unknown as Host)
test('Die angezeigte Version ist die des Pakets', () => { expect(VERSION).toBe(JSON.parse(readFileSync('package.json', 'utf8')).version); expect(app.state().version).toBe(VERSION) })
test('Lizenztexte sind im Programm lesbar', () => {
  expect(api.legal('licence')).toContain('Apache License'); expect(api.legal('parts')).toContain('@tradik/xslt3')
  for (const x of ['../package.json', 'constructor', '']) expect(() => api.legal(x as 'parts')).toThrow('not_found')
})
test('Webseite und E-Mail an den Support, sonst keine Adresse', async () => {
  const mail = supportMail('Neu-Rechnung 0.1.0', "Windows 11 Pro (x64)\r\nXRechnung 3.0.2 & 'mehr' ü?"); await api.openExternal(WEBSITE); await api.openExternal(mail); expect(opened).toEqual([WEBSITE, mail])
  expect(mail).toMatch(SUPPORT_MAIL); expect(new URL(mail).pathname).toBe(SUPPORT); expect(new URL(mail).searchParams.get('subject')).toBe('Neu-Rechnung 0.1.0')
  for (const x of ['mailto:wer@anders.example?subject=a&body=b', `${mail}&attach=C:/x`, `${mail}&cc=wer@anders.example`, 'https://www.ubden.com.anders.example/', 'http://www.ubden.com/', 'file:///C:/x']) await expect(api.openExternal(x)).rejects.toThrow('link_blocked')
  expect(opened).toHaveLength(2)
})
test('Jede feste Adresse der Oberfläche ist erlaubt, nachgemachte sind es nicht', () => {
  const pages = readdirSync('src/ui', { recursive: true, encoding: 'utf8' }).filter((x) => /\.tsx?$/.test(x) && !/i18n/.test(x)).map((x) => readFileSync(`src/ui/${x}`, 'utf8')).join('\n')
  const found = [...new Set([...pages.matchAll(/(?:openExternal\(|= |: )'(https:\/\/[^' ]+\/[^' ]*)'/g)].map((m) => m[1]))].filter((x) => !/example|w3\.org/.test(x))
  expect(found.length).toBeGreaterThan(5); expect(found).toContain('https://www.fints.org/de/hersteller/produktregistrierung'); expect(found.filter((x) => !linkOk(x))).toEqual([])
  const mail = 'mailto:registrierung@hbci-zka.de?subject=a&body=b'; expect(linkOk(mail)).toBe(true)
  for (const x of [`${mail}&bcc=wer@anders.example`, mail.replace('.de', '.de.anders.example'), 'https://www.fints.org.anders.example/', 'http://www.fints.org/', 'javascript:alert(1)']) expect(linkOk(x)).toBe(false)
})
test('NOTICE und Paket nennen Urheber, Herkunft und Lizenz', () => {
  expect(JSON.parse(readFileSync('package.json', 'utf8')).author).toEqual({ name: BRAND, email: SUPPORT, url: WEBSITE }); expect(readFileSync('electron-builder.yml', 'utf8')).toContain(`copyright: ${COPYRIGHT}\n`)
  const s = readFileSync('NOTICE', 'utf8'); for (const x of [COPYRIGHT, `Powered by ${BRAND}`, WEBSITE, 'Apache License, Version 2.0']) expect(s).toContain(x)
})
