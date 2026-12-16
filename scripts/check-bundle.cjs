// Vor dem Bauen von Setup und Version ohne Installation: sind alle mitzuliefernden Programme da?
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')
const needed = [
  ['resources/bin/ffmpeg.exe', 'powershell -ExecutionPolicy Bypass -File scripts\\get-ffmpeg.ps1'],
  ['resources/bin/ffprobe.exe', 'powershell -ExecutionPolicy Bypass -File scripts\\get-ffmpeg.ps1'],
  ['resources/bin/whisper/whisper-cli.exe', 'powershell -ExecutionPolicy Bypass -File scripts\\get-whisper.ps1'],
  ['resources/bin/whisper/whisper.dll', 'powershell -ExecutionPolicy Bypass -File scripts\\get-whisper.ps1'],
  ['node_modules/onnxruntime-node/bin/napi-v6/win32/x64/DirectML.dll', 'npm.cmd install'],
  ['build/icon.ico', 'node_modules\\electron\\dist\\electron.exe scripts\\render-icon.cjs build\\icon.svg build']
]
const missing = needed.filter(([file]) => !fs.existsSync(path.join(root, file)))
if (missing.length) {
  console.error('Es fehlt etwas für das Setup:')
  for (const [file, fix] of missing) console.error(`  ${file}\n    → holen mit: ${fix}`)
  process.exit(1)
}
// FFmpeg muss genau der Build sein, dessen Lizenztexte und Quellen in resources/licenses/ffmpeg stehen
const crypto = require('node:crypto')
const sums = fs.readFileSync(path.join(root, 'resources/licenses/ffmpeg/SHA256SUMS.txt'), 'utf8')
for (const name of ['ffmpeg.exe', 'ffprobe.exe']) {
  const line = sums.split(/\r?\n/).find((l) => l.endsWith('./' + name))
  const actual = crypto.createHash('sha256').update(fs.readFileSync(path.join(root, 'resources/bin', name))).digest('hex')
  if (!line || line.split(/\s+/)[0] !== actual) {
    console.error(`resources/bin/${name} ist nicht der dokumentierte FFmpeg-Build.\n    → holen mit: powershell -ExecutionPolicy Bypass -File scripts\\get-ffmpeg.ps1`)
    process.exit(1)
  }
}
if (fs.existsSync(path.join(root, 'resources/bin/FFMPEG-LICENSE.txt'))) {
  console.error('resources/bin/FFMPEG-LICENSE.txt stammt vom alten FFmpeg und gehört nicht ins Setup – bitte löschen.')
  process.exit(1)
}
console.log('Alles da – baue Setup und Version ohne Installation ...')
