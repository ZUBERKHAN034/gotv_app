import type { GoTvDesktopAPI } from '../../shared/contracts'

declare global {
  interface Window { goTvDesktop: GoTvDesktopAPI }
}

export {}
