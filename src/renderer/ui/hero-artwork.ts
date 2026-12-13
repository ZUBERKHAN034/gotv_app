import { sweepInProgress } from '../components/liquid-glass/glass-sweep'
import { trackPopupPreview } from './preview-popup'
import { clear, h } from '../dom'
import { Engine, resolve } from '../playback'
import type { Channel } from '../types'
import { artBg, channelAmbient, logoBox } from './widgets'
import { publicPreviewSource } from './preview-source'

/** One muted preview for the last watched hero when no poster is available. */
export function createHeroArtwork(backdrop: HTMLElement, hero: HTMLElement, scroll: HTMLElement) {
  const video = h('video', { class: 'hero-preview-video', muted: true, playsinline: true }) as HTMLVideoElement
  const logo = h('div', { class: 'hero-art-logo' })
  backdrop.append(video, logo)
  let channel: Channel | null = null
  let engine: Engine | null = null
  let mounted = false
  let visible = false
  let wantsPreview = false
  let generation = 0
  let dwell = 0
  let posterTimeout = 0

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
      mounted = false; generation++; observer.disconnect(); clearTimeout(posterTimeout); stopVideo(); engine = null
    },
    reset(ch: Channel) {
      generation++
      clearTimeout(posterTimeout)
      stopVideo()
      trackPopupPreview(video, ch.id)
      channel = ch
      wantsPreview = false
      backdrop.style.background = artBg(ch.id)
      clear(logo)
      logo.append(channelAmbient(ch), logoBox(ch, 240))
      logo.classList.remove('hide')
    },
    fallback,
    poster(ch: Channel, url: string, lastWatched: boolean) {
      if (channel?.id !== ch.id) return
      const expected = generation
      const image = new Image()
      let finished = false
      const failed = () => {
        if (finished) return
        finished = true
        clearTimeout(posterTimeout)
        if (generation === expected) fallback(ch, lastWatched)
      }
      posterTimeout = window.setTimeout(failed, 5000)
      image.onload = () => {
        if (finished) return
        finished = true
        clearTimeout(posterTimeout)
        if (generation !== expected) return
        wantsPreview = false
        stopVideo()
        backdrop.style.background = 'linear-gradient(90deg,rgba(7,8,10,.35),rgba(7,8,10,.05)),url("' + image.src + '") center/cover'
        logo.classList.add('hide')
      }
      image.onerror = failed
      image.src = url
    },
  }
}
