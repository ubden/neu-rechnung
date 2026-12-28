/** Wer auf dem Server was sieht und darf: jeder Aufruf mit jeder Rolle, fremde Firmen, eigene Zeiten, Betriebsprüfung, Freigabe */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { allowed, complete, IMPLIES, NEEDS, RIGHTS, ROLES, type Me, type Right, type RoleId } from '../src/service/rights.ts'
import type { Api } from '../src/service/api.ts'
import type { AppState, BankState, CashState, DocDetail, DocSummary, IncomingDetail, IncomingSummary, MeasureDetail, MeasureSummary, TimesState } from '../src/service/types.ts'
import { AUDIT, OWN, pick, splitPrefs } from '../src/server/scope.ts'
import { company, doc, line, partner } from './helpers.ts'
import { PASSWORD, ready, type Client } from './server-helpers.ts'

const code = (p: Promise<unknown>) => p.then(() => 'ok', (e: { code?: string }) => e.code ?? String(e))
const calls = Object.keys(NEEDS) as (keyof Api)[], year = new Date().getFullYear(), next = `${year + 1}-12-31`
let s: Awaited<ReturnType<typeof ready>>
const who = {} as Record<Exclude<RoleId, 'owner'>, Client & { id: string; login: string }>
beforeAll(async () => {
  s = await ready()
  await s.owner.api('prefsSave', { modules: ['quotes', 'expenses', 'vat', 'bank', 'cashbook', 'time', 'measure', 'stock', 'labels', 'recurring', 'quick_sale', 'shops', 'till'] })
  who.books = await s.join('Bert Buch', { role: 'books' }); who.office = await s.join('Olga Office', { role: 'office' }); who.staff = await s.join('Mia Mit', { role: 'staff' })
  who.advisor = await s.join('Stefan Steuer', { role: 'advisor' }); who.auditor = await s.join('Paul Prüfer', { role: 'auditor', years: [year - 1], until: next })
}, 120_000)
afterAll(async () => { await s.stop() })

describe('Tabelle der Rechte', () => {
  it('nennt für jeden Aufruf der Schnittstelle genau einen Eintrag', async () => {
    const { api } = s.firms.load(s.staff.firms()[0].id); expect(Object.keys(api).sort()).toEqual([...calls].sort())
  })
  it('hat für jeden Aufruf mit eigener Sicht eine eigene Fassung und für die Prüfung nur lesende', () => {
    const own = calls.filter((c) => typeof NEEDS[c] === 'string' && NEEDS[c].includes('/') ); for (const c of own) expect(allowed(c, new Set(['time'])) === 'own' ? Object.hasOwn(OWN, c) : true, c).toBe(true)
    expect(Object.keys(AUDIT).filter((c) => /Save$|Delete$|Add$|Void$|Assign|Import|Create|Finalize/.test(c) && !/^(artifact|dunning|entryFile|incoming|cash)Save$/.test(c))).toEqual([])
  })
  it('gibt niemandem ein Recht ohne die, auf denen es aufbaut', () => {
    for (const [r, l] of Object.entries(ROLES)) expect(complete(l), r).toEqual(RIGHTS.filter((x) => (l as readonly Right[]).includes(x)))
    expect(complete(['final'])).toEqual(['docs', 'write', 'final']); for (const l of Object.values(IMPLIES)) for (const x of l) expect(RIGHTS).toContain(x)
  })
})

