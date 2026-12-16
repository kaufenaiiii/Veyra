import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const shared = { '@shared': resolve(__dirname, 'src/shared') }

// Für Updates (src/main/update.ts): scripts/dist.cjs setzt beim Setup-Bau eine Bau-Nummer;
// das fertige Programm sucht neue Setups in diesem Ordner. Öffentliche Builds (VEYRA_PUBLIC_BUILD=1,
// npm.cmd run dist:public) enthalten keinen lokalen Ordner und damit keine lokale Update-Suche.
const publicBuild = process.env['VEYRA_PUBLIC_BUILD'] === '1'
const updateDefines = {
  __VEYRA_BUILD_ID__: JSON.stringify(publicBuild ? 0 : Number(process.env['VEYRA_BUILD_ID'] ?? 0) || 0),
  __VEYRA_UPDATE_DIR__: JSON.stringify(publicBuild ? '' : resolve(__dirname, 'release'))
}

export default defineConfig({
  main: {
    resolve: { alias: shared },
    define: updateDefines
  },
  preload: {
    resolve: { alias: shared }
  },
  renderer: {
    resolve: {
      alias: { ...shared, '@renderer': resolve(__dirname, 'src/renderer/src') }
    },
    plugins: [react(), tailwindcss()]
  }
})
