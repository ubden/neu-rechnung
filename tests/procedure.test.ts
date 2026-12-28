import { describe, expect, it } from 'vitest'
import { MODULES } from '../src/core/modules.ts'
import { archiveExport } from '../src/service/exports.ts'
import { procedureFacts, procedureFile, procedurePreview, procedureSave, procedureState, procedureText } from '../src/service/procedure.ts'
import type { ProcedureAnswers } from '../src/service/types.ts'
import { company } from './helpers.ts'
import { newApp, unzip } from './service-helpers.ts'

const code = async (f: () => unknown) => { try { await f(); return 'ok' } catch (e) { return (e as { code?: string }).code ?? String(e) } }
const flat = (s: { title: string; text: string[] }[]) => s.map((x) => `${x.title}\n${x.text.join('\n')}`).join('\n\n')

describe('Verfahrensdokumentation', () => {
  it('entsteht aus den Einstellungen und bleibt in jeder Fassung erhalten', async () => {
    const app = newApp(), s = procedureState(app); expect(s.versions).toEqual([]); expect(s.changed).toEqual([]); expect(s.answers.responsible).not.toBe('')
    expect(await procedureSave(app, { ...s.answers, responsible: 'Erika Beispiel', advisor: 'Kanzlei Muster', guard: ['password'] })).toBe(1)
    const one = procedureFile(app, 1); expect(one.name).toBe('Verfahrensdokumentation_Fassung_1.pdf'); expect(Buffer.from(one.bytes.slice(0, 5)).toString()).toBe('%PDF-')
    expect(procedureState(app)).toMatchObject({ versions: [{ id: 1, by: 'Erika Beispiel' }], answers: { responsible: 'Erika Beispiel', advisor: 'Kanzlei Muster', guard: ['password'] }, changed: [] })
    // Aussehen und Drucker stehen nicht im Text, eine Sicherung ändert nichts daran.
    app.savePrefs({ theme: 'dark', uiLanguage: 'tr', printers: { labels: 'x' }, lastBackup: new Date().toISOString() }); expect(procedureState(app).changed).toEqual([])
    app.savePrefs({ backupDir: 'D:\\Sicherung', modules: ['bank'] }); app.saveCompany({ ...company, street: 'Neue Straße 5' }); expect(procedureState(app).changed).toEqual(['company', 'modules', 'backup', 'vat'])
    expect(await procedureSave(app, procedureState(app).answers)).toBe(2); expect(procedureState(app)).toMatchObject({ versions: [{ id: 2 }, { id: 1 }], changed: [] })
    expect(procedureFile(app, 1).bytes).toEqual(one.bytes); expect(app.db.verify()).toMatchObject({ ok: true })
    for (const sql of ["UPDATE procedures SET answers = '{}'", 'DELETE FROM procedures', "INSERT INTO procedures (id, at, facts, answers, sha256, bytes) VALUES (9, '', '', '', '', x'00')"]) expect(() => app.db.run(sql), sql).toThrow('LOCKED')
    expect(Object.keys(unzip(archiveExport(app, '2026-01-01', '2026-12-31').zip)).filter((n) => n.startsWith('Verfahrensdokumentation/'))).toEqual(['Verfahrensdokumentation/Verfahrensdokumentation_Fassung_1.pdf', 'Verfahrensdokumentation/Verfahrensdokumentation_Fassung_2.pdf'])
    // Wer an der Datenbank vorbei etwas ändert oder entfernt, fällt auf.
    app.db.raw.exec("DROP TRIGGER procedures_locked_u; DROP TRIGGER procedures_locked_d; UPDATE procedures SET answers = '{}' WHERE id = 1"); expect(app.db.verify().problems).toEqual(['procedure:1'])
    app.db.raw.exec('DELETE FROM procedures WHERE id = 1'); expect(app.db.verify().problems).toEqual(['procedure:count'])
  })
  it('zwei Klicks kurz nacheinander ergeben zwei Fassungen', async () => { const app = newApp(), a = procedureState(app).answers; expect(await Promise.all([procedureSave(app, a), procedureSave(app, a)])).toEqual([1, 2]) })
  it('verlangt nur, wer zuständig ist, und nimmt nichts Fremdes an', async () => {
    const app = newApp(), a = procedureState(app).answers; expect(await code(() => procedureSave(app, { ...a, responsible: '  ' }))).toBe('required')
    await procedureSave(app, { ...a, access: `Max\u0000 ${'x'.repeat(500)}`, guard: ['disk', 'nichts' as never], paper: 'weg' as never, rhythm: 'nie' as never, copy: 'Bankfach..' })
    expect(procedureState(app).answers).toMatchObject({ guard: ['disk'], paper: 'keep', rhythm: 'week', copy: 'Bankfach' }); expect(procedureState(app).answers.access.length).toBe(200)
    expect((await procedurePreview(app, a)).length).toBeGreaterThan(5000); expect(procedureState(app).versions.length).toBe(1)
  })
  it('beschreibt nur, was eingeschaltet ist', () => {
    const app = newApp(), a: ProcedureAnswers = { responsible: 'E', advisor: '', access: '', guard: [], copy: '', rhythm: 'week', paper: 'none', more: '' }
    app.savePrefs({ modules: [] }); const least = procedureText(procedureFacts(app), a, '1.0', 'Windows'), t = flat(least)
    expect(least.map((x) => x.title)).toEqual(['Umfang und Zuständigkeit', 'Technik und Zugang', 'Ausgangsrechnungen', 'Eingangsrechnungen', 'Zahlungen und Mahnungen', 'Übergabe an Buchführung und Steuerberatung', 'Monatsabschluss und spätere Korrekturen', 'Unveränderbarkeit und Kontrollen', 'Sicherung', 'Aufbewahrung', 'Zugriff der Finanzverwaltung', 'Programmversionen'])
    expect(t).toContain('ist nicht eingerichtet'); expect(t).toContain('enthält diese Fassung keine Angaben')
    const facts = procedureFacts(app), full = flat(procedureText({ ...facts, modules: [...MODULES], company: { ...facts.company, smallBusiness: true }, mail: { from: 'a@example.com', fetch: 'b@example.com' }, backup: { dir: 'D:\\S', cloud: 'Hetzner' }, vat: { period: 'month', basis: 'ist', extended: true }, datev: 'SKR03', oss: true,
      till: { register: 'NR-1', serial: 'ABC', provider: 'epson', form: 'usb', certId: 'BSI-K-TR-1', until: '2031-01-02', test: true, card: 'Ingenico', drawer: true }, shops: [{ shop: 'xtcommerce', name: 'Laden', auto: true, send: false }, { shop: 'amazon', name: 'Amazon', auto: false, send: true }] },
    { responsible: 'E', advisor: 'K', access: 'M', guard: ['password', 'disk'], copy: 'Bankfach', rhythm: 'day', paper: 'scan', more: 'Eins\n\nZwei' }, '1.0', 'Windows'))
    for (const x of ['Kleinunternehmer', 'a@example.com', 'b@example.com', 'D:\\S', 'Hetzner', 'vereinnahmten', 'Dauerfristverlängerung', 'SKR03', 'One-Stop-Shop', 'Epson, USB, Seriennummer ABC, Zertifizierungs-ID BSI-K-TR-1, Zertifikat gültig bis 02.01.2031', 'Testzugang', 'Ingenico', 'Kassenlade', 'Laden (xt:Commerce) und Amazon', 'Webspace', 'ein Benutzerkonto mit Kennwort und eine verschlüsselte Festplatte', 'Bankfach', 'wird das Papier vernichtet', 'Ergänzungen\nEins\nZwei']) expect(full).toContain(x)
    // Mit einer richtigen Kasse gibt es kein Kassenbuch zur offenen Ladenkasse.
    expect(full).not.toContain('offene Ladenkasse'); for (const s of [t, full]) { expect(s).not.toMatch(/undefined|null|NaN|\[object|\.\.|  | ,/); expect(s).not.toMatch(/zertifiziert nach GoBD|GoBD-konform/i) }
  })
})
