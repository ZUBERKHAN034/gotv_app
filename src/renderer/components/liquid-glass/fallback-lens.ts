/** A compositor-only tab transition when the refractive WebGL lens is unavailable. */
export function fallbackLens(root: HTMLElement) {
  const lens = document.createElement('span')
  lens.setAttribute('aria-hidden', 'true')
  lens.dataset.glassFallbackLens = ''
  lens.style.cssText = 'position:absolute;pointer-events:none;z-index:10;left:0;top:0;border-radius:999px;background:rgba(160,170,185,.18);backdrop-filter:blur(12px);box-shadow:inset 0 1px 1px rgba(255,255,255,.24);visibility:hidden'
  root.appendChild(lens)
  let previous: { x: number; y: number; width: number; height: number } | null = null
  let animation: Animation | null = null
  let generation = 0
  const stop = () => {
    generation++
    animation?.cancel()
    animation = null
    lens.style.visibility = 'hidden'
    delete root.dataset.glassMoving
  }
  const sync = (slide: boolean) => {
    const selected = root.querySelector<HTMLElement>('[data-glass-highlight]')?.parentElement
    if (!selected) { stop(); previous = null; return }
    const a = root.getBoundingClientRect(), b = selected.getBoundingClientRect()
    const next = { x: b.left - a.left, y: b.top - a.top, width: b.width, height: b.height }
    const old = previous
    previous = next
    stop()
    if (!slide || !old || !b.width || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const token = generation
    lens.style.visibility = 'visible'
    root.dataset.glassMoving = ''
    const frame = (box: typeof next) => ({ transform: `translate(${box.x}px,${box.y}px)`, width: `${box.width}px`, height: `${box.height}px` })
    animation = lens.animate([frame(old), frame(next)], { duration: 360, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'forwards' })
    void animation.finished.catch(() => {}).then(() => { if (token === generation) stop() })
  }
  sync(false)
  const resize = new ResizeObserver(() => sync(false))
  resize.observe(root)
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const motionChanged = () => sync(false)
  reduced.addEventListener('change', motionChanged)
  return { sync, dispose() { stop(); resize.disconnect(); reduced.removeEventListener('change', motionChanged); lens.remove() } }
}
