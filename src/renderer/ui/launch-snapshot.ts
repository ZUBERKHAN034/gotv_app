import type { LaunchFrame } from '../../../shared/contracts'

/** Capture real compositor pixels; raw channel conversion runs only in a worker. */
export async function captureLaunchSnapshot(launch: HTMLElement): Promise<ImageBitmap | null> {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || !window.goTvDesktop.captureLaunchFrame || typeof Worker === 'undefined') return null
  // The captured pixels and the page beneath the bend must stay in the same place.
  // Only this outgoing welcome pauses; catalogue requests continue in parallel.
  launch.classList.add('is-capturing-sweep')
  const width = innerWidth, height = innerHeight
  let expired = false, timer = 0
  const decoder: { worker: Worker | null; complete: ((bitmap: ImageBitmap | null) => void) | null } = { worker: null, complete: null }
  const valid = () => !expired && !document.hidden && launch.isConnected && width === innerWidth && height === innerHeight
  const capture = (async () => {
    try {
      await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
      if (!valid()) return null
      // Worker startup overlaps the asynchronous native capture.
      const decoded = new Promise<ImageBitmap | null>(resolve => {
        decoder.complete = resolve
        const settle = (bitmap: ImageBitmap | null) => {
          if (!decoder.complete) { bitmap?.close(); return }
          const done = decoder.complete; decoder.complete = null
          done(bitmap)
        }
        try {
          decoder.worker = new Worker(new URL('./launch-snapshot-worker.js', document.baseURI))
          decoder.worker.onmessage = (event: MessageEvent<{ bitmap?: ImageBitmap | null }>) => {
            const bitmap = event.data?.bitmap ?? null
            if (!valid()) { bitmap?.close(); settle(null) }
            else settle(bitmap)
          }
          decoder.worker.onerror = event => { event.preventDefault(); settle(null) }
          decoder.worker.onmessageerror = () => settle(null)
        } catch { settle(null) }
      })
      if (!decoder.worker) return null
      const frame: LaunchFrame | null = await window.goTvDesktop.captureLaunchFrame()
      if (!frame || !valid()) return null
      const buffer = frame.pixels?.buffer
      if (!(buffer instanceof ArrayBuffer)) return null
      // Transfer ownership: no full-frame copy or pixel loop on the renderer thread.
      decoder.worker.postMessage(frame, [buffer])
      const bitmap = await decoded
      if (!valid()) { bitmap?.close(); return null }
      return bitmap
    } catch { return null }
  })()
  const result = await Promise.race([capture, new Promise<null>(resolve => {
    timer = window.setTimeout(() => { expired = true; resolve(null) }, 900)
  })])
  window.clearTimeout(timer)
  decoder.worker?.terminate()
  decoder.worker = null
  if (decoder.complete) { decoder.complete(null); decoder.complete = null }
  // The ordinary DOM bend remains the fallback when capture or the worker fails.
  if (!result) launch.classList.remove('is-capturing-sweep')
  return result
}
