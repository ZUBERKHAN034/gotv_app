import { beginMove, Order } from './reorder'
import { Catalog } from '../catalog'
import { Free } from '../free'
import { clear, h, icon, brandMark } from '../dom'
import { focusFirst, focused, install, setFocus, setRoot } from '../nav/focus'
import type { Action } from '../nav/keys'
import { Platform } from '../platform'
import { Store } from '../store'
import { presetOf } from '../playlist-sources'
import { countryFlag, countryName } from '../countries'
import { GENRES, LANGUAGES } from '../types'

/** Bump when the disclaimer wording changes, to ask everyone again. */
export const DISCLAIMER_VERSION = 1
export const DISCLAIMER_TEXT = 'GO TV is a media player only. It does not host, store or provide any content. GO TV is not affiliated with any broadcaster, channel or content provider, including Jio, and does not endorse the use of illegal content sources. Free channels come from public playlists, and Jio channels appear only if you sign in with your own subscription. You are responsible for what you watch.'

export type Name = 'rename' | 'login' | 'language' | 'country' | 'home' | 'jiotv' | 'freetv' | 'hd' | 'guide' | 'favs' | 'search' | 'settings' | 'playlist' | 'freeguide' | 'player' | 'disclaimer'

export interface Screen {
  el: HTMLElement
  mount?(): void
  beforeLeave?(next: Name): Promise<void>
  keepAlive?(): boolean
  unmount?(): void
  /** Return true if handled; otherwise the default applies (leave to Home, or the exit dialog on Home). */
  onBack?(): boolean
  onKey?(a: Action, e: KeyboardEvent): boolean
}

const factories: { [n: string]: (p: any) => Screen } = {}
let dialogEl: HTMLElement | null = null
let dialogReturn: HTMLElement | null = null
let leaving = false
let playerViewNavigationPending = false
let pendingNavigation: { name: Name; params?: any } | null = null
let backgroundPlayer: { screen: Screen; params?: any } | null = null

function playerHost(): HTMLElement {
  let host = document.getElementById('player-host')
  if (!host) { host = h('div', { id: 'player-host' }); document.body.appendChild(host) }
  return host
}

