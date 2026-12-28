/** Wer auf dem Server was darf. Am eigenen Rechner gibt es nur eine Person, dort gilt das alles nicht. */
import type { Api } from './api.ts'

export const RIGHTS = ['docs', 'write', 'final', 'pay', 'books', 'book', 'close', 'export', 'inbox', 'receipts', 'goods', 'time', 'times', 'measure', 'shops', 'settings', 'backup', 'users'] as const
export type Right = (typeof RIGHTS)[number]

/** Mitgelieferte Rollen. Eigene Rollen kommen auf dem Server dazu. */
export const ROLES = {
  owner: RIGHTS,
  books: ['docs', 'write', 'final', 'pay', 'books', 'book', 'close', 'export', 'inbox', 'receipts', 'goods', 'time', 'times', 'measure', 'shops'],
  office: ['docs', 'write', 'final', 'inbox', 'receipts', 'goods', 'time', 'times', 'measure', 'shops'],
  staff: ['time', 'measure', 'receipts'],
  advisor: ['docs', 'books', 'export'],
  auditor: ['docs', 'books', 'export'],
} as const satisfies Record<string, readonly Right[]>
export type RoleId = keyof typeof ROLES
export const isRole = (r: string): r is RoleId => Object.hasOwn(ROLES, r)
/** Was ein Recht voraussetzt. Wer Rechnungen schreibt, muss sie auch sehen. Wer Kontoumsätze zuordnet, bucht dabei auch Ausgaben. */
export const IMPLIES: Partial<Record<Right, readonly Right[]>> = { write: ['docs'], final: ['docs', 'write'], pay: ['docs', 'book'], book: ['books'], close: ['books'], times: ['time'], shops: ['docs'], inbox: ['receipts'] }
export function complete(list: readonly Right[]): Right[] {
  const all = new Set<Right>(), add = (r: Right) => { if (all.has(r)) return; all.add(r); IMPLIES[r]?.forEach(add) }
  list.forEach(add); return RIGHTS.filter((r) => all.has(r))
}

/**
 * Was ein Aufruf verlangt. `any`: jede angemeldete Person. `desktop`: nur im installierten Programm, etwa Geräte an diesem Rechner. Eine Liste: eines davon genügt.
 * `times/time`: Mit dem ersten Recht gilt der Aufruf für alles, mit dem zweiten nur für das Eigene. Dafür muss es in `src/server/scope.ts` eine eigene Fassung geben.
 * `shops+final`: Beide Rechte sind nötig. `docs|goods`: Eines genügt.
 */