describe('Jede Rolle mit jedem Aufruf', () => {
  for (const role of ['books', 'office', 'staff', 'advisor', 'auditor'] as const) it(role, async () => {
    const c = who[role], me: Me = { id: c.id, name: '', login: '', role, admin: false, rights: [...ROLES[role]], ...(role === 'auditor' ? { years: [year - 1] } : {}) }
    const closed = calls.filter((x) => x !== 'prefsSave' && !pick(x, me)), open = calls.filter((x) => pick(x, me)); expect(closed.length).toBeGreaterThan(20); expect(open.length).toBeGreaterThan(10)
    // Über die Leitung, nicht nur in der Tabelle
    const got = await Promise.all(closed.map(async (x) => [x, await code(c.api(x))])); expect(got.filter(([, r]) => r !== 'no_right' && r !== 'desktop_only')).toEqual([])
    for (const x of ['companyAdd', 'companyDiscard']) expect(await code(c.api(x))).toBe('no_right')
    for (const x of ['team', 'memberAdd', 'memberSet', 'memberLink', 'memberOff', 'memberDrop', 'memberAdmin', 'roleSave', 'roleDrop']) expect(await code(c.auth(x, 'x', {})), x).toBe('no_right')
  })
  it('lässt ein eigenes Recht genau das zu, was es soll', async () => {
    const id = await s.owner.auth<string>('roleSave', { name: 'Nur Banken', rights: ['pay'] }), c = await s.join('Ben Bank', { role: id }); const st = await c.api<AppState>('state')
    expect(st.me!.rights).toEqual(['docs', 'pay', 'books', 'book']); expect(await code(c.api('bank'))).toBe('ok'); expect(await code(c.api('docNew', 'invoice'))).toBe('no_right'); expect(await code(s.owner.auth('roleDrop', id))).toBe('role_used')
    await s.owner.auth('memberSet', c.id, { role: 'staff' }); await s.owner.auth('roleDrop', id); expect(await code(c.api('bank'))).toBe('no_right')
    expect(await code(s.owner.auth('roleSave', { name: 'Leer', rights: ['quatsch'] }))).toBe('role_empty')
  })
})

describe('Was jemand über die Firma erfährt', () => {
  it('zeigt Mitarbeitern keine Konten, Zahlen und Einstellungen', async () => {
    const st = await who.staff.api<AppState>('state'), text = JSON.stringify(st)
    expect(text).not.toContain(company.iban); expect(text).not.toContain(company.taxNumber); expect(text).not.toContain(company.email); expect(st.company?.name).toBe(company.name)
    expect(st.accounts).toEqual([]); expect(st.prefs.modules.sort()).toEqual(['measure', 'time']); expect(st.dataDir).toBe(''); expect(st.vat).toEqual({ shown: false, due: null })
  })
  it('kennt die letzte Anmeldung auch, wenn jemand über den Link kam', () => { for (const c of Object.values(who)) expect(s.staff.byLogin(c.login)?.lastAt).toBeTruthy() })
  it('hält die Kasse auf dem Server aus', async () => { expect((await s.owner.api<AppState>('state')).prefs.modules).not.toContain('till') })
  it('lässt jede Person Sprache und Aussehen selbst wählen', async () => {
    await who.staff.api('prefsSave', { uiLanguage: 'tr', theme: 'dark' }); expect((await who.staff.api<AppState>('state')).prefs).toMatchObject({ uiLanguage: 'tr', theme: 'dark' }); expect((await s.owner.api<AppState>('state')).prefs).toMatchObject({ uiLanguage: 'de', theme: 'system' })
    const back = await who.staff.api<AppState['prefs']>('prefsSave', { uiLanguage: 'tr' }); expect([...back.modules].sort()).toEqual(['measure', 'time']); expect(back.backupDir).toBeUndefined(); expect(back.uiLanguage).toBe('tr')
    expect(await code(who.staff.api('prefsSave', { modules: [] }))).toBe('no_right'); expect(await code(who.auditor.api('prefsSave', { datev: { consultant: '1' } }))).toBe('no_right'); expect(await code(who.auditor.api('prefsSave', { theme: 'light' }))).toBe('ok')
  })
  it('nimmt keinen Ordner auf dem Server an', async () => {
    expect(splitPrefs({ backupDir: '/etc', lastBackup: 'x', theme: 'böse' as never }, new Set(RIGHTS))).toEqual({ mine: {}, firm: {} }); await s.owner.api('prefsSave', { backupDir: 'C:/Windows' }); expect(s.firms.load(s.staff.firms()[0].id).app.prefs().backupDir).toBeUndefined()
  })
})

