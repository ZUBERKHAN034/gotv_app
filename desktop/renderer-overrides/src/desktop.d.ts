import type { VistaarDesktopAPI } from '../../shared/contracts'

declare global {
  interface Window { vistaarDesktop: VistaarDesktopAPI }
}

export {}
