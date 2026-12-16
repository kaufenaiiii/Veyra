// Erstellt eine neue Veröffentlichungskopie. Das bestehende Git-Repository bleibt erhalten.
// Die Dateiauswahl enthält keinen Git-Verlauf und keine privaten Schnittprojekte.
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const privateUser = require('node:os').userInfo().username.toLowerCase()

const root = path.join(__dirname, '..')
const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version
const stamp = new Date().toISOString().replace(/[-:.]/g, '')
const destination = path.join(root, 'release', 'source-review-' + version + '-' + stamp)
if (fs.existsSync(destination)) throw new Error('Ziel existiert bereits')
fs.mkdirSync(destination, { recursive: true })

const directories = ['src', 'scripts', 'resources/licenses', 'resources/update', 'docs/third-party', 'docs/assets', '.github/ISSUE_TEMPLATE']
const files = [
  'LICENSE', 'LICENSE-DIRECTML-EXCEPTION.txt', 'README.md', 'CONTRIBUTING.md',
  'package.json', 'package-lock.json', 'tsconfig.json', 'electron.vite.config.ts',
  'vitest.config.mts', '.gitattributes', 'Veyra starten.cmd',
  'build/icon.svg', 'build/icon.png', 'build/icon.ico',
  'docs/LIZENZEN.md', 'docs/QUELLEN-UND-NACHWEISE.md', 'docs/QUELLENANFRAGE-FFMPEG.txt'
]

function copy(relative) {
  if (relative.split(path.sep).some((part) => ['node_modules', '.git', '.vite', '__pycache__'].includes(part))) return
  const source = path.join(root, relative)
  const info = fs.lstatSync(source)
  if (info.isSymbolicLink()) throw new Error('Verknüpfung muss einzeln geprüft werden: ' + relative)
  if (info.isDirectory()) {
    for (const name of fs.readdirSync(source).sort()) copy(path.join(relative, name))
  } else if (info.isFile()) {
    if (/\.(mp4|mkv|mov|veyra|log|pem|pfx|key)$/i.test(relative) || path.basename(relative).startsWith('.env')) throw new Error('Datei muss einzeln geprüft werden: ' + relative)
    const target = path.join(destination, relative)
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.copyFileSync(source, target)
  }
}
for (const relative of [...directories, ...files]) copy(relative)
fs.writeFileSync(path.join(destination, '.gitignore'), [
  'node_modules/', 'out/', 'dist/', 'release/', 'resources/bin/',
  'third_party/source-cache/', 'testmedia/', '*.log', '.vite/',
  '*.mp4', '*.mkv', '*.mov', '*.veyra', '*.pem', '*.pfx',
  '.env', '.env.*', '!.env.example', '.claude/', '.codex/', ''
].join('\n'))

const checks = [
  ['private key', /-----BEGIN (?:[A-Z ]*)PRIVATE KEY-----/],
  ['GitHub token', /(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})/],
  ['OpenAI token', /\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{32,}/],
  ['AWS access key', /\bAKIA[0-9A-Z]{16}\b/],
  ['credential in URL', /https?:\/\/[^\s/@:]+:[^\s/@]+@/]
]
// Auch archivierte Originalquellen gehören zur Auswahl. Ihr Inhalt wurde beim
// Lizenzabgleich geprüft, dieser Textscan entpackt Archive nicht erneut.
const findings = []
const manifest = []
function inspect(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) inspect(full)
    else {
      const bytes = fs.readFileSync(full)
      const relative = path.relative(destination, full).split(path.sep).join('/')
      manifest.push({ file: relative, bytes: bytes.length, sha256: crypto.createHash('sha256').update(bytes).digest('hex') })
      if (!bytes.subarray(0, 8192).includes(0) && !/\.(tgz|gz|png|ico|ttf|otf)$/i.test(relative)) {
        const text = bytes.toString('utf8')
        for (const match of text.matchAll(/[Cc]:[\\/]+Users[\\/]+([^\\/\s"']+)/g)) {
          if (match[1].toLowerCase() === privateUser) findings.push({ file: relative, category: 'private Windows path' })
        }
        for (const [category, pattern] of checks) if (pattern.test(text)) findings.push({ file: relative, category })
      }
    }
  }
}
inspect(destination)
fs.writeFileSync(path.join(destination, 'SOURCE-MANIFEST.json'), JSON.stringify({
  version, files: manifest, historyIncluded: false,
  binaryReleaseReady: false, unresolved: ['Complete corresponding sources for FFmpeg essentials build'],
  scan: { findings, limitations: 'Pattern scan only. Archives and binary metadata are not rescanned.' }
}, null, 2) + '\n')
if (findings.length) {
  console.error(JSON.stringify(findings, null, 2))
  throw new Error('Veröffentlichungskopie benötigt weitere Prüfung')
}
console.log(JSON.stringify({ destination, files: manifest.length, bytes: manifest.reduce((n, f) => n + f.bytes, 0), patternFindings: findings.length }))
