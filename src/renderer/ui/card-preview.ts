import { trackPopupPreview, previewPopupOpen } from './preview-popup'
import { Engine, resolve } from '../playback'
import type { Channel } from '../types'
import { publicPreviewSource } from './preview-source'

// Reuse one video/decoder as the pointer moves across channel cards.
const video = document.createElement('video')
video.className = 'card-preview-video'
video.muted = true
video.playsInline = true

let engine: Engine | null = null
let active: HTMLElement | null = null
let timer = 0
let generation = 0
let hovered: { card: HTMLElement; start: () => void } | null = null
function resumeHoveredPreview() {
  if (document.hidden || previewPopupOpen() || !hovered?.card.isConnected || !hovered.card.matches(':hover')) return
  hovered.start()
}
const removalObserver = new MutationObserver(() => { if (active && !active.isConnected) stopCardPreview() })
document.addEventListener('visibilitychange', () => { if (document.hidden) stopCardPreview(); else resumeHoveredPreview() })
window.addEventListener('blur', stopCardPreview)
window.addEventListener('focus', resumeHoveredPreview)

export function stopCardPreview() {
  if (!active) return
  generation++
  clearTimeout(timer)
  removalObserver.disconnect()
  engine?.stop()
  video.classList.remove('on')
  video.remove()
  active.classList.remove('preview-playing')
  active = null
}

export function enableCardPreview(card: HTMLElement, ch: Channel, artwork: HTMLElement = card) {
  const start = () => {
    if (active === card || previewPopupOpen()) return
    const source = publicPreviewSource(ch)
    if (!source) return
    stopCardPreview()
    trackPopupPreview(video, ch.id)
    active = card
    const expected = ++generation
    removalObserver.observe(document.getElementById('app') || document.body, { childList: true, subtree: true })
    timer = window.setTimeout(async () => {
      try {
        const stream = await resolve(source)
        if (generation !== expected || active !== card || !card.isConnected) return
        artwork.prepend(video)
        if (!engine) engine = new Engine(video, true)
        engine.onFirstFrame = () => {
          if (generation === expected && active === card) {
            video.classList.add('on')
            card.classList.add('preview-playing')
          }
        }
        engine.onError = () => { if (generation === expected) stopCardPreview() }
        engine.load(source, stream)
      } catch { if (generation === expected) stopCardPreview() }
    }, 350)
  }
  card.addEventListener('pointerenter', (event) => {
    if (event.pointerType === 'touch' || !document.documentElement.classList.contains('desktop-ui')) return
    hovered = { card, start }
    start()
  })
  card.addEventListener('pointerleave', () => {
    if (hovered?.card === card) hovered = null
    if (active === card && !previewPopupOpen()) stopCardPreview()
  })
  card.addEventListener('click', () => {
    if (hovered?.card === card) hovered = null
    if (active === card) stopCardPreview()
  })
}