describe('Eigene Zeiten', () => {
  let product: { id: number }
  it('zeigt und ändert nur, was der Person gehört', async () => {
    await s.owner.api('contactSave', partner); product = await s.owner.api('productSave', { name: 'Montage', unit: 'HUR', price: '77.70', taxCase: 'S19' })
    await s.owner.api('timeSave', { customer: partner.name, activity: 'Beratung', minutes: 60, rate: '95.50', date: `${year}-03-02` })
    const theirs = (await s.owner.api<TimesState>('times')).rows[0].id
    await who.staff.api('timeSave', { customer: partner.name, activity: 'Montage', productId: product.id, minutes: 30, rate: '1.00', person: 'Jemand anders', date: `${year}-03-03` })
    const mine = await who.staff.api<TimesState>('times'), all = await s.owner.api<TimesState>('times')
    expect(mine.rows).toHaveLength(1); expect(mine.rows[0]).toMatchObject({ person: 'Mia Mit', rate: '' }); expect(mine.persons).toEqual([]); expect(mine.openNet).toBe('0.00')
    // Der Satz kommt von der Leistung, nicht aus der Anfrage.
    expect(all.rows).toHaveLength(2); expect(all.rows.find((r) => r.id === mine.rows[0].id)).toMatchObject({ rate: '77.7', person: 'Mia Mit' })
    expect(await code(who.staff.api('timeSave', { id: theirs, minutes: 5 }))).toBe('not_found'); expect(await code(who.staff.api('timeDelete', theirs))).toBe('not_found')
    await who.staff.api('timeSave', { id: mine.rows[0].id, minutes: 45, rate: '1.00' }); expect((await s.owner.api<TimesState>('times')).rows.find((r) => r.id === mine.rows[0].id)).toMatchObject({ minutes: 45, rate: '77.7' })
  })
  it('verrät dabei keine Preise und Anschriften', async () => {
    const text = JSON.stringify([await who.staff.api('contacts'), await who.staff.api('products'), await who.staff.api('times'), await who.staff.api('state')])
    expect(text).toContain('Montage'); for (const x of ['77.7', '95.5', partner.city!, partner.street!, partner.email!]) expect(text).not.toContain(x)
  })
  it('gibt jeder Person ihre eigene Uhr', async () => {
    await who.staff.api('timerStart', { customer: partner.name, activity: 'Montage', productId: product.id, rate: '5' }); await s.owner.api('timerStart', { customer: partner.name, activity: 'Beratung' })
    const a = await who.staff.api<AppState>('state'), b = await s.owner.api<AppState>('state'), c = await who.office.api<AppState>('state')
    expect(a.timer).toMatchObject({ activity: 'Montage', person: 'Mia Mit', rate: '' }); expect(b.timer).toMatchObject({ activity: 'Beratung' }); expect(c.timer).toBeNull()
    expect(JSON.stringify(await who.staff.api('timerStop')) ?? '').not.toContain('77.7'); expect((await who.staff.api<AppState>('state')).timer).toBeNull(); expect((await s.owner.api<AppState>('state')).timer).not.toBeNull()
  })
})

describe('Aufmaß ohne Preise', () => {
  it('zeigt Mitarbeitern Mengen, aber keine Preise, und behält die Preise beim Sichern', async () => {
    const order = await s.owner.api<number>('docSave', doc({ kind: 'order', date: `${year}-02-10`, serviceDate: undefined, dueDate: undefined, lines: [line({ name: 'Fliesen legen', unit: 'MTK', qty: '10', unitPrice: '64.50' })] })); await s.owner.api('docFinalize', order)
    const id = await s.owner.api<number>('measureNew', order), full = await s.owner.api<MeasureDetail>('measure', id); expect(full.data.positions[0].unitPrice).toBe('64.50')
    const seen = await who.staff.api<MeasureDetail>('measure', id), list = await who.staff.api<MeasureSummary[]>('measures'); expect(seen.data.positions[0]).toMatchObject({ name: 'Fliesen legen', unitPrice: '' }); expect(JSON.stringify([seen, list])).not.toContain('64.5'); expect(list.find((m) => m.id === id)?.net).toBe('0.00')
    // Auch ein mitgeschickter Preis ändert nichts, und eine neue Position bekommt ihren vom Artikel.
    const p = await s.owner.api<{ id: number }>('productSave', { name: 'Sockel', unit: 'MTR', price: '12.30', taxCase: 'S19' }), pos = seen.data.positions[0]
    await who.staff.api('measureSave', id, { ...seen.data, source: undefined, prices: 'gross', positions: [{ ...pos, unitPrice: '1.00', rows: [{ id: 'r1', text: 'Bad', formula: '3*4' }] }, { ...pos, id: 'neu', name: 'Sockel', unit: 'MTR', productId: p.id, unitPrice: '1.00', trace: undefined, planned: undefined }] })
    const now = await s.owner.api<MeasureDetail>('measure', id); expect(now.data.positions.map((x) => x.unitPrice)).toEqual(['64.50', '12.30']); expect(now.data.prices).toBeUndefined(); expect(now.data.source?.id).toBe(order); expect(now.data.positions[0].rows).toHaveLength(1)
    expect(await code(who.staff.api('measureBillInfo', id))).toBe('no_right'); expect(await code(who.staff.api('measureNew', order))).toBe('no_right'); expect(await code(who.staff.api('measureNew'))).toBe('ok'); expect(await code(who.advisor.api('measureSave', id, seen.data))).toBe('no_right')
    expect(await code(who.staff.api('measurePreview', id, seen.data))).toBe('ok'); expect((await who.office.api<MeasureDetail>('measure', id)).data.positions[0].unitPrice).toBe('64.50')
  })
})

