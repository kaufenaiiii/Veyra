// Nach dem Zusammenstellen (vor ZIP/Setup): Electrons Beispiel-App entfernen –
// sie kommt nur mit, weil wir Electron aus node_modules nehmen (electronDist).
const fs = require('node:fs')
const path = require('node:path')

exports.default = async function afterPack(context) {
  const file = path.join(context.appOutDir, 'resources', 'default_app.asar')
  if (fs.existsSync(file)) fs.rmSync(file)
}
