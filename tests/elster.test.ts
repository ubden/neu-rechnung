import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { certUntil, elsterXml, ericVersionOf, judge, notesOf, type EricAnswer } from '../src/core/elster.ts'
import { ericHost, nodeProc } from '../src/elster/eric.ts'
import { elsterAgree, elsterCert, elsterCheck, elsterFolder, elsterMaker, elsterOn, elsterPdf, elsterSend, elsterState, elsterView } from '../src/service/elster.ts'
import { saveVatRule, unfileVat } from '../src/service/vat.ts'
import { code, fake, left, mk, PFX, Q, ready, report, send } from './elster-helpers.ts'
import { behave, fakeFolder, GOOD_PIN, NAME, seen } from './fake-eric.ts'
import { newApp, tamper, tempDir } from './service-helpers.ts'

describe('Nachricht an ELSTER', () => {
  const base = { year: 2026, taxNo: '9198081508152', maker: '12345', test: false, made: '2026-04-05', version: '0.8.0', from: { name: 'Müller & Söhne <GmbH>', street: 'Hauptstr. 1', zip: '80331', city: 'München', email: 'a@b.de' } }
  it('baut die Voranmeldung in der Reihenfolge des Schemas', () => {
    const x = elsterXml({ ...base, kind: 'return', period: '2026-Q1', corrected: true, kz: { 81: '1000', 66: '19.00' }, result: '171.00' })
    expect(x.startsWith('<?xml version="1.0" encoding="UTF-8"')).toBe(true); expect(x).not.toContain('Testmerker')
    const order = ['<Verfahren>ElsterAnmeldung</Verfahren>', '<DatenArt>UStVA</DatenArt>', '<Vorgang>send-Auth</Vorgang>', '<HerstellerID>12345</HerstellerID>', '<Zeitraum>41</Zeitraum>', '<Steuernummer>9198081508152</Steuernummer>', '<Kz09>12345</Kz09>', '<Kz10>1</Kz10>', '<Kz66>19.00</Kz66>', '<Kz81>1000</Kz81>', '<Kz83>171.00</Kz83>'].map((s) => x.indexOf(s))
    expect(order.every((n) => n > 0)).toBe(true); expect(x).toContain('Müller &amp; Söhne &lt;GmbH&gt;'); expect(x).toContain('version="2026')
  })
  it('kennzeichnet Tests und meldet Sondervorauszahlung und Antrag ohne Umsätze', () => {
    const s = elsterXml({ ...base, kind: 'special', test: true, corrected: false, special: '120' }), e = elsterXml({ ...base, kind: 'extension', corrected: false })
    expect(s).toContain('<Testmerker>700000004</Testmerker>'); expect(s).toContain('<Kz38>120</Kz38>'); expect(s).not.toContain('Kz83'); expect(e).not.toContain('Kz38'); expect(e).not.toContain('Kz10'); expect(e).toContain('Dauerfristverlaengerung')
  })
  it('liest Version, Zertifikat und Meldungen', () => {
    expect(certUntil('<GueltigBis>31.12.2028 12:00:00</GueltigBis>')).toBe('2028-12-31'); expect(certUntil('')).toBeNull(); expect(ericVersionOf('')).toBeNull()
    expect(notesOf('<a><FehlerRegelpruefung><Feldidentifikator>81</Feldidentifikator><Text>Zu &amp; viel</Text></FehlerRegelpruefung><Hinweis><Text>Nur so</Text></Hinweis></a>')).toMatchObject({ errors: [{ text: 'Zu & viel' }], hints: [{ text: 'Nur so' }] })
  })
  it('unterscheidet angekommen, abgelehnt und ungeklärt', () => {
    const a = (o: Partial<EricAnswer>): EricAnswer => ({ at: 'send', code: 0, text: '', result: '', version: '45.2.6.0', ...o }), srv = (o: object = {}) => ({ ticket: 't1', code: '0', text: '', items: '', raw: '<x/>', ...o })
    expect(judge(a({ server: srv() }))).toEqual({ is: 'ok', ticket: 't1' })
    // Das Protokoll misslang erst nach dem Senden. Angekommen ist die Meldung trotzdem.
    expect(judge(a({ code: 610501001, server: srv() })).is).toBe('ok')
    expect(judge(a({ code: 610101292, server: srv({ ticket: '', code: '371015213', text: 'Steuernummer unbekannt' }) }))).toMatchObject({ is: 'failed', reason: 'elster_rejected', detail: expect.stringContaining('Steuernummer unbekannt') })
    // Ohne Quittung gilt nichts als angekommen, auch bei Rückgabe 0.
    expect(judge(a({})).is).toBe('unknown'); expect(judge(a({ code: 610101271 })).is).toBe('unknown'); expect(judge(a({ code: 610001001 })).is).toBe('unknown')
    expect(judge(a({ at: 'cert', code: 610201106 }))).toMatchObject({ is: 'failed', reason: 'elster_pin' }); expect(judge(a({ at: 'check', code: 610001851 }))).toMatchObject({ reason: 'elster_update' })
  })
})

