import { h, icon } from '../dom'
import { Catalog, Epg } from '../catalog'
import { enableCardPreview } from './card-preview'
import { focused, setFocus } from '../nav/focus'
import { Free } from '../free'
import { LANGUAGES, type Channel } from '../types'
import { PremiumAccess } from '../premium-access'

/** Shared building blocks: generated artwork, channel logo, LIVE badge, cards and the virtualised channel list. */

function hash(s: string): number { let x = 0; for (let i = 0; i < s.length; i++) x = (x * 31 + s.charCodeAt(i)) | 0; return Math.abs(x) }

/** Gradient artwork chosen per channel (the service provides no stills). */
export function artBg(id: string): string {
  const a = hash(id) % 360, b = (a + 60 + (hash(id + 'x') % 90)) % 360
  return `radial-gradient(ellipse at 28% 30%,hsla(${a},70%,45%,.55),rgba(0,0,0,0) 60%),radial-gradient(ellipse at 78% 70%,hsla(${b},65%,40%,.5),rgba(0,0,0,0) 62%),linear-gradient(135deg,hsl(${a},35%,14%),hsl(${b},40%,9%))`
}

export function logoBox(ch: Channel, size = 56): HTMLElement {
  const el = h('div', { class: 'logo', style: { width: size + 'px', height: size + 'px' } })
  const initials = ch.name.replace(/[^A-Za-z0-9 ]/g, '').split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || 'TV'
  if (ch.logo) {
    const img = h('img', { src: ch.logo, alt: '' }) as HTMLImageElement
    img.onerror = () => { img.remove(); el.insertBefore(document.createTextNode(initials), el.firstChild) }
    el.appendChild(img)
  } else el.appendChild(document.createTextNode(initials))
  if (ch.premium) { const c = h('span', { class: 'crown' }); c.appendChild(icon('crown', Math.min(32, Math.max(16, Math.round(size / 3))))); el.appendChild(c) }
  return el
}

const posterCards = new Map<HTMLElement, Channel>()
const posterObserver = new IntersectionObserver((entries) => {
  for (const entry of entries) {
    if (!entry.isIntersecting) continue
    const card = entry.target as HTMLElement
    posterObserver.unobserve(card)
    const channel = posterCards.get(card)
    posterCards.delete(card)
    if (!channel) continue
    Epg.load(channel.id).then((programmes) => {
      if (!card.isConnected) return
      const poster = (Epg.now(programmes) || programmes.find((item) => item.start > Date.now()))?.poster
      if (!poster) return
      const image = new Image()
      image.onload = () => {
        if (!card.isConnected) return
        card.style.backgroundImage = 'linear-gradient(180deg,rgba(7,8,10,.1),rgba(7,8,10,.22)),url("' + poster + '")'
        card.style.backgroundSize = 'cover'
        card.style.backgroundPosition = 'center'
        card.classList.add('has-poster')
      }
      image.src = poster
    })
  }
})
function observePoster(card: HTMLElement, channel: Channel) {
  // Clear cards removed by normal rerenders before adding more work.
  if (posterCards.size > 100) for (const pending of posterCards.keys()) {
    if (!pending.isConnected) { posterObserver.unobserve(pending); posterCards.delete(pending) }
  }
  posterCards.set(card, channel)
  posterObserver.observe(card)
}

export const liveBadge = () => h('span', { class: 'live' }, 'LIVE')
export const sourceBadge = (ch: Channel) => h('span', { class: 'source-badge ' + (ch.url ? 'free-source' : 'jio-source') }, ch.url ? 'Free TV' : 'Jio TV')

const premiumBadges = new WeakMap<HTMLElement, { channel: Channel; paint: () => void }>()
const pendingPremiumBadges = new Set<HTMLElement>()
const premiumObserver = new IntersectionObserver((entries) => {
  for (const entry of entries) {
    if (!entry.isIntersecting) continue
    const badge = entry.target as HTMLElement
    premiumObserver.unobserve(badge)
    pendingPremiumBadges.delete(badge)
    const entryData = premiumBadges.get(badge)
    if (entryData && badge.isConnected) void PremiumAccess.check(entryData.channel).then(entryData.paint)
  }
})

