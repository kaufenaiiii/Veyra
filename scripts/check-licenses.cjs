// Prüft vorhandene Nachweise. Das ist keine juristische Freigabe eines Releases.
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { execFileSync } = require('node:child_process')
const root = path.join(__dirname, '..')
const licenses = path.join(root, 'resources/licenses')
const lock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'))
const hash = (bytes, algorithm = 'sha256') => crypto.createHash(algorithm).update(bytes).digest('hex')
for (const name of ['LICENSE', 'LICENSE-DIRECTML-EXCEPTION.txt']) {
  if (!fs.readFileSync(path.join(root, name), 'utf8').trim()) throw new Error(name + ' fehlt')
}
const originalDocs = JSON.parse(fs.readFileSync(path.join(licenses, 'original-documents.json'), 'utf8'))
for (const doc of originalDocs) {
  if (hash(fs.readFileSync(path.join(licenses, doc.file))) !== doc.sha256) throw new Error('Originaltext verändert: ' + doc.file)
}
const components = JSON.parse(fs.readFileSync(path.join(licenses, 'npm-components.json'), 'utf8'))
for (const component of components) {
  if (lock.packages[component.lockPath]?.version !== component.version) throw new Error('Veralteter Nachweis: ' + component.name)
  for (const file of component.licenseFiles) {
    if (hash(fs.readFileSync(path.join(licenses, file.file))) !== file.sha256) throw new Error('Lizenztext verändert: ' + file.file)
  }
}
const media = lock.packages['node_modules/mediabunny']
const archive = path.join(licenses, 'sources', 'mediabunny-' + media.version + '.tgz')
const bytes = fs.readFileSync(archive)
if ('sha512-' + crypto.createHash('sha512').update(bytes).digest('base64') !== media.integrity) throw new Error('Mediabunny-Quellpaket passt nicht zur Sperrdatei')
const entries = execFileSync('tar', ['-tzf', archive], { encoding: 'utf8' }).split(/\r?\n/)
if (!entries.includes('package/src/index.ts') || !entries.includes('package/LICENSE')) throw new Error('Mediabunny-Quellen unvollständig')
const fonts = path.join(root, 'src/renderer/src/assets/fonts')
for (const folder of fs.readdirSync(fonts)) {
  const dir = path.join(fonts, folder)
  if (fs.statSync(dir).isDirectory() && fs.readdirSync(dir).some((f) => /\.(ttf|otf)$/i.test(f)) && !fs.existsSync(path.join(dir, 'OFL.txt'))) throw new Error('Schriftlizenz fehlt: ' + folder)
}
console.log(components.length + ' npm-Lizenznachweise, ' + originalDocs.length + ' Originaldokumente, Mediabunny-Quellarchiv und Schriftlizenzen geprüft.')
// FFmpeg: Lizenztexte und Bauinfo müssen unverändert zum Build passen (Prüfsummen aus dem Build selbst)
const ffmpegDir = path.join(licenses, 'ffmpeg')
let ffmpegFiles = 0
for (const line of fs.readFileSync(path.join(ffmpegDir, 'SHA256SUMS.txt'), 'utf8').split(/\r?\n/).filter(Boolean)) {
  const [sum, rel] = line.split(/\s+\*?/)
  if (/^\.\/ff(mpeg|probe)\.exe$/.test(rel)) continue
  if (hash(fs.readFileSync(path.join(ffmpegDir, rel))) !== sum) throw new Error('FFmpeg-Nachweis verändert: ' + rel)
  ffmpegFiles++
}
for (const required of ['BUILDINFO.txt', 'licenses/FFmpeg-COPYING.GPLv2', 'licenses/x264-COPYING', 'licenses/libgcc-COPYING.RUNTIME']) {
  if (!fs.existsSync(path.join(ffmpegDir, required))) throw new Error('FFmpeg-Nachweis fehlt: ' + required)
}
console.log(ffmpegFiles + ' FFmpeg-Lizenz- und Baudateien geprüft. Die passenden Quellen liegen im GitHub-Release ffmpeg-9.1-veyra1 (siehe docs/QUELLEN-UND-NACHWEISE.md).')
const packedAt = process.argv.indexOf('--packed')
if (packedAt >= 0) {
  if (!process.argv[packedAt + 1]) throw new Error('Paketordner hinter --packed fehlt')
  const packed = path.resolve(process.argv[packedAt + 1])
  let compared = 0
  function compare(source, destination) {
    if (hash(fs.readFileSync(source)) !== hash(fs.readFileSync(destination))) throw new Error('Paketdatei fehlt oder weicht ab: ' + path.relative(packed, destination))
    compared++
  }
  function compareTree(source, destination) {
    for (const entry of fs.readdirSync(source, { withFileTypes: true })) {
      if (entry.isDirectory()) compareTree(path.join(source, entry.name), path.join(destination, entry.name))
      else if (entry.isFile()) compare(path.join(source, entry.name), path.join(destination, entry.name))
    }
  }
  const packedLicenses = path.join(packed, 'resources/licenses')
  compareTree(licenses, packedLicenses)
  for (const name of ['LICENSE', 'LICENSE-DIRECTML-EXCEPTION.txt']) compare(path.join(root, name), path.join(packedLicenses, 'veyra', name))
  for (const folder of fs.readdirSync(fonts)) {
    const ofl = path.join(fonts, folder, 'OFL.txt')
    if (fs.existsSync(ofl)) compare(ofl, path.join(packedLicenses, 'fonts', folder, 'OFL.txt'))
  }
  compare(path.join(root, 'node_modules/electron/dist/LICENSE'), path.join(packed, 'LICENSE.electron.txt'))
  compare(path.join(root, 'node_modules/electron/dist/LICENSES.chromium.html'), path.join(packed, 'LICENSES.chromium.html'))
  console.log(compared + ' Lizenz- und Quelldateien im gepackten Programm byteweise verglichen.')
}
