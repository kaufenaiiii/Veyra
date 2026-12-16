// Sammelt die unveränderten Lizenztexte der ausgelieferten npm-Pakete.
// Benötigt npm ci. Führt keinen Netzwerkzugriff aus.
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const root = path.join(__dirname, '..')
const lock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'))
const bundled = new Set(['react', 'react-dom', 'scheduler', 'zustand', 'lucide-react', 'mediabunny'])
const target = path.join(root, 'resources/licenses/npm')
fs.mkdirSync(target, { recursive: true })
const records = []
for (const [location, info] of Object.entries(lock.packages)) {
  if (!location) continue
  const name = location.split('node_modules/').at(-1)
  if ((info.dev || info.devOptional) && !bundled.has(name)) continue
  const dir = path.join(root, location)
  const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'))
  if (pkg.version !== info.version) throw new Error('Versionskonflikt: ' + name)
  const prefix = pkg.name.replace(/[^a-zA-Z0-9._-]/g, '_') + '-' + pkg.version
  const notices = fs.readdirSync(dir).filter((file) => /^(licen[cs]e|copying|notice)([._-].*)?$/i.test(file) && fs.statSync(path.join(dir, file)).isFile())
  // Diese beiden npm-Pakete enthalten selbst keinen Lizenztext.
  if (!notices.length && ['onnxruntime-node', 'onnxruntime-common'].includes(pkg.name)) {
    notices.push(null)
  }
  if (!notices.length) throw new Error('Lizenztext fehlt: ' + name)
  const files = notices.map((notice) => {
    const source = notice ? path.join(dir, notice) : path.join(root, 'resources/licenses/onnxruntime-' + pkg.version + '-LICENSE.txt')
    const bytes = fs.readFileSync(source)
    const filename = prefix + '-' + (notice || 'LICENSE.txt')
    fs.writeFileSync(path.join(target, filename), bytes)
    return { file: 'npm/' + filename, sha256: crypto.createHash('sha256').update(bytes).digest('hex') }
  })
  records.push({
    name: pkg.name, version: pkg.version, license: pkg.license,
    delivery: bundled.has(pkg.name) ? 'renderer bundle' : 'node_modules in app.asar',
    lockPath: location, sourcePackage: info.resolved, integrity: info.integrity,
    licenseFiles: files
  })
}
records.sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version))
fs.writeFileSync(path.join(root, 'resources/licenses/npm-components.json'), JSON.stringify(records, null, 2) + '\n')
// Auch Entwicklungsabhängigkeiten aufführen, ohne sie als ausgeliefert auszugeben.
const all = Object.entries(lock.packages).filter(([location]) => location).map(([location, info]) => ({
  lockPath: location, version: info.version, license: info.license || null,
  development: !!info.dev, devOptional: !!info.devOptional,
  sourcePackage: info.resolved || null, integrity: info.integrity || null
}))
fs.mkdirSync(path.join(root, 'docs/third-party'), { recursive: true })
fs.writeFileSync(path.join(root, 'docs/third-party/npm-lock-inventory.json'), JSON.stringify(all, null, 2) + '\n')
console.log(records.length + ' npm-Komponenten mit Original-Lizenztexten erfasst.')