/** Premium plan result plus the same Free TV match used by playback fallback. */
export function premiumBadge(ch: Channel): HTMLElement {
  const badge = h('span', { class: 'premium-access', role: 'img' })
  const paint = () => {
    const entitlement = PremiumAccess.cached(ch.id)
    const freeMatch = !!Catalog.freeTwinOf(ch.id)
    const state = entitlement === 'entitled' ? 'on-plan'
      : freeMatch ? 'free-match'
      : entitlement === 'not-entitled' ? 'not-in-plan'
      : entitlement === 'unknown' ? 'unverified' : 'checking'
    const label = state === 'on-plan' ? 'On plan' : state === 'free-match' ? 'Free TV match'
      : state === 'not-in-plan' ? 'Not on plan' : state === 'unverified' ? 'Unverified' : 'Checking plan'
    const detail = state === 'on-plan' ? 'Included in your Jio TV plan.'
      : state === 'free-match' ? `${entitlement === 'not-entitled' ? 'Not in your Jio TV plan. ' : ''}A matching Free TV playlist entry exists; its stream may be offline.`
      : state === 'not-in-plan' ? 'Not included in your Jio TV plan and no matching Free TV entry was found.'
      : state === 'unverified' ? 'Could not verify access to this premium Jio TV channel.'
      : 'Checking access to this premium Jio TV channel.'
    badge.className = 'premium-access premium-' + state
    badge.textContent = label
    badge.title = detail
    badge.setAttribute('aria-label', `${label}. ${detail}`)
  }
  premiumBadges.set(badge, { channel: ch, paint })
  paint()
  if (pendingPremiumBadges.size > 100) for (const stale of pendingPremiumBadges) {
    if (!stale.isConnected) { premiumObserver.unobserve(stale); pendingPremiumBadges.delete(stale) }
  }
  pendingPremiumBadges.add(badge)
  premiumObserver.observe(badge)
  return badge
}

/** Repaint visible badges when the Free TV playlist finishes loading. */
export function refreshPremiumBadges(root: ParentNode): void {
  root.querySelectorAll<HTMLElement>('.premium-access').forEach((badge) => premiumBadges.get(badge)?.paint())
}

export function progressBar(frac: number): HTMLElement { const b = h('div', { class: 'bar' }, h('i')); (b.firstChild as HTMLElement).style.width = Math.max(0, Math.min(1, frac)) * 100 + '%'; return b }

/** A channel card for strips and grids. [onHold] toggles the favourite. */
export function card(ch: Channel, sub: string, onOpen: () => void, onHold: () => void, tall = false): HTMLElement {
  const star = h('span', { class: 'star' }, icon('star', 26))
  const upd = () => { star.style.display = Catalog.isFav(ch.id) ? '' : 'none' }
  upd()
  const artLogo = logoBox(ch, 124); artLogo.classList.add('card-art-logo')
  const el = h('div', { class: 'card' + (tall ? ' tall' : ''), f: true, style: { background: artBg(ch.id) }, onclick: onOpen, onvhold: () => { onHold(); upd() } },
    h('div', { class: 'shade' }), artLogo, h('div', { class: 'card-badges' }, liveBadge(), sourceBadge(ch), ch.premium && !ch.url ? premiumBadge(ch) : null), star,
    h('div', { class: 'foot' }, logoBox(ch, 48), h('div', { class: 't' }, h('div', { class: 'a1' }, Catalog.label(ch)), h('div', { class: 'a2' }, sub))))
  observePoster(el, ch)
  enableCardPreview(el, ch)
  return el
}

/**
 * Fixed-row-height list that only renders the rows on screen, so 850 channels stay smooth on a TV.
 * Up/Down step row by row (focus can never leak into another column); Down on the last row stays put; Up on the first row returns false.
 */
export class VList<T> {
  el: HTMLElement
  private inner: HTMLElement
  items: T[] = []
  index = 0
  private offset = 0
  private rows = new Map<number, HTMLElement>()
  private resizeObserver: ResizeObserver
  constructor(private o: { rowH: number; render: (item: T, i: number) => HTMLElement; onFocus?: (item: T, i: number) => void; onOpen: (item: T, i: number) => void; onHold?: (item: T, i: number) => void }) {
    this.inner = h('div', { class: 'inner' })
    this.el = h('div', { class: 'list' }, this.inner)
    this.el.addEventListener('wheel', (e) => { e.preventDefault(); this.scrollBy(e.deltaY) }, { passive: false })
    this.resizeObserver = new ResizeObserver(() => { this.clamp(); this.draw() })
    this.resizeObserver.observe(this.el)
  }
  destroy() { this.resizeObserver.disconnect() }
  private get viewH() { return this.el.clientHeight || 760 }

