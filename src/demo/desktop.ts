/** Aufrufe, die ein Netz, ein Gerät oder einen festen Ordner brauchen. Das kann nur das installierte Programm. */
export const DESKTOP_ONLY: ReadonlySet<string> = new Set([
  'mailTestSmtp', 'mailTestImap', 'mailSend', 'mailFetch',
  'shopConnect', 'shopLinkFile', 'shopSync', 'shopDeliver', 'shopSend',
  'cloudConnect', 'cloudRun', 'cloudRescue', 'cloudRelink', 'cloudOpen', 'cloudFind', 'cloudRestore',
  'cardFind', 'cardConnect', 'cardConnectSumUp', 'cardTest', 'tillSetup', 'tillFind', 'tillEpson', 'drawerOpen',
  'backupDir', 'showData', 'fintsOn', 'fintsConnect', 'fintsFetch', 'elsterOn',
])
/** Läuft im Hintergrund von selbst. Dafür erscheint kein Hinweis. */
export const SILENT: ReadonlySet<string> = new Set(['mailFetch', 'shopSync', 'shopDeliver'])