describe('Was am Inhalt hängt', () => {
  const customer = 'Rand GmbH'
  it('hält eine laufende Messung von fremden Einträgen fern', async () => {
    await s.owner.api('timeSave', { customer, activity: 'Fremd', minutes: 60, date: `${year}-04-02` }); const theirs = (await s.owner.api<TimesState>('times', { q: 'Fremd' })).rows[0]
    await who.staff.api('timerStart', { customer, activity: 'Meins' }); await who.staff.api('timerEdit', { id: theirs.id, at: new Date(Date.now() - 600_000).toISOString() } as never)
    expect(await code(who.staff.api('timerEdit', { at: 'gestern' }))).toBe('time_minutes'); const r = await who.staff.api<{ id: number }>('timerStop'); expect(r.id).not.toBe(theirs.id); expect((await s.owner.api<TimesState>('times', { q: 'Fremd' })).rows[0]).toEqual(theirs)
  })
  it('bucht Zahlungen zu gewöhnlichen Rechnungen nur mit dem Recht dazu', async () => {
    const id = await s.owner.api<number>('docSave', doc({ date: `${year}-02-11`, serviceDate: `${year}-02-11`, dueDate: undefined })); await s.owner.api('docFinalize', id); const l = (await s.owner.api<{ lines: { id: string }[] }>('saleLines', id)).lines[0].id
    expect(await code(who.office.api('salePaid', id))).toBe('no_right'); expect(await code(who.office.api('saleReturn', id, [{ line: l, qty: '1' }], { restock: false, refund: true }))).toBe('no_right'); expect(await code(who.books.api('salePaid', id))).toBe('ok')
    const sale = await who.office.api<{ id: number }>('sell', { lines: [{ name: 'Kabel', qty: '1', gross: '11.90', taxCase: 'S19' }], pay: 'transfer' } as never); expect(await code(who.office.api('salePaid', sale.id))).toBe('ok')
  })
  it('bucht beim Prüfen des Eingangs nur mit dem Recht auf Ausgaben', async () => {
    const id = await s.owner.api<number>('docSave', doc({ eformat: 'xrechnung-cii', date: `${year}-02-12`, serviceDate: `${year}-02-12`, dueDate: undefined, partner: { ...partner, email: 'a@example.org', leitwegId: undefined } })); await s.owner.api('docFinalize', id)
    const a = (await s.owner.api<DocDetail>('doc', id)).artifacts.find((x) => x.name.endsWith('.xml'))!, raw = await s.owner.api<Uint8Array | { bytes: Uint8Array }>('artifactBytes', a.id), bytes = 'bytes' in raw ? raw.bytes : raw
    // Ein Nullzeichen im Namen des Anhangs hat früher auf PostgreSQL den Eingang gesperrt.
    const eml = Buffer.from(`From: lieferant@example.org\r\nTo: rechnung@example.com\r\nSubject: Rechnung\r\nMessage-ID: <1@example.org>\r\nMIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary=B\r\n\r\n--B\r\nContent-Type: application/xml\r\nContent-Disposition: attachment; filename="=?utf-8?Q?Rechnung=00.xml?="\r\nContent-Transfer-Encoding: base64\r\n\r\n${Buffer.from(bytes).toString('base64')}\r\n--B--\r\n`)
    const [r] = await who.office.api<{ id: number; status: string }[]>('incomingImport', [{ name: 'post.eml', bytes: new Uint8Array(eml) }]); expect(r.status).toBe('imported'); expect((await who.office.api<IncomingSummary[]>('incoming')).find((x) => x.id === r.id)?.name).toBe('Rechnung.xml')
    await who.office.api('incomingStatus', r.id, 'checked', 'sieht gut aus'); expect((await s.owner.api<IncomingDetail>('incomingGet', r.id)).entryId).toBeNull()
    await who.books.api('incomingStatus', r.id, 'checked'); const e = (await s.owner.api<IncomingDetail>('incomingGet', r.id)).entryId; expect(e).not.toBeNull(); expect(await code(who.office.api('incomingStatus', r.id, 'rejected'))).toBe('no_right'); expect((await s.owner.api<IncomingDetail>('incomingGet', r.id)).entryId).toBe(e)
  })
  it('verlangt für Artikel, Stundenabrechnung und Shops die passenden Rechte', async () => {
    const has = (...r: Right[]) => new Set(complete(r)); expect(allowed('timeBill', has('times'))).toBeNull(); expect(allowed('timeBill', has('times', 'write'))).toBe('all'); expect(allowed('products', has('goods'))).toBe('all'); expect(allowed('products', has('time'))).toBe('own')
    expect(allowed('shopBill', has('shops'))).toBeNull(); expect(allowed('shopProducts', has('shops'))).toBeNull(); expect(allowed('measures', has('docs'))).toBeNull(); expect(allowed('measures', has('measure'))).toBe('own'); expect(allowed('measures', has('measure', 'docs'))).toBe('all')
    const id = await s.owner.auth<string>('roleSave', { name: 'Nur Schreiben', rights: ['write'] }), c = await s.join('Willi Write', { role: id }), csv = new TextEncoder().encode('Name;Preis\nEins;1,00\n')
    expect(await code(c.api('csvImport', 'product', csv, { name: 0, price: 1 }, false))).toBe('no_right')
  })
  it('merkt sich auf dem Server keinen Drucker und nimmt keine falschen Typen in die Einstellungen', async () => {
    const id = (await s.owner.api<DocSummary[]>('docs', { status: 'final' }))[0].id, a = (await s.owner.api<DocDetail>('doc', id)).artifacts.find((x) => x.name.endsWith('.pdf'))!; await who.office.api('docPrint', a.id, 'documents', 'Fremd'); expect((await s.owner.api<AppState>('state')).prefs.printers).toEqual({})
    for (const x of [{ modules: 'alle' }, { modules: null }, { paymentDays: '14' }, { datev: [] }]) expect(await code(s.owner.api('prefsSave', x)), JSON.stringify(x)).toBe('bad_request'); expect(await code(s.owner.api('prefsSave', { receiptPaper: 80 }))).toBe('ok'); await s.owner.api('prefsSave', { receiptPaper: 'a4' })
  })
  it('zeigt Mitarbeitern keine Angaben fürs Steuerbüro', async () => {
    const d = (await s.owner.api<AppState>('state')).prefs.datev; await s.owner.api('prefsSave', { datev: { ...d, consultant: '7654321', client: '12345' } }); expect(JSON.stringify(await who.staff.api('state'))).not.toContain('7654321'); expect((await who.advisor.api<AppState>('state')).prefs.datev.consultant).toBe('7654321')
  })
  it('nimmt aus einem Fenster nichts mehr an, wenn sich dort jemand anderes angemeldet hat', async () => {
    const x = { customer, activity: 'Vertauscht', minutes: 5, date: `${year}-04-03` }, r = await who.staff.post('/api/timeSave', [x], { 'x-person': who.office.id }); expect(r.error?.code).toBe('signed_out'); expect((await who.staff.post('/api/timeSave', [x], { 'x-person': who.staff.id })).ok).toBe(true)
    expect((await who.staff.post('/auth/rename', ['Mia Mit'], { 'x-person': who.office.id })).error?.code).toBe('signed_out')
  })
})

