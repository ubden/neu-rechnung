/** Zeichnet den Vergleich aus den README-Dateien als Bild, hell und dunkel, in drei Sprachen: npx electron scripts/compare-picture.cjs
 *  Ändert sich eine Angabe, gehört sie hier und in die Tabelle darunter. Es zählen nur Angaben der Anbieter auf ihren eigenen Seiten. */
const { app, BrowserWindow } = require('electron'), { readFileSync, writeFileSync } = require('node:fs'), { join } = require('node:path')
const ROOT = join(__dirname, '..'), OUT = process.argv.find((x) => x.startsWith('--out='))?.slice(6) ?? join(ROOT, 'docs/images')
const y = (t = '') => ['yes', t], p = (t = '') => ['part', t], n = (t = '') => ['no', t], o = () => ['open', ''], v = (big, t = '') => ['text', t, big]
const NAMES = ['Neu-Rechnung', 'Fakturama', 'Rechly Desktop', 'Lexware Office', 'sevdesk']
const TEXT = {
  de: { kind: ['Rechner oder Server', 'Rechner', 'Rechner', 'Cloud', 'Cloud'], legend: ['ja', 'teilweise oder mit Bedingung', 'nein', 'keine Angabe'], note: '¹ noch nicht mit echten Geräten, Shops oder echter Übertragung geprüft', rows: [
    ['Preis pro Monat', v('0 €'), v('0 €'), v('0 €'), v('ab 12,90 €', 'mit E-Rechnungen'), v('ab 8,90 €', '3 Rechnungen frei')],
    ['Quelloffen', y(), y(), y(), n(), n()],
    ['Daten liegen bei Ihnen', y(), y(), y(), n('beim Anbieter'), n('beim Anbieter')],
    ['Läuft ohne Zusatzprogramm', y(), n('LibreOffice'), y(), y(), y()],
    ['XRechnung und ZUGFeRD', y(), y(), y(), y(), y()],
    ['Mahnungen', y('drei Stufen'), y(), p('Übersicht'), y(), y('Tarif Buchhaltung')],
    ['Onlineshops', y('6 Systeme ¹'), y('Connectoren'), o(), p('über Partner'), p('über Partner')],
    ['Kasse mit TSE', y('Epson, fiskaly ¹'), o(), o(), o(), o()],
    ['Kassenbuch', y(), o(), o(), y('ab Tarif L'), y('Tarif Buchhaltung')],
    ['Bankumsätze', y('Datei, FinTS ¹'), o(), o(), y('online'), y('Tarif Buchhaltung')],
    ['Umsatzsteuer-Voranmeldung', p('Datei, direkt ¹'), p('Partner-Software'), o(), y('ab Tarif L'), y('Tarif Buchhaltung')],
    ['Auf dem Handy', p('eigener Server ¹'), o(), p('Web-Version'), y('App'), y('App')]] },
  en: { kind: ['computer or server', 'computer', 'computer', 'cloud', 'cloud'], legend: ['yes', 'partly or with a condition', 'no', 'not stated'], note: '¹ not yet tested with real devices, shops or a real submission', rows: [
    ['Price per month', v('€0'), v('€0'), v('€0'), v('from €12.90', 'with e-invoices'), v('from €8.90', '3 invoices free')],
    ['Open source', y(), y(), y(), n(), n()],
    ['Your data stays with you', y(), y(), y(), n('with the vendor'), n('with the vendor')],
    ['No extra program needed', y(), n('LibreOffice'), y(), y(), y()],
    ['XRechnung and ZUGFeRD', y(), y(), y(), y(), y()],
    ['Payment reminders', y('three levels'), y(), p('overview'), y(), y('plan Buchhaltung')],
    ['Online shops', y('6 systems ¹'), y('connectors'), o(), p('through partners'), p('through partners')],
    ['Cash register with TSE', y('Epson, fiskaly ¹'), o(), o(), o(), o()],
    ['Cash book', y(), o(), o(), y('from plan L'), y('plan Buchhaltung')],
    ['Bank transactions', y('file, FinTS ¹'), o(), o(), y('online'), y('plan Buchhaltung')],
    ['Advance VAT return', p('file, direct ¹'), p('partner software'), o(), y('from plan L'), y('plan Buchhaltung')],
    ['On your phone', p('own server ¹'), o(), p('web version'), y('app'), y('app')]] },
  tr: { kind: ['bilgisayar veya sunucu', 'bilgisayar', 'bilgisayar', 'bulut', 'bulut'], legend: ['var', 'kısmen veya koşullu', 'yok', 'belirtilmemiş'], note: '¹ henüz gerçek cihaz, mağaza veya gerçek gönderimle denenmedi', rows: [
    ['Aylık fiyat', v('0 €'), v('0 €'), v('0 €'), v('12,90 €’dan', 'e-fatura ile'), v('8,90 €’dan', '3 fatura ücretsiz')],
    ['Açık kaynak', y(), y(), y(), n(), n()],
    ['Veriler sizde kalır', y(), y(), y(), n('sağlayıcıda'), n('sağlayıcıda')],
    ['Ek program gerekmez', y(), n('LibreOffice'), y(), y(), y()],
    ['XRechnung ve ZUGFeRD', y(), y(), y(), y(), y()],
    ['Ödeme ihtarı', y('üç aşama'), y(), p('liste'), y(), y('Buchhaltung paketi')],
    ['Online mağazalar', y('6 sistem ¹'), y('bağlayıcılar'), o(), p('iş ortağıyla'), p('iş ortağıyla')],
    ['TSE’li kasa', y('Epson, fiskaly ¹'), o(), o(), o(), o()],
    ['Kasa defteri', y(), o(), o(), y('L paketi'), y('Buchhaltung paketi')],
    ['Banka hareketleri', y('dosya, FinTS ¹'), o(), o(), y('çevrimiçi'), y('Buchhaltung paketi')],
    ['KDV ön beyanı', p('dosya, doğrudan ¹'), p('ortak yazılım'), o(), y('L paketi'), y('Buchhaltung paketi')],
    ['Telefonda', p('kendi sunucunuz ¹'), o(), p('web sürümü'), y('uygulama'), y('uygulama')]] },
}
const THEME = {
  hell: { bg: '#ffffff', ink: '#14201b', soft: '#56645d', line: '#dde4e0', edge: '#cfd8d3', yes: '#0b6e4f', yesInk: '#ffffff', no: '#7d8a83', us: '#0b6e4f', usLine: '#2a8265', usSoft: '#cfe8dd' },
  dunkel: { bg: '#121816', ink: '#e8eeeb', soft: '#a3b2ab', line: '#28332e', edge: '#33403a', yes: '#45b88e', yesInk: '#06231a', no: '#7f8f87', us: '#0b6e4f', usLine: '#2a8265', usSoft: '#cfe8dd' },
}
const icon = (k, c, ink) => k === 'yes' ? `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="11" fill="${c}"/><path d="M7 12.4l3.4 3.4L17 9" fill="none" stroke="${ink}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`
  : k === 'part' ? `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9.8" fill="none" stroke="${c}" stroke-width="2.4"/><path d="M12 2.2a9.8 9.8 0 0 0 0 19.6Z" fill="${c}"/></svg>`
    : k === 'no' ? `<svg viewBox="0 0 24 24"><path d="M6.5 6.5l11 11M17.5 6.5l-11 11" stroke="${c}" stroke-width="2.4" stroke-linecap="round"/></svg>` : `<svg viewBox="0 0 24 24"><path d="M7 12h10" stroke="${c}" stroke-width="2.4" stroke-linecap="round"/></svg>`