describe('Einrichten', () => {
  it('ist aus und zeigt nirgends etwas, bis alles hinterlegt ist', async () => {
    const app = newApp({ elster: fake() }); saveVatRule(app, { year: 2026, rule: { period: 'quarter', basis: 'soll', extended: false }, since: '2026-Q1' })
    expect(elsterState(app)).toEqual({ here: true, server: false, on: false, ready: false, maker: null, eric: null, cert: null, test: false }); expect(elsterView(app, report(app))).toBeNull()
    expect(await code(() => elsterCheck(app, Q))).toBe('elster_off')
    elsterOn(app, true); expect(elsterView(app, report(app))).toBeNull()
    expect([await code(() => elsterMaker(app, '1234')), await code(() => elsterMaker(app, 'abcde')), await code(() => elsterMaker(app, '74931'))]).toEqual(['elster_maker_no', 'elster_maker_no', 'elster_maker_test'])
    expect(elsterMaker(app, ' 123 45 ').maker).toBe('…45')
    expect(await code(() => elsterCert(app, 'x.pfx', new Uint8Array(900)))).toBe('elster_certfile'); expect((await elsterCert(app, '/a/b/firma.pfx', PFX)).cert).toEqual({ name: 'firma.pfx', until: null })
    const s = await elsterFolder(app, fakeFolder(tempDir())); expect(s).toMatchObject({ ready: true, eric: { version: '45.2.6.0', years: [2024, 2025, 2026, 2027] } })
    // Weder Zertifikat noch Pfad stehen lesbar in der Datenbank.
    const raw = JSON.stringify(app.db.all("SELECT key, value FROM settings WHERE key LIKE 'elster%'")); expect(raw).not.toContain('12345"}'); expect(raw).not.toContain(NAME); expect(raw).not.toContain(Buffer.from(PFX).toString('base64').slice(0, 40))
    expect(JSON.stringify(app.db.all("SELECT detail FROM audit WHERE entity = 'elster'"))).not.toContain('12345')
    elsterOn(app, false); expect(app.setting('elster_cert')).toBeUndefined(); expect(elsterState(app)).toMatchObject({ on: false, ready: false, cert: null, maker: '…45', eric: { version: '45.2.6.0' } })
  })
  it('erklärt, was am Ordner nicht stimmt', async () => {
    const app = newApp({ elster: fake() }), empty = tempDir(), packed = tempDir(), noVat = fakeFolder(tempDir(), {}, []); elsterOn(app, true)
    writeFileSync(join(packed, 'ERiC-45.2.6.0-Windows-x86_64.jar'), 'x')
    expect([await code(() => elsterFolder(app, empty)), await code(() => elsterFolder(app, packed)), await code(() => elsterFolder(app, noVat))]).toEqual(['eric_none', 'eric_packed', 'eric_ustva'])
    expect([await code(() => elsterFolder(app, fakeFolder(tempDir(), { version: '43.4.4.0' }))), await code(() => elsterFolder(app, fakeFolder(tempDir(), { version: '46.1.2.0' }))), await code(() => elsterFolder(app, fakeFolder(tempDir(), { crash: 'load' }))), await code(() => elsterFolder(app, fakeFolder(tempDir(), { start: 610001999 })))]).toEqual(['eric_old', 'elster_beta', 'elster_crash', 'elster_eric'])
    expect(elsterState(app).eric).toBeNull()
  })
  it.runIf(process.platform === 'win32')('lässt Windows die Signatur prüfen', async () => {
    // Node selbst ist gültig signiert. Ein verändertes Byte muss auffallen.
    const dir = tempDir(); copyFileSync(process.execPath, join(dir, NAME)); writeFileSync(join(dir, 'checkUStVA_2026.dll'), ''); const h = ericHost(nodeProc('x'), { can: true })
    expect((await h.look(dir)).signer).toMatch(/OpenJS|Node/); const b = readFileSync(join(dir, NAME)); b[b.length >> 1] ^= 1; writeFileSync(join(dir, NAME), b); expect(await code(() => h.look(dir))).toBe('eric_sign')
  })
  it.runIf(process.platform === 'win32')('prüft die Signatur auch, wenn das Programm aus PowerShell 7 gestartet wurde', async () => {
    // Dessen Module stehen dann im geerbten Pfad vorne und lassen sich in Windows PowerShell nicht laden.
    const mods = tempDir(), own = join(mods, 'Microsoft.PowerShell.Security'), dir = tempDir(); mkdirSync(own)
    writeFileSync(join(own, 'Microsoft.PowerShell.Security.psd1'), "@{ GUID='A94C8C7E-9810-47C0-B8AF-65089C13A35A'; ModuleVersion='7.0.0.0'; CompatiblePSEditions=@('Core'); PowerShellVersion='3.0'; CmdletsToExport='Get-AuthenticodeSignature'; NestedModules='Microsoft.PowerShell.Security.dll'; TypesToProcess='Security.types.ps1xml' }")
    writeFileSync(join(own, 'Security.types.ps1xml'), '<Types><Type><Name>System.Security.AccessControl.ObjectSecurity</Name><Members><ScriptProperty><Name>AccessToString</Name><GetScriptBlock>1</GetScriptBlock></ScriptProperty></Members></Type></Types>')
    copyFileSync(process.execPath, join(dir, NAME)); writeFileSync(join(dir, 'checkUStVA_2026.dll'), ''); vi.stubEnv('PSModulePath', mods)
    try { expect((await ericHost(nodeProc('x'), { can: true }).look(dir)).signer).toMatch(/OpenJS|Node/) } finally { vi.unstubAllEnvs() }
  })
  it('nimmt aus mehreren Versionen die neueste', async () => {
    const dir = fakeFolder(tempDir(), { version: '44.1.9.0' }); fakeFolder(dir, { version: '45.2.6.0' }); const app = newApp({ elster: fake() }); elsterOn(app, true)
    expect((await elsterFolder(app, dir)).eric?.version).toBe('45.2.6.0')
  })
  it('lädt eine ausgetauschte Bibliothek nicht', async () => {
    const { app, dir } = await ready(); mk(app, '2026-02-10', '1000'); writeFileSync(join(dir, 'ERiC-45.2.6.0', 'Windows-x86_64', 'lib', NAME), 'anders'); expect(await code(() => elsterCheck(app, Q))).toBe('eric_changed')
  })
  it('nimmt aus einer fremden Sicherung keinen Pfad an', async () => {
    const { app } = await ready(); app.setSetting('elster_lib', JSON.stringify(['\\\\fremd\\x\\ericapi.dll', 'aa'])); expect(await code(() => elsterCheck(app, Q))).toBe('eric_none')
  })
  it('bleibt auf Rechnern ohne ERiC aus', async () => {
    const app = newApp({ elster: fake({ can: false }) }); expect(elsterState(app).here).toBe(false); expect(await code(() => elsterOn(app, true))).toBe('elster_here')
  })
})

