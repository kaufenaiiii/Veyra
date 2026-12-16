// Findet alle zu übersetzenden Texte (t('…') bzw. tr('…'), tx('…'), tIn(…, '…') im Code und Namen/Beschreibungen in den
// Plugin-Dateien) und prüft, ob Englisch (en.json) und Spanisch (es.json) vollständig sind.
// Aufruf: node scripts/i18n-check.cjs            → Bericht, Fehlercode 1 bei Lücken
//         node scripts/i18n-check.cjs --missing  → fehlende Texte als JSON (zum Übersetzen)
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')
const I18N = path.join(root, 'src', 'shared', 'i18n')
const LANGS = ['en', 'es']

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) walk(p, out)
    else out.push(p)
  }
  return out
}

const unescape = (s, q) =>
  s.replace(/\\(u\{[0-9a-fA-F]+\}|u[0-9a-fA-F]{4}|.)/g, (m, c) => {
    if (c[0] === 'u') return String.fromCodePoint(parseInt(c.replace(/[u{}]/g, ''), 16))
    return { n: '\n', t: '\t', '\\': '\\', [q]: q }[c] ?? c
  })

/** Liefert { keys: Map<text, Set<datei>>, problems: string[] } */
function collect() {
  const keys = new Map()
  const problems = []
  const add = (text, where) => {
    if (!keys.has(text)) keys.set(text, new Set())
    keys.get(text).add(where)
  }
  const files = walk(path.join(root, 'src')).filter((f) => /\.(ts|tsx)$/.test(f) && !/\.test\.ts$/.test(f) && !f.startsWith(I18N))
  const call = /(?<![\w.$])(t|tr|tn|tx|tIn)\(\s*(?:[\w.]+\s*,\s*)?/g
  for (const f of files) {
    const src = fs.readFileSync(f, 'utf8')
    const rel = path.relative(root, f).replace(/\\/g, '/')
    let m
    call.lastIndex = 0
    while ((m = call.exec(src))) {
      const fn = m[1]
      const rest = src.slice(call.lastIndex)
      // tIn(sprache, 'Text'): erstes Argument übersprungen; t/tx: Text muss direkt folgen
      if (fn !== 'tIn' && /^[\w.]+\s*,/.test(src.slice(m.index + fn.length + 1).trimStart())) continue
      const q = rest[0]
      if (q === '`') {
        problems.push(`${rel}: ${fn}(\`…\`) – bitte '…' mit {platzhalter} statt \${…}`)
        continue
      }
      if (q !== "'" && q !== '"') continue // Variable: wird woanders markiert (tx)
      const end = new RegExp(`^${q}((?:\\\\.|[^\\\\${q}\\n])*)${q}`).exec(rest)
      if (!end) continue
      add(unescape(end[1], q), rel)
    }
  }
  for (const f of walk(path.join(root, 'src', 'plugins')).filter((f) => path.basename(f) === 'manifest.json')) {
    const rel = path.relative(root, f).replace(/\\/g, '/')
    const m = JSON.parse(fs.readFileSync(f, 'utf8'))
    for (const s of [m.name, m.description]) if (typeof s === 'string' && s) add(s, rel)
    for (const p of m.params ?? []) {
      if (typeof p.name === 'string') add(p.name, rel)
      for (const o of p.options ?? []) if (typeof o.label === 'string') add(o.label, rel)
    }
  }
  return { keys, problems }
}

const placeholders = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',')

function check() {
  const { keys, problems } = collect()
  const result = { total: keys.size, missing: {}, unused: {}, problems: [...problems] }
  for (const lang of LANGS) {
    const dict = JSON.parse(fs.readFileSync(path.join(I18N, `${lang}.json`), 'utf8'))
    result.missing[lang] = [...keys.keys()].filter((k) => !(k in dict))
    result.unused[lang] = Object.keys(dict).filter((k) => !keys.has(k))
    for (const [k, v] of Object.entries(dict)) {
      if (typeof v !== 'string' || !v.trim()) result.problems.push(`${lang}: leere Übersetzung für "${k}"`)
      else if (placeholders(k) !== placeholders(v)) result.problems.push(`${lang}: Platzhalter passen nicht: "${k}" → "${v}"`)
    }
  }
  return result
}

module.exports = { collect, check }

if (require.main === module) {
  const r = check()
  if (process.argv.includes('--missing')) {
    const all = [...new Set(LANGS.flatMap((l) => r.missing[l]))]
    const where = collect().keys
    const out = {}
    for (const k of all) out[k] = [...where.get(k)].join(', ')
    process.stdout.write(JSON.stringify(out, null, 1) + '\n')
    process.exit(0)
  }
  console.log(`${r.total} Texte zum Übersetzen gefunden.`)
  for (const l of LANGS) console.log(`${l}: ${r.missing[l].length} fehlen, ${r.unused[l].length} nicht mehr benutzt`)
  for (const p of r.problems) console.log(`Problem: ${p}`)
  const bad = r.problems.length || LANGS.some((l) => r.missing[l].length || r.unused[l].length)
  process.exit(bad ? 1 : 0)
}