const font = (w) => readFileSync(join(ROOT, `resources/fonts/inter/${w}.ttf`)).toString('base64')
function page(lang, theme) {
  const t = TEXT[lang], c = THEME[theme], logo = readFileSync(join(ROOT, 'packaging/icon.svg'), 'utf8')
  const cell = ([k, text, big], us) => `<td${us ? ' class="us"' : ''}><div>${big ? `<b>${big}</b>` : icon(k, k === 'no' || k === 'open' ? c.no : us ? '#ffffff' : c.yes, us ? c.us : c.yesInk)}${text ? `<small>${text}</small>` : ''}</div></td>`
  return `<!doctype html><html lang="${lang}"><meta charset="utf-8"><style>
@font-face{font-family:I;font-weight:400;src:url(data:font/ttf;base64,${font('Regular')})}@font-face{font-family:I;font-weight:700;src:url(data:font/ttf;base64,${font('Bold')})}
*{box-sizing:border-box;margin:0}html,body{background:transparent}body{width:1000px;font:400 15px/1.3 I;color:${c.ink};padding:14px 0 0}
.box{position:relative;background:${c.bg};border:1px solid ${c.edge};border-radius:16px;padding:0 0 14px}
.pillar{position:absolute;left:222px;top:-15px;bottom:-1px;width:166px;background:${c.us};border-radius:16px 16px 0 0}
table{position:relative;width:998px;table-layout:fixed;border-collapse:collapse}th,td{padding:0 8px;text-align:center;font-weight:400}
thead th{height:92px;vertical-align:middle}thead b{display:block;font-size:17px;letter-spacing:-.01em}thead small{font-size:13px;color:${c.soft}}
.us,.us small,thead .us small{color:#fff}thead .us small{color:${c.usSoft}}thead .us svg{display:block;width:34px;height:34px;margin:-8px auto 6px;background:#fff;border-radius:9px;padding:4px}
tbody th{text-align:left;padding-left:22px;font-weight:700;font-size:15px;line-height:1.25}tbody tr>*{height:54px;border-top:1px solid ${c.line}}tbody .us{border-color:${c.usLine}}
td div{display:flex;flex-direction:column;align-items:center;gap:3px}td svg{width:21px;height:21px;display:block}td b{font-size:17px;letter-spacing:-.01em}td.us b{font-size:24px;line-height:1.1}td small{font-size:13px;line-height:1.2;color:${c.soft};white-space:nowrap}
.foot{position:relative;display:flex;gap:18px;align-items:center;padding:14px 22px 0;margin-top:0;border-top:1px solid ${c.line};background:${c.bg};border-radius:0 0 16px 16px;font-size:13px;color:${c.soft}}.foot span{display:flex;gap:6px;align-items:center;white-space:nowrap}.foot svg{width:15px;height:15px}.foot i{font-style:normal;margin-left:auto}
.pillar{bottom:43px}</style><body><div class="box"><div class="pillar"></div><table><colgroup><col style="width:222px"><col style="width:166px"><col><col><col><col></colgroup>
<thead><tr><th></th>${NAMES.map((x, i) => `<th${i ? '' : ' class="us"'}>${i ? '' : logo}<b>${x}</b><small>${t.kind[i]}</small></th>`).join('')}</tr></thead>
<tbody>${t.rows.map(([h, ...r]) => `<tr><th>${h}</th>${r.map((x, i) => cell(x, !i)).join('')}</tr>`).join('')}</tbody></table>
<div class="foot">${['yes', 'part', 'no', 'open'].map((k, i) => `<span>${icon(k, i > 1 ? c.no : c.yes, c.yesInk)}${t.legend[i]}</span>`).join('')}<i>${t.note}</i></div></div></body></html>`
}
app.whenReady().then(async () => {
  const w = new BrowserWindow({ width: 1000, height: 900, show: false, transparent: true, frame: false, webPreferences: { offscreen: true } }), cdp = w.webContents.debugger; cdp.attach('1.3')
  for (const lang of Object.keys(TEXT)) for (const theme of Object.keys(THEME)) {
    await w.loadURL('about:blank'); await w.webContents.executeJavaScript(`document.open();document.write(${JSON.stringify(page(lang, theme))});document.close();document.fonts.ready.then(()=>1)`)
    const height = await w.webContents.executeJavaScript('Math.ceil(document.querySelector(".box").getBoundingClientRect().bottom)'), wide = await w.webContents.executeJavaScript('[...document.querySelectorAll("small,b,th,.foot")].filter(x=>x.scrollWidth>x.clientWidth+1&&x.clientWidth).map(x=>x.textContent)')
    if (wide.length) console.log(lang, 'zu breit:', wide.join(' | '))
    await cdp.sendCommand('Emulation.setDeviceMetricsOverride', { width: 1000, height, deviceScaleFactor: 2, mobile: false }); await cdp.sendCommand('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } })
    await new Promise((r) => setTimeout(r, 250)); const shot = await cdp.sendCommand('Page.captureScreenshot', { format: 'png' }), file = `${lang}-vergleich${theme === 'hell' ? '' : '-dunkel'}.png`
    writeFileSync(join(OUT, file), Buffer.from(shot.data, 'base64')); console.log(file, height)
  }
  app.quit()
}).catch((e) => { console.error(e); app.exit(1) })
