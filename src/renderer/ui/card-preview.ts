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
const removalObserver = new MutationObserver(() => { if (active && !active.isConnected) stopCardPreview() })
document.addEventListener('visibilitychange', () => { if (document.hidden) stopCardPreview() })
window.addEventListener('blur', stopCardPreview)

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

export function enableCardPreview(card: HTMLElement, ch: Channel) {
  card.addEventListener('pointerenter', (event) => {
    if (event.pointerType === 'touch' || !document.documentElement.classList.contains('desktop-ui')) return
    const source = publicPreviewSource(ch)
    if (!source) return
    stopCardPreview()
    active = card
    const expected = ++generation
    removalObserver.observe(document.getElementById('app') || document.body, { childList: true, subtree: true })
    timer = window.setTimeout(async () => {
      try {
        const stream = await resolve(source)
        if (generation !== expected || active !== card || !card.isConnected) return
        card.prepend(video)
        if (!engine) engine = new Engine(video, true)
        engine.onFirstFrame = () => video.requestVideoFrameCallback(() => {
          if (generation === expected && active === card) {
            video.classList.add('on')
            card.classList.add('preview-playing')
          }
        })
        engine.onError = () => { if (generation === expected) stopCardPreview() }
        engine.load(source, stream)
      } catch { if (generation === expected) stopCardPreview() }
    }, 800)
  })
  card.addEventListener('pointerleave', () => { if (active === card) stopCardPreview() })
  card.addEventListener('click', () => { if (active === card) stopCardPreview() })
}
