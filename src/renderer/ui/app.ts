import { beginMove, Order } from './reorder'
import { Catalog } from '../catalog'
import { clear, h, icon, brandMark } from '../dom'
import { focusFirst, focused, install, setFocus, setRoot } from '../nav/focus'
import type { Action } from '../nav/keys'
import { Platform } from '../platform'
import { Store } from '../store'
import { presetOf } from '../playlist-sources'
import { countryFlag, countryName } from '../countries'

/** Bump when the disclaimer wording changes, to ask everyone again. */
export const DISCLAIMER_VERSION = 1
export const DISCLAIMER_TEXT = 'GO TV is a media player only. It does not host, store or provide any content. GO TV is not affiliated with any broadcaster, channel or content provider, including Jio, and does not endorse the use of illegal content sources. Free channels come from public playlists, and Jio channels appear only if you sign in with your own subscription. You are responsible for what you watch.'

export type Name = 'rename' | 'login' | 'language' | 'country' | 'home' | 'jiotv' | 'freetv' | 'hd' | 'guide' | 'favs' | 'search' | 'settings' | 'playlist' | 'freeguide' | 'player' | 'disclaimer'

export interface Screen {
  el: HTMLElement
  mount?(): void
  unmount?(): void
  /** Return true if handled; otherwise the default applies (leave to Home, or the exit dialog on Home). */
  onBack?(): boolean
  onKey?(a: Action, e: KeyboardEvent): boolean
}

const factories: { [n: string]: (p: any) => Screen } = {}
let dialogEl: HTMLElement | null = null
let dialogReturn: HTMLElement | null = null

export const App = {
  name: '' as Name | '', params: undefined as any, screen: null as Screen | null,
  register(name: Name, f: (p: any) => Screen) { factories[name] = f },

  go(name: Name, params?: any) {
    if (this.screen && this.screen.unmount) this.screen.unmount()
    closeDialog()
    const host = document.getElementById('app')!
    clear(host)
    this.name = name; this.params = params
    const s = factories[name](params)
    this.screen = s
    host.appendChild(s.el); setRoot(s.el); setFocus(null)
    if (s.mount) s.mount()
  },

  /** The first screen to show for the current sign-in state. */
  /** [launch]: the app is starting, so it opens on the tab chosen in Settings, Startup (Back then goes to Home). */
  home(launch = false) {
    if (Store.disclaimerV < DISCLAIMER_VERSION) { this.go('disclaimer'); return }
    if (!Store.hasAccess) Store.freeOnly = true // Jio sign-in lives in Settings; there is no sign-in screen at start
    if (!Store.countryDone) {
      if (!Store.langsDone) { this.go('country'); return }
      const saved = presetOf(Store.playlistUrl)?.code
      Store.setCountry(saved && saved !== 'all' ? saved : 'in') // existing installs keep their chosen country
    }
    if (!Store.langsDone) this.go('language', { first: true })
    else this.go(launch ? startTab() : 'home')
  },

  start() {
    install({
      onBack: () => {
        if (dialogEl) { closeDialog(); return true }
        const s = this.screen
        if (s && s.onBack && s.onBack()) return true
        if (this.name === 'home') exitDialog(); else if (this.name !== 'login') this.go('home')
        return true
      },
      onKey: (a, e) => (dialogEl ? false : !!(this.screen && this.screen.onKey && this.screen.onKey(a, e))),
    })
    splash(() => this.home(true))
  },
}

// ------------------------------------------------------------------ header
export interface Header { el: HTMLElement; update(): void; firstFocus: HTMLElement }

/** The header tabs this viewer has, in their saved order. Free-only mode has no Jio channels or guide. */
export function navTabs(): Array<[string, Name]> {
  const jio = Store.loggedIn && Store.jioAvailable
  const items: Array<[string, Name]> = [['Home', 'home'], ['Jio TV', 'jiotv'], ['Free TV', 'freetv'], ['HD', 'hd'], ['Guide', 'guide'], ['Favourites', 'favs']]
  return Order.arrange(items.filter((i) => jio || i[1] !== 'jiotv'), 'tabs', (i) => i[1])
}

/** The tab to open on: the one chosen in Settings, or Home while that one isn't available (Jio TV when signed out). */
export function startTab(): Name { const t = navTabs().filter((i) => i[1] === Store.startTab)[0]; return t ? t[1] : 'home' }