describe('Prüfen und senden', () => {
  it('prüft, sendet einmal und hält alles unveränderbar fest', async () => {
    const { app, dir } = await ready(); await mk(app, '2026-02-10', '1000')
    const c = await elsterCheck(app, Q); expect(c).toMatchObject({ errors: [], hints: [], corrected: false, test: false, amount: '190.00', read: true, cert: { name: 'firma_elster.pfx' } }); expect(Buffer.from(c.pdf!).toString('latin1')).toContain('Vorschau'); expect(seen(dir)).toEqual([])
    const op = await elsterSend(app, Q, GOOD_PIN, c.key); expect(op).toMatchObject({ kind: 'return', period: '2026-Q1', state: 'sent', ticket: 'et000000000000004711', pdf: true, amount: '190.00', corrected: false, reason: null })
    expect(seen(dir)).toHaveLength(1); expect(seen(dir)[0].xml).toContain('<Kz83>190.00</Kz83>'); expect(seen(dir)[0].xml).not.toContain('Testmerker')
    expect(report(app)).toMatchObject({ state: 'filed', filed: [{ id: op.returnId, corrected: false, result: '190.00' }] }); expect(elsterState(app).cert?.until).toBe('2028-12-31')
    const pdf = elsterPdf(app, op.id); expect(pdf.name).toBe('ELSTER_UStVA_2026-Q1_et000000000000004711.pdf'); expect(Buffer.from(pdf.bytes).toString('latin1')).toContain('Uebertragungsprotokoll')
    // Die PIN steht nirgends.
    expect(JSON.stringify([app.db.all('SELECT * FROM elster_ops'), app.db.all('SELECT * FROM settings'), app.db.all('SELECT * FROM audit')])).not.toContain(GOOD_PIN)
    for (const sql of ["UPDATE elster_ops SET ticket = 'x'", 'DELETE FROM elster_ops', "UPDATE elster_ops SET xml = ''"]) expect(() => app.db.run(sql), sql).toThrow(/LOCKED/)
    expect(await code(() => unfileVat(app, op.returnId!))).toBe('elster_filed'); expect(() => app.db.run('UPDATE vat_returns SET voided = 1')).toThrow(/LOCKED/)
    expect(await code(() => elsterCheck(app, Q))).toBe('elster_same'); expect(app.db.verify().problems).toEqual([]); expect(left()).toEqual([])
    tamper(app, 'DROP TRIGGER elster_ops_locked_u'); app.db.run("UPDATE elster_ops SET ticket = 'gefälscht'"); expect(app.db.verify().problems.join(' ')).toContain('elster')
  })
  it('berichtigt mit Kennzahl 10', async () => {
    const { app, dir } = await ready(); await mk(app, '2026-02-10', '1000'); await send(app); await mk(app, '2026-02-11', '500')
    const c = await elsterCheck(app, Q); expect(c).toMatchObject({ corrected: true, amount: '285.00' }); expect(await elsterSend(app, Q, GOOD_PIN, c.key)).toMatchObject({ state: 'sent', corrected: true })
    expect(seen(dir)[1].xml).toContain('<Kz10>1</Kz10>'); expect(report(app).filed.map((f) => f.corrected)).toEqual([false, true]); expect(elsterView(app, report(app))!.ops).toHaveLength(2)
  })
  it('zeigt Fehler und Hinweise der amtlichen Prüfung und sendet mit Fehlern nichts', async () => {
    const { app, dir } = await ready({ errors: [['81', 'Der Wert passt nicht.']] }); await mk(app, '2026-02-10', '1000')
    const c = await elsterCheck(app, Q); expect(c.errors).toEqual([{ kz: '81', text: 'Der Wert passt nicht.' }]); expect(c.pdf).toBeUndefined()
    expect(await elsterSend(app, Q, GOOD_PIN, c.key)).toMatchObject({ state: 'failed', reason: 'elster_rules', detail: 'Der Wert passt nicht.' }); expect(seen(dir)).toEqual([])
    behave(dir, { hints: [['66', 'Bitte prüfen.']] }); const h = await elsterCheck(app, Q); expect(h).toMatchObject({ errors: [], hints: [{ kz: '66', text: 'Bitte prüfen.' }] }); expect(h.pdf).toBeDefined()
    expect((await elsterSend(app, Q, GOOD_PIN, h.key)).state).toBe('sent')
  })
  it('sendet nur, was geprüft wurde und wem der Hinweis bekannt ist', async () => {
    const { app, dir } = await ready({}, { agree: false }); await mk(app, '2026-02-10', '1000'); const c = await elsterCheck(app, Q); expect(c.read).toBe(false); expect(await code(() => elsterSend(app, Q, GOOD_PIN, c.key))).toBe('elster_read'); elsterAgree(app)
    await mk(app, '2026-02-12', '10'); expect(await code(() => elsterSend(app, Q, GOOD_PIN, c.key))).toBe('elster_changed'); expect(await code(() => elsterSend(app, Q, '', (c.key)))).toBe('elster_changed')
    expect(app.db.all('SELECT id FROM elster_ops')).toEqual([]); expect(seen(dir)).toEqual([])
    expect(await code(() => elsterCheck(app, { kind: 'return', period: '2099-Q1' }))).toBe('vat_running'); expect(await code(() => elsterCheck(app, { kind: 'return', period: 'x' }))).toBe('not_found')
  })
  it('versucht eine falsche PIN kein zweites Mal', async () => {
    const { app, dir } = await ready(); await mk(app, '2026-02-10', '1000'); expect(await send(app, Q, 'falsch')).toMatchObject({ state: 'failed', reason: 'elster_pin' }); expect(seen(dir)).toEqual([]); expect(report(app).state).not.toBe('filed')
    expect((await send(app)).state).toBe('sent')
  })
  it('meldet Ablehnung des Servers und fehlende Verbindung als nicht gesendet', async () => {
    const { app, dir } = await ready({ send: 610101292, server: ['371015213', 'Steuernummer unbekannt'] }); await mk(app, '2026-02-10', '1000')
    // Der Nachbau vergibt immer ein Ticket. Der Fehlercode des Servers geht vor.
    expect(await send(app)).toMatchObject({ state: 'failed', reason: 'elster_rejected', detail: expect.stringContaining('unbekannt') })
    behave(dir, { send: 610101278, server: null }); expect(await send(app)).toMatchObject({ state: 'failed', reason: 'elster_offline' }); behave(dir, { open: 610201016 }); expect(await send(app)).toMatchObject({ state: 'failed', reason: 'elster_cert' })
    expect(report(app).filed).toEqual([])
  })
  it('speichert auch ohne PDF und übersteht einen Absturz beim Aufräumen', async () => {
    const { app, dir } = await ready({ noPdf: true }); await mk(app, '2026-02-10', '1000'); expect(await send(app)).toMatchObject({ state: 'sent', pdf: false }); expect(await code(() => elsterPdf(app, 1))).toBe('not_found')
    await mk(app, '2026-02-12', '10'); behave(dir, { crash: 'end' }); expect(await send(app)).toMatchObject({ state: 'sent', pdf: true })
  })
})
