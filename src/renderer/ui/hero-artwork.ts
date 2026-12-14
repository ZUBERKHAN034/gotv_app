import { sweepInProgress } from '../components/liquid-glass/glass-sweep'
import { trackPopupPreview } from './preview-popup'
import { h } from '../dom'
import { Engine, resolve } from '../playback'
import type { Channel } from '../types'
import { artBg, channelAmbient, logoBox } from './widgets'
import { publicPreviewSource } from './preview-source'

/** Decode artwork before switching slides; failed images use channel artwork. */
export function prepareHeroPoster(url: string | undefined, signal: AbortSignal): Promise<string | null> {
  if (!url || signal.aborted) return Promise.resolve(null)
  return new Promise(resolve => {
    const image = new Image()
    let settled = false
    const finish = (value: string | null) => {
      if (settled) return
      settled = true; clearTimeout(timeout)
      signal.removeEventListener('abort', abort)
      image.onload = image.onerror = null
      if (!value) image.src = ''
      resolve(value)
    }
    const abort = () => finish(null)
    const timeout = window.setTimeout(abort, 5000)
    signal.addEventListener('abort', abort, { once: true })
    image.onload = () => { void image.decode().then(() => finish(image.src), () => finish(null)) }
    image.onerror = abort
    image.src = url
  })
}

/** One muted preview for the last watched hero when no poster is available. */
export function createHeroArtwork(backdrop: HTMLElement, hero: HTMLElement, scroll: HTMLElement) {
  const video = h('video', { class: 'hero-preview-video', muted: true, playsinline: true }) as HTMLVideoElement
  let logo = h('div', { class: 'hero-art-logo' })
  let surface: HTMLElement | null = null, outgoing: HTMLElement | null = null
  let fade: Animation | null = null
  let painted = ''
  backdrop.append(video)
  let channel: Channel | null = null
  let engine: Engine | null = null
  let mounted = false
  let visible = false
  let wantsPreview = false
  let generation = 0
  let dwell = 0
  const motion = matchMedia('(prefers-reduced-motion: reduce)')

  function paint(ch: Channel, poster: string | null) {
    const identity = JSON.stringify([ch.id, poster])
    if (painted === identity) return
    painted = identity
    fade?.cancel(); fade = null; outgoing?.remove(); outgoing = null
    const old = surface
    logo = h('div', { class: 'hero-art-logo' }, channelAmbient(ch), logoBox(ch, 240))
    if (poster) logo.classList.add('hide')
    surface = h('div', { class: 'hero-art-surface', style: { background: poster
      ? 'url(' + JSON.stringify(poster) + ') center/cover' : artBg(ch.id) } }, logo)
    backdrop.insertBefore(surface, video)
    if (old && mounted && !motion.matches && !sweepInProgress()) {
      outgoing = old
      const animation = surface.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 600, easing: 'cubic-bezier(.22,.61,.36,1)' })
      fade = animation
      void animation.finished.then(() => {
        if (fade !== animation) return
        old.remove(); outgoing = null; fade = null
      }).catch(() => {})
    } else old?.remove()
  }

  function stopVideo() {
    clearTimeout(dwell)
    video.classList.remove('on')
    if (wantsPreview) logo.classList.remove('hide')
    engine?.stop()
  }

  function schedulePreview() {
    clearTimeout(dwell)
    if (!mounted || !visible || !wantsPreview || !channel) return
    if (sweepInProgress()) { dwell = window.setTimeout(schedulePreview, 200); return }
    const source = publicPreviewSource(channel)
    if (!source) return
    const expected = generation
    dwell = window.setTimeout(async () => {
      if (sweepInProgress()) { schedulePreview(); return }
      try {
        const resolved = await resolve(source)
        if (generation !== expected || !mounted || !visible || !wantsPreview) return
        if (!engine) engine = new Engine(video, true)
        engine.onFirstFrame = () => {
          // Keep the logo visible until Chromium has actually decoded a video frame.
          video.requestVideoFrameCallback(() => {
            if (generation === expected && mounted && visible && wantsPreview) {
              video.classList.add('on')
              logo.classList.add('hide')
            }
          })
        }
        engine.onError = () => { if (generation === expected) stopVideo() }
        video.muted = true
        engine.load(source, resolved)
      } catch { /* keep the channel logo */ }
    }, 700)
  }

  const observer = new IntersectionObserver((entries) => {
    visible = entries.some((entry) => entry.isIntersecting)
    if (visible) schedulePreview()
    else stopVideo()
  }, { root: scroll, threshold: 0.1 })
  function fallback(ch: Channel, lastWatched: boolean) {
    if (channel?.id !== ch.id) return
    wantsPreview = lastWatched
    logo.classList.remove('hide')
    schedulePreview()
  }

  return {
    mount() { mounted = true; observer.observe(hero) },
    unmount() {
      mounted = false; generation++; observer.disconnect(); stopVideo(); engine = null; fade?.cancel(); fade = null; outgoing?.remove(); outgoing = null
    },
    reset(ch: Channel) {
      generation++; stopVideo(); trackPopupPreview(video, ch.id)
      channel = ch; wantsPreview = false
      paint(ch, null)
    },
    fallback,
    show(ch: Channel, poster: string | null, lastWatched: boolean) {
      generation++; stopVideo(); trackPopupPreview(video, ch.id)
      channel = ch; wantsPreview = !poster && lastWatched
      paint(ch, poster)
      if (wantsPreview) schedulePreview()
    },
  }
}
