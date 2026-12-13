import { h } from '../dom'
import { setFocus } from '../nav/focus'
import { Store } from '../store'
import { glassAction } from './glass'

/** Hover reveals navigation temporarily; only the button changes the saved layout. */
export function installSidebarToggle(screen: HTMLElement, sidebar: HTMLElement): () => void {
  let hidden = Store.str('sidebarHidden') === '1'
  let peeking = false, openTimer = 0, closeTimer = 0
  sidebar.id = 'library-sidebar'
  const edge = h('div', { class: 'sidebar-hover-edge', 'aria-hidden': 'true' })
  const control = glassAction('Hide sidebar', () => {
    cancelTimers()
    peeking = false
    hidden = !hidden
    Store.put('sidebarHidden', hidden ? '1' : '0')
    paint()
    control.button.focus({ preventScroll: true })
    setFocus(control.button)
  }, { icon: 'sidebar', iconOnly: true, className: 'round sidebar-toggle' })
  control.button.setAttribute('aria-controls', sidebar.id)
  function paint() {
    const visible = !hidden || peeking
    screen.classList.toggle('sidebar-hidden', hidden)
    screen.classList.toggle('sidebar-peek', hidden && peeking)
    sidebar.inert = !visible
    sidebar.setAttribute('aria-hidden', String(!visible))
    control.setLabel(hidden ? (peeking ? 'Keep sidebar open' : 'Show sidebar') : 'Hide sidebar')
    control.button.setAttribute('aria-expanded', String(visible))
  }
  function cancelTimers() {
    window.clearTimeout(openTimer); openTimer = 0
    window.clearTimeout(closeTimer); closeTimer = 0
  }
  function close() {
    cancelTimers()
    if (!peeking) return
    const restoreFocus = sidebar.contains(document.activeElement)
    peeking = false
    paint()
    if (restoreFocus) {
      control.button.focus({ preventScroll: true })
      setFocus(control.button)
    }
  }
  function enterEdge(event: PointerEvent) {
    if (!hidden || event.pointerType === 'touch') return
    cancelTimers()
    openTimer = window.setTimeout(() => {
      openTimer = 0
      peeking = true
      paint()
    }, 120)
  }
  function leave() {
    window.clearTimeout(openTimer); openTimer = 0
    if (!peeking || closeTimer) return
    closeTimer = window.setTimeout(() => {
      closeTimer = 0
      // Account menus are portalled outside the sidebar. Keep their anchor visible.
      if (!document.querySelector('[data-glass-popup]:not([data-state="closed"])')) close()
    }, 240)
  }
  function over(event: PointerEvent) {
    if (!peeking) return
    const target = event.target
    if (target instanceof Element && (sidebar.contains(target) || control.el.contains(target) || edge.contains(target)
      || target.closest('[data-glass-popup]'))) cancelTimers()
    else leave()
  }
  function keydown(event: KeyboardEvent) {
    if (event.key !== 'Escape' || !peeking || document.querySelector('[data-glass-popup]')) return
    close()
    event.preventDefault()
    event.stopPropagation()
  }
  edge.addEventListener('pointerenter', enterEdge)
  edge.addEventListener('pointerleave', leave)
  sidebar.addEventListener('pointerenter', cancelTimers)
  sidebar.addEventListener('pointerleave', leave)
  screen.addEventListener('pointerleave', leave)
  document.addEventListener('pointerover', over, { passive: true })
  document.addEventListener('keydown', keydown, true)
  window.addEventListener('blur', close)
  screen.append(edge, control.el)
  paint()
  return () => {
    cancelTimers()
    edge.removeEventListener('pointerenter', enterEdge)
    edge.removeEventListener('pointerleave', leave)
    sidebar.removeEventListener('pointerenter', cancelTimers)
    sidebar.removeEventListener('pointerleave', leave)
    screen.removeEventListener('pointerleave', leave)
    document.removeEventListener('pointerover', over)
    document.removeEventListener('keydown', keydown, true)
    window.removeEventListener('blur', close)
  }
}
