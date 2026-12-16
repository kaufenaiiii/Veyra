/// <reference types="electron-vite/node" />

/** Bau-Nummer (ms seit 1970) – nur beim Setup-Bau gesetzt, sonst 0 (siehe scripts/dist.cjs) */
declare const __VEYRA_BUILD_ID__: number
/** Ordner, in dem neue Setups liegen (release des Entwicklungsordners) */
declare const __VEYRA_UPDATE_DIR__: string
