import Hls from 'hls.js'

const video = document.querySelector('video')!
const frame = document.querySelector('iframe')!
const toggle = document.querySelector<HTMLButtonElement>('#pip-toggle')!
const controls = document.querySelector<HTMLElement>('.controls')!
let player: Hls | null = null
let controlsTimer = 0

function showControls() {
  controls.classList.add('visible')
  clearTimeout(controlsTimer)
  if (!controls.querySelector(':focus-visible')) {
    controlsTimer = window.setTimeout(() => controls.classList.remove('visible'), 2500)
  }
}

window.addEventListener('pointermove', showControls)
window.addEventListener('pointerdown', showControls)
window.addEventListener('keydown', showControls)
document.addEventListener('selectstart', (event) => event.preventDefault())
document.addEventListener('dragstart', (event) => event.preventDefault())
controls.addEventListener('focusin', showControls)
controls.addEventListener('focusout', () => window.setTimeout(showControls, 0))
showControls()

declare global {
  interface Window {
    goTvStartFreePiP: (url: string, volume: number, muted: boolean) => void
    goTvStartJioPiP: (url: string) => void
    goTvUpdatePiPPlayback: (paused: boolean) => void
    goTvPiPBridge: {
      action: (action: 'toggle' | 'channel' | 'stop') => void
      onPlayback: (callback: (paused: boolean) => void) => void
    }
  }
}

window.goTvUpdatePiPPlayback = (paused) => {
  toggle.innerHTML = paused
    ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4l13 8-13 8z" fill="currentColor" stroke="none"/></svg>'
    : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14M16 5v14" stroke-width="4"/></svg>'
  toggle.title = paused ? 'Play' : 'Pause'
  toggle.setAttribute('aria-label', toggle.title)
}

window.goTvStartJioPiP = (url) => {
  video.hidden = true
  frame.hidden = false
  frame.src = url
}

document.querySelector('#pip-quit')!.addEventListener('click', () => window.goTvPiPBridge.action('stop'))
document.querySelector('#pip-return')!.addEventListener('click', () => window.goTvPiPBridge.action('channel'))
toggle.addEventListener('click', () => window.goTvPiPBridge.action('toggle'))
window.goTvPiPBridge.onPlayback(window.goTvUpdatePiPPlayback)
video.addEventListener('play', () => window.goTvUpdatePiPPlayback(false))
video.addEventListener('pause', () => window.goTvUpdatePiPPlayback(true))

window.goTvStartFreePiP = (url, volume, muted) => {
  player?.destroy()
  player = null
  video.volume = Math.max(0, Math.min(1, volume))
  video.muted = muted
  if (/\.m3u8(?:$|[?#])/i.test(url) && Hls.isSupported()) {
    player = new Hls({ enableWorker: false, startFragPrefetch: true, maxBufferLength: 20, backBufferLength: 5 })
    player.on(Hls.Events.MANIFEST_PARSED, () => { void video.play().catch(() => {}) })
    player.loadSource(url)
    player.attachMedia(video)
  } else {
    video.src = url
    void video.play().catch(() => {})
  }
}
