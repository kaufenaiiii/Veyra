import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const shared = { '@shared': resolve(__dirname, 'src/shared') }

// Für Updates (src/main/update.ts): scripts/dist.cjs setzt beim Setup-Bau eine Bau-Nummer;
// das fertige Programm sucht neue Setups in diesem Ordner.
const updateDefines = {
  __VEYRA_BUILD_ID__: JSON.stringify(Number(process.env['VEYRA_BUILD_ID'] ?? 0) || 0),
  __VEYRA_UPDATE_DIR__: JSON.stringify(resolve(__dirname, 'release'))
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
