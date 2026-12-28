import type { Lang } from '../ui/i18n/index.ts'

/** Texte, die es nur in der Demo gibt. Das installierte Programm kennt sie nicht. */
const T = {
  mode: ['Demo-Modus', 'Demo mode', 'Demo modu'],
  about: ['Live-Vorschau mit eingeschränkten Funktionen und erfundenen Daten. Nichts wird gesendet oder gespeichert.', 'Live preview with limited features and made-up data. Nothing is sent or stored.', 'Kısıtlı özelliklerle canlı gösterim, veriler uydurma. Hiçbir şey gönderilmez, saklanmaz.'],
  full: ['Die Vollversion ist völlig kostenlos.', 'The full version is completely free.', 'Tam sürüm tamamen ücretsizdir.'],
  careful: ['Hier wird nichts verbunden. Bitte keine echten Passwörter eingeben.', 'Nothing gets connected here. Please do not enter real passwords.', 'Burada hiçbir yere bağlanılmaz. Lütfen gerçek parola girmeyin.'],
  broken: ['Die Demo ist stehen geblieben. Bitte laden Sie die Seite neu.', 'The demo has stopped. Please reload the page.', 'Demo durdu. Lütfen sayfayı yenileyin.'],
  sample_bank: ['Beispiel-Kontoauszug einlesen', 'Import a sample statement', 'Örnek hesap özetini yükle'],
  sample_invoice: ['Beispielrechnung nehmen', 'Use a sample invoice', 'Örnek faturayı kullan'],
  get: ['Programm herunterladen', 'Download the program', 'Programı indir'],
  get_bar: ['Kostenlos laden', 'Free download', 'Ücretsiz indir'],
  later: ['Weiter ausprobieren', 'Keep trying the demo', 'Denemeye devam et'],
  only_t: ['Das kann das installierte Programm', 'The installed program does this', 'Bunu kurulan program yapar'],
  only_mail: ['E-Mails senden und abrufen', 'Sending and fetching e-mail', 'E-posta göndermek ve almak'],
  only_shop: ['Onlineshops verbinden', 'Connecting online shops', 'Online mağaza bağlamak'],
  only_cloud: ['In die Cloud oder einen Ordner sichern', 'Backing up to the cloud or a folder', 'Buluta ya da bir klasöre yedeklemek'],
  only_device: ['Kartengerät, TSE und Kassenlade verbinden', 'Connecting a card terminal, TSE and cash drawer', 'Kart cihazı, TSE ve para çekmecesi bağlamak'],
  only_other: ['Dieser Schritt', 'This step', 'Bu adım'],
  only_b: ['{x} geht nicht auf einer Webseite, nur im Programm auf Ihrem Computer. Es ist kostenlos und quelloffen, ohne Konto und ohne Abo.', '{x} does not work on a web page, only in the program on your computer. It is free and open source, with no account and no subscription.', '{x} bir web sayfasında çalışmaz, yalnızca bilgisayarınızdaki programda çalışır. Program ücretsiz ve açık kaynaklıdır, hesap ya da abonelik istemez.'],
  imprint: ['Impressum', 'Legal notice', 'Künye'], privacy: ['Datenschutz', 'Privacy', 'Gizlilik'],
  loading: ['Die Demo wird geladen …', 'Loading the demo …', 'Demo yükleniyor …'],
  failed: ['Die Demo startet in diesem Browser nicht. Bitte nehmen Sie eine aktuelle Version von Chrome, Edge, Firefox oder Safari, oder laden Sie das Programm herunter.', 'The demo does not start in this browser. Please use a current version of Chrome, Edge, Firefox or Safari, or download the program.', 'Demo bu tarayıcıda açılmıyor. Lütfen Chrome, Edge, Firefox ya da Safari’nin güncel sürümünü kullanın ya da programı indirin.'],
} as const
export type DemoText = keyof typeof T
export const say = (lang: Lang, k: DemoText, x = ''): string => T[k][lang === 'de' ? 0 : lang === 'en' ? 1 : 2].replace('{x}', x)

/** Kurze Meldung für Aufrufe, die nur das installierte Programm kann. Wird den Texten der Oberfläche beigelegt. */
export const TOAST = { de: 'Das kann nur das installierte Programm.', en: 'Only the installed program can do this.', tr: 'Bunu yalnızca kurulan program yapar.' }
/** Welcher Satz zu welchem Aufruf gehört */
export const topic = (call: string): DemoText => (/^mail/.test(call) ? 'only_mail' : /^shop/.test(call) ? 'only_shop' : /^(cloud|backupDir)/.test(call) ? 'only_cloud' : /^(card|till|drawer)/.test(call) ? 'only_device' : 'only_other')
/** Impressum und Datenschutzerklärung des Anbieters. Ohne Adresse erscheint kein Verweis. */
export const LEGAL = { imprint: 'https://www.ubden.com/contact?lang=de', privacy: 'https://www.ubden.com/privacy-notice?lang=de' }
