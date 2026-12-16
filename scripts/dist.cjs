// Setup und Version ohne Installation bauen (npm.cmd run dist) – mit Update-Info:
// 1. prüfen, ob alles Mitzuliefernde da ist, 2. mit einer neuen Bau-Nummer bauen (das Programm kennt so
// seine eigene), 3. packen, 4. release\veyra-update.json schreiben → ein installiertes, älteres Veyra
// zeigt danach den Knopf „Update“ (src/main/update.ts).
// Öffentlicher Build (npm.cmd run dist:public): ohne lokalen Update-Ordner und ohne Update-Info.
const { execSync } = require('node:child_process')
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')
const publicBuild = process.argv.includes('--public')
const run = (cmd, env = {}) => execSync(cmd, { cwd: root, stdio: 'inherit', env: { ...process.env, ...env } })

run('node scripts/check-bundle.cjs')
run('node scripts/collect-licenses.cjs')
run('node scripts/check-licenses.cjs')
// alte Update-Info weg, solange gebaut wird (das Setup wird gleich überschrieben)
fs.rmSync(path.join(root, 'release', 'veyra-update.json'), { force: true })
const buildId = Date.now()
run('npx electron-vite build', publicBuild ? { VEYRA_PUBLIC_BUILD: '1' } : { VEYRA_BUILD_ID: String(buildId) })
// Kein privater Pfad im öffentlichen Programm
if (publicBuild) {
  const forms = [root, root.replace(/\\/g, '\\\\'), root.replace(/\\/g, '/')]
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]))
  const hits = walk(path.join(root, 'out')).filter((f) => {
    const text = fs.readFileSync(f, 'latin1')
    return forms.some((x) => text.includes(x))
  })
  if (hits.length) {
    console.error('Öffentlicher Build enthält den lokalen Projektpfad – Abbruch:\n  ' + hits.join('\n  '))
    process.exit(1)
  }
}
run('npx electron-builder --win')
if (publicBuild) {
  console.log('Öffentlicher Build fertig (ohne Update-Info).')
  process.exit(0)
}

const { version, productName } = require(path.join(root, 'package.json'))
const file = `${productName}-Setup-${version}.exe`
const setup = path.join(root, 'release', file)
if (!fs.existsSync(setup)) {
  console.error(`Setup nicht gefunden: ${setup}`)
  process.exit(1)
}
const sha512 = crypto.createHash('sha512').update(fs.readFileSync(setup)).digest('hex')
const info = { version, buildId, file, sha512, size: fs.statSync(setup).size }
// erst schreiben, wenn alles fertig ist – vorher sieht ein installiertes Veyra kein halbes Update
const target = path.join(root, 'release', 'veyra-update.json')
fs.writeFileSync(target + '.tmp', JSON.stringify(info, null, 2))
fs.renameSync(target + '.tmp', target)
console.log(`Update-Info geschrieben: ${file} (Version ${version}, Bau ${buildId})`)