export const App = {
  name: '' as Name | '', params: undefined as any, screen: null as Screen | null,
  register(name: Name, f: (p: any) => Screen) { factories[name] = f },

  go(name: Name, params?: any) {
    if (new URLSearchParams(location.search).has('playerView') && name !== 'player') {
      if (playerViewNavigationPending) return
      playerViewNavigationPending = true
      window.goTvDesktop.beginPlayerViewNavigation()
      let timeout = 0
      const preparation = Promise.resolve().then(() => this.screen?.beforeLeave?.(name)).catch(() => {})
      const deadline = new Promise<void>((resolve) => { timeout = window.setTimeout(resolve, 2500) })
      void Promise.race([preparation, deadline])
        .then(() => window.goTvDesktop.navigateFromPlayerView(name, params))
        .catch((error) => console.error('Could not leave player view', error))
        .finally(() => { clearTimeout(timeout); playerViewNavigationPending = false })
      return
    }
    if (!new URLSearchParams(location.search).has('playerView') && name === 'player') {
      void window.goTvDesktop.openPlayerView({ ...params, viewCatalog: {
        free: Catalog.freeChannels(), jio: Catalog.playableChannels(),
      } }).catch((error) => {
        console.error('Could not open player view', error)
        this.goNow('player', params)
      })
      return
    }
    if (leaving) { pendingNavigation = { name, params }; return }
    if (backgroundPlayer && name === 'player') {
      leaving = true
      pendingNavigation = { name, params }
      const old = backgroundPlayer
      const stop = old.screen.beforeLeave ? old.screen.beforeLeave('player') : Promise.resolve()
      void stop.catch(() => {}).then(() => {
        old.screen.unmount?.()
        old.screen.el.remove()
        if (backgroundPlayer === old) backgroundPlayer = null
        leaving = false
        const next = pendingNavigation
        pendingNavigation = null
        if (next) this.goNow(next.name, next.params)
      })
      return
    }
    if (this.screen?.beforeLeave) {
      const previous = this.screen
      const beforeLeave = previous.beforeLeave!
      leaving = true
      pendingNavigation = { name, params }
      void beforeLeave(name).catch(() => {}).then(() => {
        leaving = false
        const next = pendingNavigation
        pendingNavigation = null
        if (next && this.screen === previous) this.goNow(next.name, next.params)
      })
      return
    }
    this.goNow(name, params)
  },

  goNow(name: Name, params?: any) {
    if (this.screen?.keepAlive?.() && this.name === 'player' && name !== 'player') {
      backgroundPlayer = { screen: this.screen, params: this.params }
      playerHost().classList.add('background')
    } else if (this.screen?.unmount) this.screen.unmount()
    if (this.name === 'player' && !backgroundPlayer) this.screen?.el.remove()
    closeDialog()
    const host = document.getElementById('app')!
    clear(host)
    this.name = name; this.params = params
    if (!new URLSearchParams(location.search).has('playerView')) window.goTvDesktop.setMainScreen(name)
    const s = factories[name](params)
    this.screen = s
    if (name === 'player') {
      const player = playerHost()
      player.replaceChildren(s.el)
      player.classList.remove('background')
    } else host.appendChild(s.el)
    setRoot(s.el); setFocus(null)
    if (s.mount) s.mount()
  },

  restoreBackgroundPlayer() {
    const old = backgroundPlayer
    if (!old) return false
    backgroundPlayer = null
    this.screen?.unmount?.()
    closeDialog()
    const host = document.getElementById('app')!
    clear(host)
    this.name = 'player'; this.params = old.params; this.screen = old.screen
    playerHost().classList.remove('background')
    setRoot(old.screen.el); setFocus(null)
    return true
  },

  stopBackgroundPlayer() {
    const old = backgroundPlayer
    if (!old) return false
    backgroundPlayer = null
    old.screen.unmount?.()
    old.screen.el.remove()
    return true
  },

  /** The first screen to show for the current sign-in state. */
  /** [launch]: the app is starting, so it opens on the tab chosen in Settings, Startup (Back then goes to Home). */
  home(launch = false) {
    if (Store.disclaimerV < DISCLAIMER_VERSION) { this.go('disclaimer'); return }
    if (!Store.hasAccess) Store.freeOnly = true // Jio sign-in lives in Settings; there is no sign-in screen at start
    if (!Store.countryDone) {
      if (!Store.langsDone) { this.go('country'); return }
      const saved = presetOf(Store.playlistUrl)?.code
      Store.setCountry(saved || 'in') // existing installs keep their chosen playlist country
    }
    const playlistCountry = presetOf(Store.playlistUrl)?.code
    if (playlistCountry && playlistCountry !== Store.countryCode) Store.setCountry(playlistCountry)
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

  startPlayerView(params: any) {
    install({
      onBack: () => { const s = this.screen; if (s?.onBack?.()) return true; this.go('home'); return true },
      onKey: (a, e) => !!this.screen?.onKey?.(a, e),
    })
    this.goNow('player', params)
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

function languageDescription(): string {
  const selected = Store.jioAvailable ? Store.langs.map((id) => LANGUAGES[id]).filter(Boolean) : Store.freeLangs
  return selected.length === 0 ? 'All languages' : selected.length === 1 ? selected[0] : 'Multiple languages'
}

function categoryDescription(): string {
  const selected = Store.genres.map((id) => GENRES.find(([genreId]) => genreId === id)?.[1]).filter((name): name is string => !!name)
  return selected.length === 0 ? 'All categories' : selected.length === 1 ? selected[0] : 'Multiple categories'
}

export function makeHeader(active: Name): Header {
  const inIndia = Store.jioAvailable
  const pill = (label: string | null, ic: string | null, to: Name) => {
    const el = h('div', { class: 'pill' + (to === active ? ' on' : '') + (ic ? ' icon' : ''), f: true, 'data-tab': to, onclick: () => { if (to !== active) App.go(to) } }, ic ? icon(ic, 24) : label)
    // Hold OK on a tab to move it with Left/Right; the search button stays first and the order is remembered.
    if (!ic) el.addEventListener('vhold', () => beginMove(el, 'x', 1, () => Order.save('tabs', Array.prototype.slice.call(nav.children, 1).map((c: HTMLElement) => c.getAttribute('data-tab') || ''))))
    return el
  }
  const nav: HTMLElement = h('div', { class: 'nav' }, pill(null, 'search', 'search'), navTabs().map((i) => pill(i[0], null, i[1])))
  const status = h('span', { class: 'status', role: 'status', 'aria-live': 'polite' })
  const categoryChoice = categoryDescription()
  const category = h('div', { class: 'circle header-shortcut', f: true, 'aria-label': `Choose home categories. Current: ${categoryChoice}`, 'data-tooltip': `Choose categories · ${categoryChoice}`, onclick: () => App.go('language', { first: false, categories: true, returnTo: active }) }, icon('categories', 24))
  const languageChoice = languageDescription()
  const language = h('div', { class: 'circle header-shortcut', f: true, 'aria-label': `Choose channel languages. Current: ${languageChoice}`, 'data-tooltip': `Choose languages · ${languageChoice}`, onclick: () => App.go('language', { first: false, returnTo: active }) }, icon('language', 24))
  const country = h('div', { class: 'circle header-country header-shortcut', f: true, 'aria-label': `Choose country for Free TV. Current: ${countryName(Store.countryCode)}`, 'data-tooltip': `Choose country · ${countryName(Store.countryCode)}`, onclick: () => App.go('playlist', { returnTo: active }) }, countryFlag(Store.countryCode))
  const actionLabel = inIndia ? (Store.loggedIn ? 'Jio TV account' : 'Connect Jio TV') : 'Refresh Free TV channels'
  const headerAction = h('div', { class: 'circle', f: true,
    'aria-label': actionLabel, 'data-tooltip': actionLabel,
    onclick: () => { if (inIndia) { if (Store.loggedIn) App.go('settings', { cat: 2 }); else App.go('login', { returnTo: active }) } else if (!Free.loading) { Catalog.start(true); update() } } },
    inIndia && !Store.loggedIn
      ? h('span', { class: 'jio-tv-mark', 'aria-hidden': 'true' }, h('span', { class: 'jio-tv-screen' }, h('span', { class: 'jio-tv-play' })))
      : icon(inIndia ? 'account' : 'refresh', 24))
  const actionGroup = h('div', { class: 'header-refresh' }, headerAction, status)
  const update = () => {
    status.textContent = !inIndia && Free.loading ? 'Refreshing Free TV…' : ''
    status.style.display = !inIndia && Free.loading ? '' : 'none'
    headerAction.classList.toggle('spin', !inIndia && Free.loading)
  }
  update()
  const el = h('div', { class: 'header' },
    h('div', { class: 'brand' }, brandMark(40), 'GO TV'),
    nav,
    h('div', { class: 'hright' }, country, language, category, actionGroup, h('div', { class: 'circle header-shortcut', f: true, 'aria-label': 'Open settings', 'data-tooltip': 'Open settings', onclick: () => App.go('settings') }, icon('settings', 24))))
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
/** Keep the launch animation visible while startup work runs, with a short upper bound. */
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
  let painted = false
  let shownLongEnough = false
  let ready = !Store.loggedIn || !Store.jioAvailable
  let finished = false
  let deadline = 0
  let removeServiceListener: (() => void) | null = null
  const finish = () => {
    if (finished || !painted || !shownLongEnough || !ready) return
    finished = true
    window.clearTimeout(deadline)
    removeServiceListener?.()
    launch.classList.add('is-leaving')
    window.setTimeout(next, 260)
  }
  if (!ready) {
    // A slow or unavailable Jio service must not hold up Free TV or Settings.
    removeServiceListener = window.goTvDesktop.onServiceState((state) => {
      if (state.running || state.error) { ready = true; finish() }
    })
    void window.goTvDesktop.getRuntime().then((runtime) => {
      if (runtime.service.running || runtime.service.error) { ready = true; finish() }
    }).catch(() => { ready = true; finish() })
  }
  window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
    painted = true
    window.setTimeout(() => { shownLongEnough = true; finish() }, 1_450)
    if (!ready) deadline = window.setTimeout(() => { ready = true; finish() }, 2_000)
  }))
}
