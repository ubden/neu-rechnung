/** Zeichnet packaging/icon.svg in allen Größen, auch für den Microsoft Store: `npm run icon`. Läuft in Electron, weil Chromium das SVG darstellt. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { app, BrowserWindow } from 'electron'

app.disableHardwareAcceleration()
// Kein await auf oberster Ebene: Electron meldet "bereit" erst, wenn dieses Modul fertig geladen ist.
app.whenReady().then(draw).catch((e) => { console.error(e); app.exit(1) })

async function draw() {
  const svg = readFileSync('packaging/icon.svg', 'utf8'), win = new BrowserWindow({ show: false, webPreferences: { sandbox: true } })
  await win.loadURL('data:text/html,<body>')
  // Das Zeichen steht als Quadrat der Größe n in der Mitte einer Fläche von w × h.
  const png = async (n, w = n, h = n, ground = '') => Buffer.from((await win.webContents.executeJavaScript(`new Promise((ok) => { const i = new Image(); i.onload = () => { const c = document.createElement('canvas'); c.width = ${w}; c.height = ${h}; const g = c.getContext('2d'); if ('${ground}') { g.fillStyle = '${ground}'; g.fillRect(0, 0, ${w}, ${h}) } g.drawImage(i, ${Math.round((w - n) / 2)}, ${Math.round((h - n) / 2)}, ${n}, ${n}); ok(c.toDataURL('image/png')) }; i.src = 'data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}' })`)).split(',')[1], 'base64')
  const sizes = [16, 24, 32, 48, 64, 128, 256], images = await Promise.all(sizes.map((n) => png(n))), head = Buffer.alloc(6 + 16 * sizes.length)
  head.writeUInt16LE(1, 2); head.writeUInt16LE(sizes.length, 4)
  let at = head.length
  images.forEach((b, i) => { const o = 6 + 16 * i; head[o] = head[o + 1] = sizes[i] % 256; head.writeUInt16LE(1, o + 4); head.writeUInt16LE(32, o + 6); head.writeUInt32LE(b.length, o + 8); head.writeUInt32LE(at, o + 12); at += b.length })
  writeFileSync('packaging/icon.ico', Buffer.concat([head, ...images]))
  writeFileSync('packaging/icon.png', await png(1024))
  writeFileSync('resources/icon.png', await png(256))
  // Telefon-App. Android schneidet das dritte Bild rund aus und iOS füllt Durchsichtiges schwarz, darum stehen beide auf weißem Grund.
  mkdirSync('packaging/web', { recursive: true }); for (const n of [192, 512]) writeFileSync(`packaging/web/icon-${n}.png`, await png(n))
  writeFileSync('packaging/web/icon-rund-512.png', await png(300, 512, 512, '#fff')); writeFileSync('packaging/web/icon-180.png', await png(128, 180, 180, '#fff'))
  // Kacheln im Store-Paket. Windows sucht sich nach dem Dateinamen die passende Auflösung.
  const dir = 'packaging/store/assets'; mkdirSync(dir, { recursive: true })
  for (const [name, w, h, share] of [['StoreLogo', 50, 50, 1], ['Square44x44Logo', 44, 44, 1], ['Square71x71Logo', 71, 71, 0.7], ['Square150x150Logo', 150, 150, 0.6], ['Wide310x150Logo', 310, 150, 0.6], ['Square310x310Logo', 310, 310, 0.5]])
    for (const s of [100, 125, 150, 200, 400]) { const x = (v) => Math.round((v * s) / 100 + 1e-6); writeFileSync(`${dir}/${name}.scale-${s}.png`, await png(Math.round(x(h) * share), x(w), x(h))) }
  for (const n of [16, 24, 32, 48, 256]) for (const form of ['', '_altform-unplated', '_altform-lightunplated']) writeFileSync(`${dir}/Square44x44Logo.targetsize-${n}${form}.png`, await png(n))
  app.quit()
}