export function makeHeader(active: Name): Header {
  const jioConnected = Store.loggedIn && Store.jioAvailable
  const pill = (label: string | null, ic: string | null, to: Name) => {
    const el = h('div', { class: 'pill' + (to === active ? ' on' : '') + (ic ? ' icon' : ''), f: true, 'data-tab': to, onclick: () => { if (to !== active) App.go(to) } }, ic ? icon(ic, 24) : label)
    // Hold OK on a tab to move it with Left/Right; the search button stays first and the order is remembered.
    if (!ic) el.addEventListener('vhold', () => beginMove(el, 'x', 1, () => Order.save('tabs', Array.prototype.slice.call(nav.children, 1).map((c: HTMLElement) => c.getAttribute('data-tab') || ''))))
    return el
  }
  const nav: HTMLElement = h('div', { class: 'nav' }, pill(null, 'search', 'search'), navTabs().map((i) => pill(i[0], null, i[1])))
  const status = h('span', { class: 'status', role: 'status', 'aria-live': 'polite' })
  const clock = h('span', { class: 'clock' })
  const country = active === 'home' ? h('span', { class: 'header-country', role: 'img', 'aria-label': countryName(Store.countryCode) }, countryFlag(Store.countryCode)) : null
  const refresh = h('div', { class: 'circle' + (jioConnected ? '' : ' connect-jio'), f: true,
    'aria-label': jioConnected ? 'Refresh Jio TV channels' : 'Connect Jio TV',
    onclick: () => { if (jioConnected) { Catalog.start(true); update() } else App.go('login', { add: false }) } },
    icon(jioConnected ? 'refresh' : 'accountAdd', 24), jioConnected ? null : h('span', null, 'Connect Jio TV'))
  const refreshGroup = h('div', { class: 'header-refresh' + (jioConnected ? '' : ' connect-jio-group') }, refresh, status)
  const tick = () => { const d = new Date(); let hh = d.getHours(); const ap = hh >= 12 ? 'PM' : 'AM'; hh = hh % 12 || 12; clock.textContent = hh + ':' + ('0' + d.getMinutes()).slice(-2) + ' ' + ap }
  tick(); const iv = window.setInterval(() => { if (!document.body.contains(clock)) clearInterval(iv); else tick() }, 15000)
  const update = () => {
    status.textContent = jioConnected && Catalog.scanning ? `Checking ${Catalog.scanned}/${Catalog.all.length}` : ''
    status.style.display = jioConnected && Catalog.scanning ? '' : 'none'
    if (jioConnected && Catalog.scanning) refresh.classList.add('spin'); else refresh.classList.remove('spin')
  }
  update()
  const el = h('div', { class: 'header' },
    h('div', { class: 'brand' }, brandMark(40), 'GO TV'),
    nav,
    h('div', { class: 'hright' }, clock, country, Store.jioAvailable ? refreshGroup : null, h('div', { class: 'circle', f: true, onclick: () => App.go('settings') }, icon('settings', 24))))
  return { el, update, firstFocus: nav.children[1] as HTMLElement }
}

// ------------------------------------------------------------------ dialogs
export function closeDialog() {
  if (!dialogEl) return
  dialogEl.parentNode && dialogEl.parentNode.removeChild(dialogEl)
  dialogEl = null
  if (App.screen) setRoot(App.screen.el)
  if (dialogReturn && document.body.contains(dialogReturn)) setFocus(dialogReturn); dialogReturn = null
}

/** Modal with two buttons; the first (Cancel) has focus so a stray OK can't confirm. */
export function dialog(title: string, message: string, cancelLabel: string, okLabel: string, onOk: () => void) {
  closeDialog()
  dialogReturn = focused()
  const cancel = h('div', { class: 'btn', f: true, onclick: () => closeDialog() }, cancelLabel)
  const ok = h('div', { class: 'btn', f: true, onclick: () => { closeDialog(); onOk() } }, okLabel)
  dialogEl = h('div', { class: 'dlg-bg' }, h('div', { class: 'dlg' }, h('h3', null, title), h('p', null, message), h('div', { class: 'bs' }, cancel, ok)))
  document.getElementById('app')!.appendChild(dialogEl)
  setRoot(dialogEl); setFocus(cancel)
}

/** A short list of choices over the screen (the hold-OK menu of a favourite). Back closes it. */
export function menu(head: HTMLElement, options: Array<{ label: string; bad?: boolean; act: () => void }>) {
  closeDialog()
  dialogReturn = focused()
  const rows = options.map((o) => h('div', { class: 'btn mrow' + (o.bad ? ' bad' : ''), f: true, onclick: () => { closeDialog(); o.act() } }, o.label))
  dialogEl = h('div', { class: 'dlg-bg' }, h('div', { class: 'dlg menu' }, head, rows))
  document.getElementById('app')!.appendChild(dialogEl)
  setRoot(dialogEl); setFocus(rows[0])
}

export function exitDialog() { dialog('Exit the app?', "You'll need to reopen it to keep watching.", 'Cancel', 'Exit', () => Platform.exit()) }

export { focusFirst }

// ------------------------------------------------------------------ splash
/** GO TV's launch animation, then [next]. */
function splash(next: () => void) {
  const host = document.getElementById('app')!
  clear(host)
  const launch = h('div', { class: 'splash go-splash', role: 'status', 'aria-label': 'Starting GO TV' },
    h('div', { class: 'go-splash-sweep', 'aria-hidden': 'true' }),
    h('div', { class: 'go-splash-content' },
      h('div', { class: 'go-splash-lockup' },
        h('div', { class: 'go-splash-mark' }, brandMark(148)),
        h('div', { class: 'go-splash-wordmark' },
          h('div', { class: 'go-splash-kicker' }, 'LIVE TELEVISION'),
          h('div', { class: 'go-splash-title' }, 'GO TV'),
          h('div', { class: 'go-splash-rule', 'aria-hidden': 'true' }))),
      h('div', { class: 'go-splash-status' },
        h('span', { class: 'go-splash-status-text' }, 'Getting your channels ready'))))
  host.appendChild(launch)
  window.setTimeout(() => launch.classList.add('is-leaving'), 2_180)
  window.setTimeout(next, 2_450)
}
