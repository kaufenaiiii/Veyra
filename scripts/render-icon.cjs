// Zeichnet ein SVG-Symbol in mehreren Größen (PNG) und baut daraus eine .ico-Datei.
// Aufruf: node_modules\electron\dist\electron.exe scripts\render-icon.cjs <symbol.svg> <ziel-ordner>
// Ergebnis: icon.ico (16–256 px) und icon.png (512 px) im Ziel-Ordner.
const { app, BrowserWindow } = require('electron')
const fs = require('node:fs')
const path = require('node:path')

const [svgFile, outDir] = process.argv.slice(-2)
const SIZES = [16, 20, 24, 32, 40, 48, 64, 128, 256]

async function render(win, svg, size) {
  const url = 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64')
  const data = await win.webContents.executeJavaScript(`new Promise((ok, fail) => {
    const img = new Image()
    img.onload = () => {
      const c = document.createElement('canvas')
      c.width = c.height = ${size}
      const g = c.getContext('2d')
      g.imageSmoothingQuality = 'high'
      g.drawImage(img, 0, 0, ${size}, ${size})
      ok(c.toDataURL('image/png'))
    }
    img.onerror = () => fail('SVG nicht lesbar')
    img.src = ${JSON.stringify(url)}
  })`)
  return Buffer.from(data.split(',')[1], 'base64')
}

/** ICO mit PNG-Einträgen (Windows Vista und neuer) */
function ico(pngs) {
  const head = Buffer.alloc(6 + 16 * pngs.length)
  head.writeUInt16LE(0, 0)
  head.writeUInt16LE(1, 2)
  head.writeUInt16LE(pngs.length, 4)
  let offset = head.length
  pngs.forEach(({ size, png }, i) => {
    const e = 6 + 16 * i
    head.writeUInt8(size >= 256 ? 0 : size, e)
    head.writeUInt8(size >= 256 ? 0 : size, e + 1)
    head.writeUInt8(0, e + 2)
    head.writeUInt8(0, e + 3)
    head.writeUInt16LE(1, e + 4)
    head.writeUInt16LE(32, e + 6)
    head.writeUInt32LE(png.length, e + 8)
    head.writeUInt32LE(offset, e + 12)
    offset += png.length
  })
  return Buffer.concat([head, ...pngs.map((p) => p.png)])
}

app.whenReady().then(async () => {
  try {
    const svg = fs.readFileSync(svgFile, 'utf8')
    const win = new BrowserWindow({ show: false })
    await win.loadURL('data:text/html,<html><body></body></html>')
    const pngs = []
    for (const size of SIZES) pngs.push({ size, png: await render(win, svg, size) })
    fs.mkdirSync(outDir, { recursive: true })
    fs.writeFileSync(path.join(outDir, 'icon.ico'), ico(pngs))
    fs.writeFileSync(path.join(outDir, 'icon.png'), await render(win, svg, 512))
    console.log('fertig:', path.join(outDir, 'icon.ico'))
  } catch (err) {
    console.error(String(err))
    process.exitCode = 1
  }
  app.quit()
})
