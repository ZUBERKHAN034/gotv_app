import { h } from '../dom'
import { Engine, resolve } from '../playback'
import type { Channel } from '../types'
import { trackPopupPreview } from './preview-popup'

interface Candidate { ch: Channel; host: HTMLElement }
interface Preview { video: HTMLVideoElement; engine: Engine | null; timer: number }

/** A hard cap includes resolving and playing streams, not only decoded videos. */
export class GuidePreviews {
  private active = new Map<string, Preview>()

  sync(candidates: Candidate[]) {
    const wanted = new Map(candidates.slice(0, 5).map(item => [item.ch.id, item]))
    for (const [id, preview] of this.active) {
      if (!wanted.has(id)) this.stop(id, preview)
    }
    for (const [id, { ch, host }] of wanted) {
      const existing = this.active.get(id)
      if (existing) { if (existing.video.parentElement !== host) host.appendChild(existing.video); continue }
      const video = h('video', { muted: true, playsinline: true, 'aria-hidden': 'true' }) as HTMLVideoElement
      const preview: Preview = { video, engine: null, timer: 0 }
      this.active.set(id, preview)
      host.appendChild(video)
      trackPopupPreview(video, id)
      // Avoid opening streams while the user is moving quickly through the list.
      preview.timer = window.setTimeout(async () => {
        try {
          const stream = await resolve(ch)
          if (this.active.get(id) !== preview) return
          const engine = new Engine(video, true)
          preview.engine = engine
          engine.onFirstFrame = () => video.classList.add('on')
          engine.onError = () => { video.classList.remove('on'); engine.stop() }
          engine.load(ch, stream)
        } catch { preview.engine?.stop() /* Keep the logo when a preview is unavailable. */ }
      }, 400)
    }
  }

  private stop(id: string, preview: Preview) {
    this.active.delete(id)
    clearTimeout(preview.timer)
    preview.engine?.stop()
    preview.video.remove()
  }

  clear() { for (const [id, preview] of this.active) this.stop(id, preview) }
}
