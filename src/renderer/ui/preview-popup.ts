import { Epg } from '../catalog'

const popupSelector = '[role="dialog"], [role="alertdialog"], [role="menu"], [data-glass-popup]'
const held = new Map<HTMLVideoElement, string>()
let installed = false

export function previewPopupOpen(): boolean {
  return Array.from(document.querySelectorAll<HTMLElement>(popupSelector)).some(el =>
    !el.hidden && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden')
}

function hold(video: HTMLVideoElement) {
  const id = video.dataset.previewChannel
  if (!id || video.paused) return
  const programme = Epg.now(Epg.cached(id) || [])
  if (programme && !/^(no data|no programme|no information|unknown)$/i.test(programme.title.trim())) return
  held.set(video, id)
  // Keep the decoded frame and attached source; never affect the main player or PiP.
  video.pause()
}

function sync() {
  if (previewPopupOpen()) {
    document.querySelectorAll<HTMLVideoElement>('video[data-preview-channel]').forEach(hold)
    return
  }
  for (const [video, id] of held) {
    held.delete(video)
    if (video.isConnected && video.dataset.previewChannel === id && video.readyState > 0 && document.visibilityState === 'visible') {
      void video.play().catch(() => {})
    }
  }
}

/** Only muted artwork previews opt into popup suspension. */
export function trackPopupPreview(video: HTMLVideoElement, channelId: string) {
  if (video.dataset.previewChannel !== channelId) held.delete(video)
  video.dataset.previewChannel = channelId
  if (!installed) {
    installed = true
    new MutationObserver(() => {
      for (const video of held.keys()) if (!video.isConnected) held.delete(video)
      sync()
    }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'data-state', 'data-open'] })
    // Also catch delayed resolve/autoplay after a popup has already opened.
    document.addEventListener('play', event => {
      if (event.target instanceof HTMLVideoElement && previewPopupOpen()) hold(event.target)
    }, true)
  }
  if (previewPopupOpen()) hold(video)
}