  setItems(items: T[], key?: (t: T) => string) {
    const cur = this.items[this.index]
    // nothing changed (the scan fires often): leave the rows, and the focus, alone
    if (key && items.length === this.items.length && items.every((x, i) => key(x) === key(this.items[i]))) return
    const had = !!focused() && this.contains(focused())
    this.items = items
    if (key && cur) { const k = key(cur); const i = items.findIndex((x) => key(x) === k); this.index = i >= 0 ? i : 0 } else this.index = Math.min(this.index, Math.max(0, items.length - 1))
    this.inner.style.height = items.length * this.o.rowH + 'px'
    this.rows.forEach((r) => r.parentNode && r.parentNode.removeChild(r)); this.rows.clear()
    this.clamp(); this.draw()
    if (had) { const r = this.rows.get(this.index); if (r) setFocus(r) } // rebuilt rows must not drop the user's focus
  }

  private clamp() {
    const top = this.index * this.o.rowH, bottom = top + this.o.rowH + 8
    if (top < this.offset) this.offset = top
    if (bottom > this.offset + this.viewH) this.offset = bottom - this.viewH
    this.offset = Math.max(0, Math.min(this.offset, Math.max(0, this.items.length * this.o.rowH - this.viewH)))
    this.inner.style.transform = `translateY(${-this.offset}px)`
  }

  private scrollBy(delta: number) {
    const hasFocus = !!focused() && this.el.contains(focused()!)
    const max = Math.max(0, this.items.length * this.o.rowH - this.viewH)
    this.offset = Math.max(0, Math.min(max, this.offset + delta))
    this.inner.style.transform = `translateY(${-this.offset}px)`
    this.draw()
    const visibleIndex = Math.max(0, Math.min(this.items.length - 1, Math.floor(this.offset / this.o.rowH)))
    if (hasFocus && this.items.length) this.focusIndex(visibleIndex, false)
  }

  private draw() {
    const rh = this.o.rowH
    const from = Math.max(0, Math.floor(this.offset / rh) - 3), to = Math.min(this.items.length - 1, Math.ceil((this.offset + this.viewH) / rh) + 3)
    this.rows.forEach((r, i) => { if (i < from || i > to) { r.parentNode && r.parentNode.removeChild(r); this.rows.delete(i) } })
    for (let i = from; i <= to; i++) {
      if (this.rows.has(i)) continue
      const r = this.o.render(this.items[i], i)
      r.style.top = i * rh + 4 + 'px'; r.setAttribute('data-f', ''); r.classList.add('row')
      r.classList.toggle('selected', i === this.index)
      r.addEventListener('click', () => { this.index = i; this.o.onOpen(this.items[i], i) })
      r.addEventListener('vhold', () => { if (this.o.onHold) this.o.onHold(this.items[i], i) })
      r.addEventListener('vfocus', () => {
        this.index = i
        this.rows.forEach((row, rowIndex) => row.classList.toggle('selected', rowIndex === i))
        this.o.onFocus && this.o.onFocus(this.items[i], i)
      })
      r.addEventListener('pointerenter', () => {
        if (document.documentElement.classList.contains('desktop-ui')) setFocus(r)
      })
      this.inner.appendChild(r); this.rows.set(i, r)
    }
  }

  /** Re-render the rows currently on screen (e.g. after the guide loads or a star changes). */
  refresh() { this.rows.forEach((r) => r.parentNode && r.parentNode.removeChild(r)); this.rows.clear(); this.draw(); this.focusIndex(this.index, false) }

  focusIndex(i: number, scroll = true) {
    if (!this.items.length) return
    this.index = Math.max(0, Math.min(i, this.items.length - 1))
    if (scroll) this.clamp(); this.draw()
    const r = this.rows.get(this.index)
    if (r) setFocus(r)
  }
  get focusedRow(): HTMLElement | undefined { return this.rows.get(this.index) }
  contains(el: Element | null): boolean { return !!el && this.el.contains(el) }

  /** true = handled (stay in the list). */
  step(dir: 'up' | 'down'): boolean {
    if (dir === 'down') { if (this.index < this.items.length - 1) this.focusIndex(this.index + 1); return true }
    if (this.index > 0) { this.focusIndex(this.index - 1); return true }
    return false
  }
}

export function sleep(ms: number) { return new Promise<void>((r) => setTimeout(r, ms)) }
export const fmtTime = (t: number) => { const d = new Date(t); let hh = d.getHours(); const m = d.getMinutes(); const ap = hh >= 12 ? 'PM' : 'AM'; hh = hh % 12 || 12; return hh + ':' + (m < 10 ? '0' : '') + m + ' ' + ap }
/** Language (Jio) or category (free) name of a channel's lang value. */
export const langName = (id: number) => (id < 0 ? Free.catName(id) : LANGUAGES[id] || 'Other')
