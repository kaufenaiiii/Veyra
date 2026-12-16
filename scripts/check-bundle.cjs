// Vor dem Bauen von Setup/portabler Version: sind alle mitzuliefernden Programme da?
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')
const needed = [
  ['resources/bin/ffmpeg.exe', 'powershell -ExecutionPolicy Bypass -File scripts\\get-ffmpeg.ps1'],
  ['resources/bin/ffprobe.exe', 'powershell -ExecutionPolicy Bypass -File scripts\\get-ffmpeg.ps1'],
  ['resources/bin/FFMPEG-LICENSE.txt', 'powershell -ExecutionPolicy Bypass -File scripts\\get-ffmpeg.ps1'],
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
console.log('Alles da – baue Setup und portable Version ...')