describe('Entwürfe zu zweit', () => {
  it('überschreibt die Arbeit der anderen Person nicht', async () => {
    const id = await s.owner.api<number>('docSave', doc({ date: `${year}-02-01`, serviceDate: `${year}-02-01`, dueDate: undefined })), a = await s.owner.api<DocDetail>('doc', id), b = await who.office.api<DocDetail>('doc', id)
    await s.owner.api('docSave', { ...a.data, note: 'von Ina' }, id, a.rev); const e = await who.office.api('docSave', { ...b.data, note: 'von Olga' }, id, b.rev).catch((x: { code: string; detail: { by: string } }) => x) as { code: string; detail: { by: string } }
    expect(e.code).toBe('draft_changed'); expect(e.detail.by).toBe('Ina Haber'); const now = await who.office.api<DocDetail>('doc', id); expect(now.data).toMatchObject({ note: 'von Ina' }); await who.office.api('docSave', { ...now.data, note: 'von Olga' }, id, now.rev)
  })
  it('lässt ohne das Recht zum Festschreiben nur zur Freigabe geben', async () => {
    const id = await s.owner.auth<string>('roleSave', { name: 'Vorbereitung', rights: ['write'] }), c = await s.join('Vera Vor', { role: id })
    const d = await c.api<number>('docSave', doc({ date: `${year}-02-02`, serviceDate: `${year}-02-02`, dueDate: undefined })); expect(await code(c.api('docFinalize', d))).toBe('no_right')
    const bad = await c.api<number>('docSave', doc({ lines: [] })); expect(await code(c.api('docReady', bad, true))).toBe('check_failed')
    await c.api('docReady', d, true); expect((await s.owner.api<AppState>('state')).ready).toBe(1); expect((await c.api<AppState>('state')).ready).toBe(0)
    expect((await s.owner.api<DocSummary[]>('docs', { status: 'draft' })).find((x) => x.id === d)?.ready).toMatchObject({ by: 'Vera Vor' })
    // Jede spätere Änderung hebt die Freigabe wieder auf.
    const now = await c.api<DocDetail>('doc', d); await c.api('docSave', { ...now.data, note: 'x' }, d, now.rev); expect((await s.owner.api<AppState>('state')).ready).toBe(0); await c.api('docReady', d, true); await s.owner.api('docFinalize', d); expect((await s.owner.api<AppState>('state')).ready).toBe(0)
  })
  it('hält im Protokoll fest, wer es war', async () => {
    const { app } = s.firms.load(s.staff.firms()[0].id), rows = app.db.all<{ action: string; actor: string }>('SELECT action, actor FROM audit'); expect(rows.find((r) => r.action === 'finalize')?.actor).toBe('Ina Haber (ina)'); expect(rows.filter((r) => r.action === 'member_add').length).toBeGreaterThan(4); expect(app.db.verify().ok).toBe(true)
  })
})

