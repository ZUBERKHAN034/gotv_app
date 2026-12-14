/** One timer, suspended whenever the hero is not being viewed or is in use. */
export function createHeroSlideshow(feature: HTMLElement, advance: () => void, available: () => boolean, blocked: () => boolean) {
  const motion = matchMedia('(prefers-reduced-motion: reduce)')
  let mounted = false, visible = false, hovering = false, focused = false, paused = motion.matches
  let timer = 0
  const stop = () => { window.clearTimeout(timer); timer = 0 }
  const sync = () => {
    if (!mounted || !visible || document.hidden || hovering || focused || paused || !available()) { stop(); return }
    if (!timer) timer = window.setTimeout(() => {
      timer = 0
      if (!blocked()) advance()
      sync()
    }, 8000)
  }
  const enter = () => { hovering = true; sync() }
  const leave = () => { hovering = false; sync() }
  const focusIn = () => { focused = true; sync() }
  const focusOut = (event: FocusEvent) => { focused = !!event.relatedTarget && feature.contains(event.relatedTarget as Node); sync() }
  const observer = new IntersectionObserver(entries => {
    visible = entries.some(entry => entry.isIntersecting && entry.intersectionRatio >= .5); sync()
  }, { threshold: [0, .5] })
  return {
    sync,
    restart() { stop(); sync() },
    get paused() { return paused },
    toggle() { paused = !paused; sync() },
    mount() {
      mounted = true
      observer.observe(feature)
      feature.addEventListener('mouseenter', enter); feature.addEventListener('mouseleave', leave)
      feature.addEventListener('focusin', focusIn); feature.addEventListener('focusout', focusOut)
      document.addEventListener('visibilitychange', sync)
      sync()
    },
    dispose() {
      mounted = false; stop(); observer.disconnect()
      feature.removeEventListener('mouseenter', enter); feature.removeEventListener('mouseleave', leave)
      feature.removeEventListener('focusin', focusIn); feature.removeEventListener('focusout', focusOut)
      document.removeEventListener('visibilitychange', sync)
    },
  }
}