export type Need = 'any' | 'desktop' | Right | `${Right}/${Right}` | `${Right}+${Right}` | `${Right}+${Right}/${Right}` | `${Right}|${Right}/${Right}` | readonly Right[]
/** Ein neuer Aufruf ohne Eintrag lässt sich nicht übersetzen. */
export const NEEDS = {
  state: 'any', meta: 'any', legal: 'any', openExternal: 'any', validate: 'any', printers: 'any', companyAdd: 'any', companySelect: 'any', companyDiscard: 'any',
  update: 'any', updateCheck: 'desktop', updateLoad: 'desktop', updateAuto: 'desktop', updateInstall: 'desktop', showData: 'desktop', backupDir: 'desktop',
  companySave: 'settings', prefsSave: 'settings', numberPeek: 'docs', numberSet: 'settings',
  contacts: 'docs/time', contactSave: 'write', contactArchive: 'write', contactUse: 'write', contactDelete: 'write',
  products: 'docs|goods/time', productSave: 'goods', productArchive: 'goods', csvRead: 'write', csvImport: 'write',
  templates: 'docs', templateSave: 'settings', templateDelete: 'settings', templateExport: 'settings', templateImport: 'settings',

  docs: 'docs', doc: 'docs', docNew: 'write', docSave: 'write', docReady: 'write', docDelete: 'write', docCheck: 'docs', docPreview: 'docs', docFinalize: 'final', docFollowUp: 'write', docVoid: 'final', docDeliveries: 'docs',
  extras: 'docs', noteSave: 'write', fileAdd: 'write', fileSend: 'write', fileDelete: 'write', extraSave: 'docs', docPartials: 'docs', docNumberPreview: 'docs', artifactBytes: 'docs', artifactSave: 'docs', docPrint: 'docs', docSheets: 'docs', docAccount: 'docs',
  paymentAdd: 'pay', paymentVoid: 'pay', dunnings: 'docs', dunningPreview: 'pay', dunningCreate: 'pay', dunningBytes: 'docs', dunningSave: 'docs',
  recurring: 'docs', recurringSave: 'write', recurringDelete: 'write', recurringRun: 'write',

  incoming: ['inbox', 'books'], incomingGet: ['inbox', 'books'], incomingBytes: ['inbox', 'books'], incomingSave: ['inbox', 'books'], incomingStatus: 'inbox', incomingImport: ['inbox', 'receipts'], incomingPick: ['inbox', 'receipts'],
  accountSave: 'settings', accountMain: 'settings', accountDrop: 'settings', accountBack: 'settings',
  cash: ['books', 'pay'], cashStart: 'pay', cashPay: 'pay', cashMove: 'pay', cashUndo: 'pay', cashCount: 'pay', cashSave: ['books', 'pay'],
  bank: ['books', 'pay'], bankChoices: ['books', 'pay'], bankImport: 'pay', bankAssign: 'pay', bankAccept: 'pay', bankRelease: 'pay', bankUndo: 'pay',
  fints: ['books', 'pay', 'settings'], fintsFetch: 'pay', fintsAnswer: ['pay', 'settings'], fintsStop: ['pay', 'settings'], fintsDaily: 'pay', fintsOn: 'settings', fintsNumber: 'settings', fintsConnect: 'settings', fintsAccount: 'settings', fintsForget: 'settings', fintsOff: 'settings',
  entries: 'books', entry: 'books', entryFile: 'books', entryFileSave: 'books', suppliers: 'books', entrySave: 'book', entryVoid: 'book', entryFileVoid: 'book', entryKnown: 'book', entryGaps: 'book', entryFrom: 'book', entryWaiting: 'books', entryBook: 'book',
  profit: 'books', profitExport: 'books', vat: 'books', vatExport: 'books', vatRule: 'book', vatSpecial: 'book', vatOwn: 'book', vatOwnDrop: 'book', vatFile: 'close', vatUnfile: 'close',
  elster: 'settings', elsterOn: 'settings', elsterMaker: 'settings', elsterFolder: 'settings', elsterCert: 'settings', elsterTest: 'settings', elsterAgree: 'close', elsterCheck: 'close', elsterSend: 'close', elsterAnswer: 'close', elsterPdf: 'books', oss: 'books', ossSave: 'books',
  mail: ['settings', 'write'], mailSave: 'settings', mailTestSmtp: 'settings', mailTestImap: 'settings', mailDraft: 'write', mailSend: 'write', mailFetch: 'inbox',
  datevExport: 'export', archiveExport: 'export',

  labelDesigns: 'goods', labelDesignSave: 'goods', labelDesignDelete: 'goods', labelPreview: 'goods', labelSave: 'goods', labelPrint: 'goods',
  stock: ['goods', 'books'], stockMoves: ['goods', 'books'], stockExport: ['goods', 'books'], stockBook: 'goods', stockCount: 'goods', stockUndo: 'goods', stockTrack: 'goods', stockArrivals: 'goods', stockArrive: 'goods',
  saleTotals: 'final', sell: 'final', salePaid: 'final', saleCancel: 'final', saleReturn: 'final', saleLines: 'final', saleDay: 'final', saleQr: 'final', saleTop: 'final',

  times: 'times/time', timeSave: 'times/time', timeDelete: 'times/time', timerStart: 'times/time', timerStop: 'times/time', timerEdit: 'times/time',
  timeOpen: 'times', timePreview: 'times', timeBill: 'times+write', timeSheetSave: 'times', timeSheetPrint: 'times', timesExport: 'times',
  measures: 'measure+docs/measure', measureNew: 'measure+docs/measure', measure: 'measure+docs/measure', measureSave: 'measure+docs/measure', measureDelete: 'measure', measurePreview: 'measure+docs/measure', measureSheetSave: 'measure', measureSheetPrint: 'measure', measureBillInfo: 'write', measureBill: 'write',

  tillState: 'desktop', tillRows: 'desktop', tillClosings: 'desktop', tillNotice: 'desktop', tillSetup: 'desktop', tillFind: 'desktop', tillEpson: 'desktop', tillPins: 'desktop', tillPinsDone: 'desktop', tillUnblock: 'desktop', tillPinsPrint: 'desktop', tillPinsSave: 'desktop', tillRetry: 'desktop', tillRetire: 'desktop',
  tillStart: 'desktop', tillClear: 'desktop', tillMove: 'desktop', tillUndo: 'desktop', tillSettle: 'desktop', drawerOpen: 'desktop', tillClose: 'desktop', tillClosingSave: 'desktop', tillClosingPrint: 'desktop', tillSlipSave: 'desktop', tillSlipPrint: 'desktop', tillExport: 'desktop',
  cardDevice: 'desktop', cardFind: 'desktop', cardConnect: 'desktop', cardConnectSumUp: 'desktop', cardSet: 'desktop', cardOff: 'desktop', cardTest: 'desktop', cardClose: 'desktop', cardStart: 'desktop', cardOp: 'desktop', cardPending: 'desktop', cardStop: 'desktop', cardCheck: 'desktop', cardAnswer: 'desktop', cardSlipPrint: 'desktop',

  shops: 'shops', shopRows: 'shops', shopView: 'shops', shopProducts: 'shops+goods', shopConnect: 'settings', shopSet: 'settings', shopOff: 'settings', shopLinkFile: 'settings',
  shopSync: 'shops', shopDeliver: 'shops', shopBill: 'shops+final', shopDraft: 'shops', shopSkip: 'shops', shopSend: 'shops', shopSent: 'shops', shopSettled: 'shops', shopRefund: 'shops+final', shopRefundDraft: 'shops', shopRefundSkip: 'shops', shopFile: 'shops',

  dashboard: 'docs', verify: ['books', 'export'], records: ['books', 'export'], guardOk: 'settings', monthInfo: 'books', monthClose: 'close',
  procedurePreview: 'settings', procedureSave: 'settings', procedureBytes: ['books', 'settings'], procedureFile: ['books', 'settings'],
  backup: 'backup', restore: 'backup', moveOut: 'backup', moveBack: 'backup', cloud: 'backup', cloudConnect: 'backup', cloudRun: 'backup', cloudOff: 'backup', cloudRescue: 'backup', cloudRelink: 'backup', cloudOpen: 'backup', cloudFind: 'backup', cloudRestore: 'backup',
} as const satisfies Record<keyof Api, Need>
/** Aufrufe, die es auch nur für das Eigene gibt */
export type OwnCall = { [K in keyof typeof NEEDS]: (typeof NEEDS)[K] extends `${string}/${string}` ? K : never }[keyof typeof NEEDS]

