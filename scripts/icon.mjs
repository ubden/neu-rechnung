/** Zeichnet packaging/icon.svg in allen Größen: `npm run icon`. Läuft in Electron, weil Chromium das SVG darstellt. */
import { readFileSync, writeFileSync } from 'node:fs'
import { app, BrowserWindow } from 'electron'

app.disableHardwareAcceleration()
// Kein await auf oberster Ebene: Electron meldet "bereit" erst, wenn dieses Modul fertig geladen ist.
app.whenReady().then(draw).catch((e) => { console.error(e); app.exit(1) })

async function draw() {
  const svg = readFileSync('packaging/icon.svg', 'utf8'), win = new BrowserWindow({ show: false, webPreferences: { sandbox: true } })
  await win.loadURL('data:text/html,<body>')
  const png = async (n) => Buffer.from((await win.webContents.executeJavaScript(`new Promise((ok) => { const i = new Image(); i.onload = () => { const c = document.createElement('canvas'); c.width = c.height = ${n}; c.getContext('2d').drawImage(i, 0, 0, ${n}, ${n}); ok(c.toDataURL('image/png')) }; i.src = 'data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}' })`)).split(',')[1], 'base64')
  const sizes = [16, 24, 32, 48, 64, 128, 256], images = await Promise.all(sizes.map(png)), head = Buffer.alloc(6 + 16 * sizes.length)
  head.writeUInt16LE(1, 2); head.writeUInt16LE(sizes.length, 4)
  let at = head.length
  images.forEach((b, i) => { const o = 6 + 16 * i; head[o] = head[o + 1] = sizes[i] % 256; head.writeUInt16LE(1, o + 4); head.writeUInt16LE(32, o + 6); head.writeUInt32LE(b.length, o + 8); head.writeUInt32LE(at, o + 12); at += b.length })
  writeFileSync('packaging/icon.ico', Buffer.concat([head, ...images]))
  writeFileSync('packaging/icon.png', await png(1024))
  writeFileSync('resources/icon.png', await png(256))
  app.quit()
}
