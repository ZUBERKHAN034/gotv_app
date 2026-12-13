import { h } from '../dom'

/** Fullscreen-only caption controls; windowed Windows keeps its native title bar. */
export function installWindowsChrome(api = window.goTvDesktop): () => void {
  if (!document.documentElement.classList.contains('windows-desktop')) return () => {}
  let enabled = false, hideTimer = 0, disposed = false, receivedState = false
  const edge = h('div', { class: 'windows-caption-edge', 'aria-hidden': 'true' })
  const controls = h('div', { class: 'windows-caption-actions' })
  const bar = h('div', { class: 'windows-caption-bar', role: 'toolbar', 'aria-label': 'Window controls' },
    h('span', { class: 'windows-caption-title' }, 'GO TV'), controls)
  const host = h('div', { class: 'windows-caption', hidden: true }, edge, bar)
  const buttons: HTMLElement[] = []
  const actions = [
    ['minimize', 'Minimize', 'M3 12h14'],
    ['restore', 'Exit fullscreen (F11)', 'M6 3h11v11M3 6h11v11H3z'],
    ['close', 'Close', 'M4 4l12 12M16 4 4 16'],
  ] as const
  for (const [action, label, path] of actions) {
    const button = h('button', { type: 'button', class: `windows-caption-button ${action}`, title: label,
      'aria-label': label, onclick: () => { void api.windowAction(action).catch(() => {}) } })
    // Simple Windows caption glyphs remain crisp without creating glass surfaces.
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    svg.setAttribute('viewBox', '0 0 20 20'); svg.setAttribute('aria-hidden', 'true')
    const shape = document.createElementNS('http://www.w3.org/2000/svg', 'path')
    shape.setAttribute('d', path); svg.appendChild(shape); button.appendChild(svg)
    controls.appendChild(button); buttons.push(button)
  }
  function cancelHide() { window.clearTimeout(hideTimer); hideTimer = 0 }
  function hide() {
    cancelHide()
    if (bar.contains(document.activeElement)) (document.activeElement as HTMLElement).blur()
    host.classList.remove('is-visible')
    bar.inert = true
    bar.setAttribute('aria-hidden', 'true')
  }
  function show() {
    if (!enabled) return
    cancelHide()
    host.classList.add('is-visible')
    bar.inert = false
    bar.setAttribute('aria-hidden', 'false')
  }
  function leave() {
    cancelHide()
    if (bar.contains(document.activeElement)) return
    hideTimer = window.setTimeout(hide, 350)
  }
  function focusOut() { queueMicrotask(() => { if (!disposed) leave() }) }
  function state(value: { available: boolean; fullscreen: boolean }) {
    if (disposed) return
    const next = value.available && value.fullscreen
    if (next === enabled) return
    enabled = next
    host.hidden = !enabled
    hide()
  }
  function keydown(event: KeyboardEvent) {
    if (!enabled) return
    if (event.key === 'F10' && !event.shiftKey && !event.ctrlKey && !event.altKey) {
      event.preventDefault(); event.stopPropagation(); show()
      window.requestAnimationFrame(() => {
        if (!disposed && enabled && host.classList.contains('is-visible')) buttons[0].focus({ preventScroll: true })
      })
    } else if (event.key === 'Escape' && host.classList.contains('is-visible')) {
      event.preventDefault(); event.stopPropagation(); hide()
    }
  }
  function pointerMove(event: PointerEvent) {
    if (!enabled || event.pointerType === 'touch') return
    if (event.clientY <= 10 || (event.clientY <= 38 && event.clientX >= window.innerWidth - 160)) show()
    else if (event.clientY > 38 && host.classList.contains('is-visible') && !hideTimer) leave()
  }
  function refreshState() { void api.getWindowChrome().then(state).catch(() => {}) }
  edge.addEventListener('pointerenter', show)
  edge.addEventListener('pointerdown', show)
  edge.addEventListener('pointerleave', leave)
  bar.addEventListener('pointerenter', show)
  bar.addEventListener('pointerleave', leave)
  bar.addEventListener('focusin', show)
  bar.addEventListener('focusout', focusOut)
  // Let native buttons handle Enter/Space without the app's channel navigation.
  bar.addEventListener('keydown', event => event.stopPropagation())
  bar.addEventListener('keyup', event => event.stopPropagation())
  document.addEventListener('keydown', keydown, true)
  document.addEventListener('pointermove', pointerMove, { passive: true, capture: true })
  window.addEventListener('blur', hide)
  window.addEventListener('focus', refreshState)
  const unsubscribe = api.onWindowChrome(value => { receivedState = true; state(value) })
  document.body.appendChild(host)
  hide()
  void api.getWindowChrome().then(value => { if (!receivedState) state(value) }).catch(() => {})
  void api.whenWindowShown().then(refreshState).catch(() => {})
  return () => {
    disposed = true; cancelHide(); unsubscribe()
    document.removeEventListener('keydown', keydown, true)
    document.removeEventListener('pointermove', pointerMove, true)
    window.removeEventListener('blur', hide)
    window.removeEventListener('focus', refreshState)
    host.remove()
  }
}