describe('Betriebsprüfung', () => {
  let old: number, fresh: number, draft: number, oldEntry: number, newEntry: number
  beforeAll(async () => {
    const make = async (y: number) => { const id = await s.owner.api<number>('docSave', doc({ date: `${y}-06-01`, serviceDate: `${y}-06-01`, dueDate: undefined, lines: [line({ name: `Leistung ${y}` })] })); await s.owner.api('docFinalize', id); return id }
    old = await make(year - 1); fresh = await make(year); draft = await s.owner.api('docSave', doc({ date: `${year - 1}-07-01` }))
    oldEntry = await s.owner.api('entrySave', { supplier: 'Alt AG', date: `${year - 1}-05-05`, category: 'office', gross: '119.00', paidDate: null }); newEntry = await s.owner.api('entrySave', { supplier: 'Neu AG', date: `${year}-05-05`, category: 'office', gross: '119.00', paidDate: null })
  })
  it('sieht die Belege ihrer Jahre und sonst keine', async () => {
    const c = who.auditor; expect((await c.api<DocSummary[]>('docs')).map((d) => d.id)).toEqual([old]); expect((await c.api<{ id: number }[]>('entries')).map((e) => e.id)).toEqual([oldEntry])
    expect(await code(c.api('doc', old))).toBe('ok'); expect([await code(c.api('doc', fresh)), await code(c.api('doc', draft)), await code(c.api('entry', newEntry))]).toEqual(['not_found', 'not_found', 'not_found'])
    const paper = async (id: number) => (await s.owner.api<DocDetail>('doc', id)).artifacts[0].id; expect(await code(c.api('artifactBytes', await paper(old)))).toBe('ok'); expect(await code(c.api('artifactBytes', await paper(fresh)))).toBe('not_found'); expect(await code(c.api('artifactSave', await paper(fresh)))).toBe('not_found')
  })
  it('exportiert nur ihre Jahre', async () => {
    const c = who.auditor; expect(await code(c.api('archiveExport', `${year - 1}-01-01`, `${year - 1}-12-31`))).toBe('ok')
    for (const [a, b] of [[`${year - 1}-01-01`, `${year}-12-31`], [`${year}-01-01`, `${year}-12-31`], [`${year}-01-01`, `${year - 1}-12-31`], ['', ''], ['0000-01-01', '9999-12-31']]) expect(await code(c.api('archiveExport', a, b)), a + b).toBe('not_found')
    expect(await code(c.api('profit', year - 1))).toBe('ok'); expect(await code(c.api('profit', year))).toBe('not_found'); expect(await code(c.api('vat', `${year}-05`))).toBe('not_found'); expect(await code(c.api('cash', `${year}-05`))).toBe('not_found'); expect(await code(c.api('verify'))).toBe('ok')
  })
  it('sieht nichts von heute und nichts Internes', async () => {
    const c = who.auditor, y = year - 1; await s.owner.api('contactSave', { ...partner, id: undefined, name: 'Ohne Beleg KG' }); expect((await c.api<{ name: string }[]>('contacts')).map((x) => x.name)).not.toContain('Ohne Beleg KG')
    await s.owner.api('cashStart', '100.00', `${y}-03-01`); await s.owner.api('cashMove', { kind: 'bank_out', amount: '50.00', date: `${year}-01-02`, text: 'x' }); const cash = await c.api<CashState>('cash', `${y}-03`); expect(cash).toMatchObject({ balance: '100.00', closing: '100.00', counted: null, receipt: '' }); expect(cash.months).toEqual([`${y}-03`])
    for (const m of [`${y}-13`, `${y}-99`, `${y}`, `${y}-`, `${y}-1%`]) { expect(await code(c.api('cash', m)), m).toBe('not_found'); expect(await code(c.api('cashSave', m)), m).toBe('not_found') }
    for (const p of [`${y}-13`, `${y}-Q5`, `${y}x`]) { expect(await code(c.api('vat', p)), p).toBe('not_found'); expect(await code(c.api('vatExport', p, 'csv')), p).toBe('not_found') }
    for (const a of (await c.api<BankState>('bank')).accounts) expect(a).toMatchObject({ balance: null, open: 0 })
    expect((await c.api<{ open: string[] }>('records')).open.every((m) => m.startsWith(String(y)))).toBe(true); expect(JSON.stringify(await c.api('records'))).not.toContain(s.dataDir.replaceAll('\\', '\\\\'))
  })
  it('endet von selbst', async () => {
    const id = s.staff.byLogin(who.auditor.login)!.id, firm = s.staff.firms()[0].id; expect(await code(s.owner.auth('memberSet', id, { role: 'auditor', years: [year - 1] }))).toBe('auditor_limits'); expect(await code(s.owner.auth('memberSet', id, { role: 'auditor', until: next }))).toBe('auditor_limits')
    s.staff.setMember(id, { firm, role: 'auditor', years: [year - 1], until: '2020-01-01' }); expect(await code(who.auditor.api('docs'))).toBe('no_firm'); s.staff.setMember(id, { firm, role: 'auditor', years: [year - 1], until: next })
  })
})

