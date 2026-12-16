/// <reference types="vite/client" />
import type { VeyraApi } from '@shared/ipc'

declare global {
  interface Window {
    veyra: VeyraApi
  }
}

export {}
