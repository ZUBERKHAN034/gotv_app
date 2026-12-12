/** Windows uses compositor transforms instead of a driver-dependent WebGL page capture. */
export function windowsSweep(options: {
  work: Promise<unknown>; change: () => unknown; colors?: readonly string[] | null;
  gather: number; run: number;
}): boolean {
  if (document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches || document.querySelector('[data-windows-sweep]')) return false
  const colors = options.colors?.length === 4 ? options.colors : ['#18232f', '#3e607e', '#8ea9be', '#d4dfe6']
  const overlay = document.createElement('div')
  overlay.dataset.windowsSweep = ''
  overlay.setAttribute('aria-hidden', 'true')
  overlay.style.cssText = 'position:fixed;inset:0;z-index:2147483000;overflow:hidden;pointer-events:auto;isolation:isolate'
  const band = document.createElement('div')
  band.style.cssText = `position:absolute;inset:-50% -10%;opacity:0;will-change:transform,opacity;background:linear-gradient(0deg,transparent 12%,${colors[0]} 30%,${colors[1]} 48%,${colors[2]} 57%,${colors[3]} 60%,transparent 76%);border-radius:45%`
  overlay.appendChild(band)
  document.body.appendChild(overlay)
  const root = document.getElementById('app')
  const gather = root?.animate([{ transform: 'scale(1)' }, { transform: 'scale(.97)' }], { duration: options.gather, fill: 'forwards', easing: 'ease-out' })
  let changed = false, disposed = false
  const change = () => {
    if (changed) return
    changed = true
    gather?.cancel()
    options.change()
  }
  const finish = () => {
    if (disposed) return
    disposed = true
    gather?.cancel()
    overlay.remove()
  }
  void Promise.all([options.work, new Promise(resolve => setTimeout(resolve, options.gather))]).then(() => {
    const duration = Math.max(900, options.run)
    const animation = band.animate([
      { transform: 'translateY(85%)', opacity: 0 },
      { transform: 'translateY(50%)', opacity: 1, offset: .18 },
      { transform: 'translateY(0%)', opacity: 1, offset: .5 },
      { transform: 'translateY(-85%)', opacity: 0 },
    ], { duration, easing: 'cubic-bezier(.2,.7,.3,1)', fill: 'forwards' })
    const swap = setTimeout(change, duration * .45)
    // Always release the screen, even when a driver cancels the animation.
    const watchdog = setTimeout(() => { clearTimeout(swap); try { change() } finally { finish() } }, duration + 250)
    void animation.finished.catch(() => {}).then(() => {
      clearTimeout(swap); clearTimeout(watchdog)
      try { change() } finally { finish() }
    })
  }, finish).catch(() => { try { change() } finally { finish() } })
  return true
}