/** `all`: ohne Einschränkung, `own`: nur für das Eigene, `null`: nicht erlaubt */
export function allowed(call: keyof Api, has: ReadonlySet<Right>): 'all' | 'own' | null {
  const need: Need = NEEDS[call]
  if (need === 'any') return 'all'
  if (need === 'desktop') return null
  if (typeof need !== 'string') return need.some((r) => has.has(r)) ? 'all' : null
  const [full, own] = need.split('/'), may = (x: string) => x.split('|').some((o) => o.split('+').every((r) => has.has(r as Right)))
  return may(full) ? 'all' : own && may(own) ? 'own' : null
}

/** Was eine Betriebsprüfung aufrufen darf, immer nur für ihre Jahre. Alles andere ist für sie gesperrt, auch neue Aufrufe. */
export const AUDITS = [
  'contacts', 'products', 'docs', 'doc', 'artifactBytes', 'artifactSave', 'docPrint', 'dunnings', 'dunningBytes', 'dunningSave', 'entries', 'entry', 'entryFile', 'entryFileSave', 'entryWaiting', 'suppliers',
  'incoming', 'incomingGet', 'incomingBytes', 'incomingSave', 'cash', 'cashSave', 'bank', 'profit', 'profitExport', 'vat', 'vatExport', 'elsterPdf', 'datevExport', 'archiveExport', 'records', 'verify', 'procedureBytes', 'procedureFile',
] as const satisfies readonly (keyof Api)[]
export type AuditCall = (typeof AUDITS)[number]
/** Darf diese Person das aufrufen? Oberfläche und Server fragen hier dasselbe. */
export function granted(call: keyof Api, me: Pick<Me, 'rights' | 'years'>): 'all' | 'own' | null {
  const how = allowed(call, new Set(me.rights))
  return me.years && NEEDS[call] !== 'any' && !(AUDITS as readonly string[]).includes(call) ? null : how
}

/** Die angemeldete Person, wie die Oberfläche sie kennt. Fehlt sie, läuft das Programm auf dem eigenen Rechner. */
export interface Me {
  id: string; name: string; login: string; role: string; rights: Right[]
  /** Verwaltet die ganze Installation: Firmen und alle Zugänge */ admin: boolean
  /** Nur diese Jahre, bei einer Betriebsprüfung */ years?: number[]; /** Zugang endet nach diesem Tag */ until?: string
}