describe('Mehrere Firmen', () => {
  let other: Client & { id: string; login: string }, second: string
  it('trennt die Firmen und merkt sich die Wahl je Sitzung', async () => {
    const boss = s.client(); await boss.auth('login', { login: 'ina', password: PASSWORD }); await boss.api('companyAdd'); await boss.api('companySave', { ...company, name: 'Zweite GmbH' }); second = s.staff.firms().find((f) => f.name === 'Zweite GmbH')!.id
    expect((await boss.api<DocSummary[]>('docs'))).toEqual([]); expect((await s.owner.api<DocSummary[]>('docs')).length).toBeGreaterThan(0); expect((await s.owner.api<AppState>('state')).companies).toHaveLength(2)
    const { link, id } = await boss.auth<{ link: string; id: string }>('memberAdd', { name: 'Zoe Zwei', login: 'zoe', role: 'owner' }); other = Object.assign(s.client(), { id, login: 'zoe' }); await other.auth('linkUse', link.split('/').at(-1), PASSWORD)
    expect((await other.api<AppState>('state')).companies.map((c) => c.id)).toEqual([second]); expect(await code(other.api('companySelect', s.staff.firms()[0].id))).toBe('not_found'); expect(await code(who.office.api('companySelect', second))).toBe('not_found')
  })
  it('lässt eine Firma nicht über Konten der anderen bestimmen', async () => {
    expect(await code(other.auth('memberLink', who.office.id))).toBe('no_right'); expect(await code(other.auth('memberSet', who.office.id, { role: 'owner' }))).toBe('not_found')
    // Dasselbe Konto in beiden Firmen: Zugang ja, neues Passwort nein.
    const r = await other.auth<{ id: string; link: string | null }>('memberAdd', { name: 'egal', login: who.office.login, role: 'staff' }); expect(r).toMatchObject({ id: who.office.id, link: null }); expect(await code(other.auth('memberLink', who.office.id))).toBe('no_right'); expect(await code(other.auth('memberOff', who.office.id, true))).toBe('no_right')
    expect(await code(other.auth('memberLink', s.staff.byLogin('ina')!.id))).toBe('no_right'); await other.auth('memberDrop', who.office.id); expect(await code(who.office.api('docs'))).toBe('ok')
    expect(await code(other.auth('roleSave', { name: 'x', rights: ['docs'] }))).toBe('no_right'); expect(await code(other.auth('memberAdmin', other.id, true))).toBe('no_right')
  })
  it('gibt den Link für ein wartendes Konto nur der Firma, die es angelegt hat', async () => {
    const a = await s.owner.auth<{ id: string; link: string }>('memberAdd', { name: 'Wanda Wartet', login: 'wanda', role: 'office' }); expect(a.link).toContain('#/zugang/')
    expect(await other.auth('memberAdd', { name: 'Wanda Wartet', login: 'wanda', role: 'staff' })).toMatchObject({ id: a.id, link: null }); expect(await s.client().auth('linkInfo', a.link.split('/').at(-1))).toMatchObject({ login: 'wanda' }); await other.auth('memberDrop', a.id)
  })
  it('lässt niemanden seinen eigenen Zugang verlängern', async () => {
    const id = await s.owner.auth<string>('roleSave', { name: 'Aushilfe', rights: ['users', 'time'] }), c = await s.join('Karl Kurz', { role: id, until: next }); expect(await code(c.auth('memberSet', c.id, { role: id }))).toBe('no_right'); expect(await code(c.auth('memberSet', c.id, { role: id, until: `${year + 2}-12-31` }))).toBe('no_right')
    expect(await code(c.auth('memberAdd', { name: 'Zu Lang', login: 'zulang', role: 'staff' }))).toBe('no_right'); expect(s.staff.byLogin('zulang')).toBeUndefined()
  })
  it('schreibt nie in eine andere Firma, wenn der Zugang zur eigenen weg ist', async () => {
    const c = await s.join('Paula Zwei', { role: 'staff' }), first = s.staff.firms()[0].id; s.staff.setMember(c.id, { firm: second, role: 'staff' }); s.staff.setMember(c.id, { firm: first, role: 'staff', until: '2020-01-01' })
    const x = { customer: 'Falsch', activity: 'Falsch', minutes: 5, date: `${year}-04-04` }; expect(await code(c.api('timeSave', x))).toBe('no_firm'); expect((await c.api<AppState>('state')).companies.find((f) => f.active)?.id).toBe(second); expect((await c.api<TimesState>('times')).rows).toEqual([])
  })
  it('behält immer jemanden, der alles darf', async () => {
    const ina = s.staff.byLogin('ina')!.id; expect(await code(s.owner.auth('memberSet', ina, { role: 'staff' }))).toBe('last_owner'); expect(await code(s.owner.auth('memberDrop', ina))).toBe('last_owner'); expect(await code(s.owner.auth('memberAdmin', ina, false))).toBe('last_admin')
  })
  it('gibt niemandem mehr Rechte, als die einladende Person hat', async () => {
    const id = await s.owner.auth<string>('roleSave', { name: 'Personal', rights: ['users', 'time'] }), c = await s.join('Petra Personal', { role: id })
    expect(await code(c.auth('memberAdd', { name: 'Komplize', login: 'komplize', role: 'owner' }))).toBe('no_right'); expect(s.staff.byLogin('komplize')).toBeUndefined(); expect(await code(c.auth('memberSet', c.id, { role: 'owner' }))).toBe('no_right')
    expect(await code(c.auth('memberLink', who.books.id))).toBe('no_right')
  })
  it('nimmt eine leere Firma wieder weg', async () => {
    const boss = s.client(); await boss.auth('login', { login: 'ina', password: PASSWORD }); await boss.api('companyAdd'); expect(s.staff.firms()).toHaveLength(3); await boss.api('companyDiscard'); expect(s.staff.firms()).toHaveLength(2); expect(await code(boss.api('companyDiscard'))).toBe('locked')
  })
})
