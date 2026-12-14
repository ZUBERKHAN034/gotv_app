import { onboardingArtwork } from './onboarding-artwork'
import { installSidebarToggle } from './sidebar'
import { LAUNCH_SWEEP } from './launch-transition'
import { captureLaunchSnapshot } from './launch-snapshot'
import { prepareSweepReveal, sweepFrom, sweepPage, warmStartupSweep } from '../components/liquid-glass/glass-sweep'
import { Order } from './reorder'
import { Catalog } from '../catalog'
import { Free } from '../free'
import { clear, h, icon } from '../dom'
import { focusFirst, focused, install, setFocus, setRoot } from '../nav/focus'
import type { Action } from '../nav/keys'
import { Platform } from '../platform'
import { Store } from '../store'
import { presetOf } from '../playlist-sources'
import { countryName } from '../countries'
import { LANGUAGES } from '../types'
import { installLiquidSurfaces, glassLaunchStatus, glassNavigation, glassConfirm, glassMenu, glassAction, glassPreferenceDialog, glassAccountFooter } from './glass'

/** Bump when the disclaimer wording changes, to ask everyone again. */
export const DISCLAIMER_VERSION = 1
export const DISCLAIMER_TEXT = 'This app is a media player only. It does not host, store or provide any content. It is not affiliated with any broadcaster, channel or content provider, including Jio, and does not endorse the use of illegal content sources. Free channels come from public playlists, and Jio channels appear only if you sign in with your own subscription. You are responsible for what you watch.'

export type Name = 'rename' | 'login' | 'language' | 'country' | 'home' | 'jiotv' | 'freetv' | 'hd' | 'genre' | 'guide' | 'favs' | 'search' | 'settings' | 'diagnostics' | 'playlist' | 'freeguide' | 'player' | 'disclaimer'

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
let dialogDispose: (() => void) | null = null
let utility: { host: HTMLElement; screen: Screen; name: Name; params: any; base: { name: Name; params: any }; returnFocus: HTMLElement | null } | null = null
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
    if (this.screen && this.name !== 'player' && (['settings', 'diagnostics', 'login', 'freeguide', 'playlist', 'genre', 'rename'].includes(name) || (name === 'language' && !params?.first) || (name === 'disclaimer' && params?.view))) {
      openPreference(name, params)
      return
    }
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
        free: Free.channels, jio: Catalog.all, source: Free.catalogSource,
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
    closeUtility()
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
    if (name === 'country' || (name === 'language' && params?.first) || (name === 'disclaimer' && !params?.view)) {
      const artwork = onboardingArtwork()
      s.el.classList.add('onboarding-art')
      s.el.prepend(artwork.el)
      const unmount = s.unmount
      s.unmount = () => { artwork.dispose(); unmount?.() }
    }
    const sidebar = s.el.querySelector<HTMLElement>(':scope > .header')
    if (sidebar && name !== 'player') {
      const workspace = h('div', { class: 'v2-workspace' })
      for (const child of Array.from(s.el.childNodes)) if (child !== sidebar) workspace.appendChild(child)
      s.el.classList.add('v2-shell')
      s.el.appendChild(workspace)
      const disposeSidebar = installSidebarToggle(s.el, sidebar)
      const unmount = s.unmount
      s.unmount = () => { disposeSidebar(); unmount?.() }
    }
    this.screen = s
    if (name === 'player') {
      const player = playerHost()
      player.replaceChildren(s.el)
      player.classList.remove('background')
    } else host.appendChild(s.el)
    setRoot(s.el); setFocus(null)
    if (s.mount) s.mount()
    if (name !== 'player') installLiquidSurfaces(s.el)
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
    if (!Store.hasAccess) Store.freeOnly = true // Jio sign-in is available from the sidebar account footer.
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
        if (utility) { utility.screen.onBack?.(); return true }
        const s = this.screen
        if (s && s.onBack && s.onBack()) return true
        if (this.name === 'home') exitDialog(); else if (this.name !== 'login') this.go('home')
        return true
      },
      onKey: (a, e) => (dialogEl ? false : utility ? !!utility.screen.onKey?.(a, e) : !!this.screen?.onKey?.(a, e)),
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
  const items: Array<[string, Name]> = [['Home', 'home'], ['Jio TV', 'jiotv'], ['Go TV', 'freetv'], ['HD', 'hd'], ['Guide', 'guide'], ['Favourites', 'favs']]
  return Order.arrange(items.filter((i) => jio || i[1] !== 'jiotv'), 'tabs', (i) => i[1])
}

/** The tab to open on: the one chosen in Settings, or Home while that one isn't available (Jio TV when signed out). */
export function startTab(): Name { const t = navTabs().filter((i) => i[1] === Store.startTab)[0]; return t ? t[1] : 'home' }

function languageDescription(): string {
  const selected = Store.jioAvailable ? Store.langs.map((id) => LANGUAGES[id]).filter(Boolean) : Store.freeLangs
  return selected.length === 0 ? 'All languages' : selected.length === 1 ? selected[0] : 'Multiple languages'
}

export function makeHeader(active: Name): Header {
  const inIndia = Store.jioAvailable
  const symbols: Partial<Record<Name, string>> = { home: 'home', jiotv: 'jiotv', freetv: 'tv', hd: 'aspect', genre: 'categories', guide: 'guide', favs: 'starO', search: 'search' }
  const nav = glassNavigation([{ label: 'Search', name: 'search', icon: 'search' }, ...navTabs().map(([label, name]) => ({ label, name, icon: symbols[name] || 'list' }))], active, name => { if (name !== active) App.go(name as Name) })
  const languageChoice = languageDescription()
  const language = h('div', { class: 'circle header-shortcut', f: true, 'aria-label': `Choose channel languages. Current: ${languageChoice}`, 'data-tooltip': `Choose languages · ${languageChoice}`, onclick: () => App.go('language', { first: false, returnTo: active }) }, icon('language', 24))
  const country = h('div', { class: 'circle header-country header-shortcut', f: true, 'aria-label': `Choose country for Go TV. Current: ${countryName(Store.countryCode)}`, 'data-tooltip': `Choose country · ${countryName(Store.countryCode)}`, onclick: () => App.go('playlist', { returnTo: active }) }, icon('globe', 24))
  const genre = h('div', { class: 'circle header-shortcut', f: true, 'aria-label': 'Choose channel genres', 'data-tooltip': Store.genreFilter.length ? `${Store.genreFilter.length} genres selected` : 'All genres', 'aria-current': active === 'genre' ? 'page' : undefined, onclick: () => { if (active !== 'genre') App.go('genre') } }, icon('categories', 24))
  const profileState = () => ({ ...Store.json<{ phone?: string; name?: string; photo?: string }>('jioProfile', {}),
    displayName: Store.displayName, inIndia, connected: Store.jioConnected, guest: !Store.loggedIn })
  const changeMode = async (guest: boolean) => {
    if (guest === !Store.loggedIn) return
    await window.goTvDesktop.closePlayerView()
    Store.put('jioGuestMode', guest ? '1' : '0'); Store.freeOnly = guest
    Catalog.reset(); App.home()
  }
  const account = glassAccountFooter(profileState(), {
    connect: () => App.go('login', { returnTo: active }),
    account: () => changeMode(false), guest: () => changeMode(true),
    signOut: () => dialog('Sign out of Jio TV?', 'You can keep watching Go TV in Guest Mode.', 'Cancel', 'Sign Out', () => { void signOut() }, true),
  })
  async function signOut() {
    try {
      await window.goTvDesktop.logoutJio()
      await window.goTvDesktop.closePlayerView()
      Store.clear(); Store.freeOnly = true; Catalog.reset(); App.home()
    } catch {
      dialog('Could not sign out', 'Your account is still connected. Please try again.', 'Close', 'Try Again', () => { void signOut() })
    }
  }
  const update = () => account.update(profileState())
  const el = h('div', { class: 'header' },
    nav,
    h('div', { class: 'hright' }, country, language, genre, h('div', { class: 'circle header-shortcut', f: true, 'aria-label': 'Open settings', 'data-tooltip': 'Open settings', onclick: () => App.go('settings') }, icon('settings', 24))))
  const names = ['Country', 'Languages', 'Genre', 'Settings']
  const shortcuts = [country, language, genre, el.querySelector('.hright > .circle:last-child') as HTMLElement]
  shortcuts.forEach((control, index) => {
    const action = glassAction(names[index], () => control.click(), { className: control.className, graphic: control.firstElementChild as HTMLElement, quiet: true })
    for (const attribute of ['aria-label', 'data-tooltip', 'aria-current']) {
      const value = control.getAttribute(attribute)
      if (value) action.button.setAttribute(attribute, value)
    }
    control.replaceWith(action.el)
  })
  el.appendChild(account.el)
  nav.setAttribute('aria-label', 'Main navigation')
  nav.setAttribute('role', 'navigation')
  el.insertBefore(h('div', { class: 'v2-sidebar-heading' }, 'Preferences'), el.querySelector('.hright'))
  return { el, update, firstFocus: nav.children[1] as HTMLElement }
}

// ------------------------------------------------------------------ dialogs
export function closeDialog() {
  if (!dialogEl) return
  dialogDispose?.(); dialogDispose = null
  clear(dialogEl)
  dialogEl.remove()
  dialogEl = null
  if (utility) setRoot(utility.screen.el)
  else if (App.screen) setRoot(App.screen.el)
  if (dialogReturn && document.body.contains(dialogReturn)) setFocus(dialogReturn); dialogReturn = null
}

function closeUtility(refresh = false) {
  const old = utility
  if (!old) return
  utility = null
  old.screen.unmount?.(); clear(old.screen.el); clear(old.host); old.host.remove()
  if (App.screen) setRoot(App.screen.el)
  if (old.returnFocus?.isConnected) setFocus(old.returnFocus)
  if (refresh) App.goNow(old.base.name === 'jiotv' && (!Store.jioAvailable || !Store.loggedIn) ? 'home' : old.base.name, old.base.params)
}

function openPreference(name: Name, params?: any) {
  closeDialog()
  const previous = utility
  const base = previous?.base || { name: App.name as Name, params: App.params }
  const returnFocus = previous?.returnFocus || focused()
  closeUtility()
  const back = () => previous?.name === 'settings' ? openPreference('settings', previous.params) : closeUtility(true)
  const settingsBack = previous?.name === 'settings' && (name === 'disclaimer' || name === 'diagnostics' || name === 'freeguide' || (name === 'language' && params?.categories) || (name === 'playlist' && params?.sourceOnly))
  if (name === 'rename') base.params = { ...base.params, focus: params?.id }
  const cancel = name === 'rename' ? () => closeUtility() : back
  const options = { ...params, modal: true, settingsBack, onDone: back, onCancel: cancel, onClose: () => closeUtility(true) }
  const content = factories[name](options)
  const title = name === 'rename' ? 'Rename channel' : name === 'settings' ? 'Settings' : name === 'diagnostics' ? 'Playback diagnostics' : name === 'login' ? 'Sign in to Jio TV' : name === 'genre' ? 'Genre' : name === 'freeguide' ? 'Programme guides' : name === 'disclaimer' ? 'Content notice' : name === 'playlist' ? (params?.sourceOnly ? 'Playlist source' : 'Country') : params?.categories ? 'Genre order' : 'Languages'
  const host = h('div')
  utility = { host, screen: content, name, params: options, base, returnFocus }
  host.appendChild(glassPreferenceDialog(title, content.el, () => content.onBack?.(), () => {
    if (!content.el.isConnected) return
    setRoot(content.el); content.mount?.();
  }, ['settings','diagnostics','login','freeguide','disclaimer','rename'].includes(name) || params?.sourceOnly ? 'utility-dialog utility-' + name : '', settingsBack))
  document.getElementById('app')!.appendChild(host)
}

/** Modal with two buttons; the first (Cancel) has focus so a stray OK can't confirm. */
export function dialog(title: string, message: string, cancelLabel: string, okLabel: string, onOk: () => void, destructive = false, accent?: 'blue') {
  closeDialog()
  dialogReturn = focused()
  dialogEl = h('div', null, glassConfirm(title, message, cancelLabel, okLabel, () => closeDialog(), onOk, destructive, accent))
  document.getElementById('app')!.appendChild(dialogEl)

}

/** A short list of choices over the screen (the hold-OK menu of a favourite). Back closes it. */
export function menu(head: HTMLElement, options: Array<{ label: string; bad?: boolean; primary?: boolean; act: () => void }>) {
  closeDialog()
  dialogReturn = focused()
  dialogEl = h('div', null, glassMenu(head, options, () => closeDialog()))
  document.getElementById('app')!.appendChild(dialogEl)

}

export function exitDialog() { dialog('Exit the app?', "You'll need to reopen it to keep watching.", 'Cancel', 'Exit', () => Platform.exit()) }

export { focusFirst }

// ------------------------------------------------------------------ splash
/** Keep the launch animation visible while startup work runs, with a short upper bound. */
function splash(next: () => void) {
  const host = document.getElementById('app')!
  clear(host)
  const artwork = onboardingArtwork()
  const returning = Store.langsDone
  const greetingName = returning ? Store.displayName.trim().split(/\s+/)[0] : Store.displayName
  const status = glassLaunchStatus(returning, greetingName)
  const sweep = { ...LAUNCH_SWEEP, tune: { ...LAUNCH_SWEEP.tune, snapshotPixels: 16_000_000 }, colors: Store.loggedIn && Store.jioAvailable
    ? ['#651a1c', '#d8302f', '#ff675c', '#ffd6d0'] : LAUNCH_SWEEP.colors }
  const launch = h('div', { class: 'splash go-splash' }, artwork.el, status)
  // Keep the welcome layer independent of the app host. The destination can
  // mount and settle behind it before any part of the sweep starts moving.
  launch.style.position = 'fixed'
  launch.style.zIndex = '2147482000'
  launch.setAttribute('data-launch-preparing', '')
  document.body.appendChild(launch)
  let prepared = false
  const prepare = () => {
    if (prepared || !returning) return
    prepared = true
    host.inert = true
    host.setAttribute('data-glass-skip', '')
    next()
  }
  let painted = false
  let graphicsReady = !returning
  let snapshot: ImageBitmap | null = null
  let preparedWidth = 0, preparedHeight = 0
  let shownLongEnough = false
  let ready = !Store.loggedIn || !Store.jioAvailable
  let finished = false
  let capturing = false
  let deadline = 0
  let removeServiceListener: (() => void) | null = null
  const finish = () => {
    if (finished || !painted || !shownLongEnough || !ready || !graphicsReady) return
    // Keep welcome moving during preparation and service startup. Freeze only
    // for the final compositor capture immediately before the bend takes over.
    if (returning && !capturing) {
      capturing = true
      // Catalogue results may have replaced the initial loading view since
      // warmup. Refresh just the incoming texture before capturing welcome.
      try {
        prepareSweepReveal(host, sweep.from, sweep.tune, false)
        preparedWidth = innerWidth; preparedHeight = innerHeight
      } catch { /* A failed refresh can still use the prepared destination. */ }
      void captureLaunchSnapshot(launch).then(image => { snapshot = image; reveal() })
      return
    }
    if (!returning) reveal()
  }
  const reveal = () => {
    if (finished) return
    finished = true
    window.clearTimeout(deadline)
    removeServiceListener?.()
    if (!returning) {
      const message = status.querySelector('p')
      if (message) message.textContent = 'Let’s get started.'
    }
    let changed = false
    const complete = () => {
      host.inert = false
      host.removeAttribute('data-glass-skip')
      if (prepared) focusFirst(App.name === 'home' ? '[data-watch]' : undefined)
    }
    const change = () => {
      if (changed) return
      changed = true
      snapshot?.close(); snapshot = null
      artwork.dispose()
      if (!prepared) next()
    }
    try {
      if (prepared && (preparedWidth !== innerWidth || preparedHeight !== innerHeight)) {
        snapshot?.close(); snapshot = null
        prepareSweepReveal(host, sweep.from, sweep.tune)
      }
      if (returning && sweepPage({ ...sweepFrom(status, sweep.from), ...sweep,
        // The native capture includes the whole panel: bend it as one scene,
        // rather than exposing duplicate edges around a separately scaled panel.
        ...(snapshot ? { keep: undefined, snapshot } : {}), under: null, cover: launch,
        work: Promise.resolve(), change, complete })) return
    } catch { /* A graphics failure must never prevent the app from opening. */ }
    launch.classList.add('is-leaving')
    window.setTimeout(() => { launch.remove(); change(); complete() }, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 260)
  }
  if (!ready) {
    // A slow or unavailable Jio service must not hold up GO TV or Settings.
    removeServiceListener = window.goTvDesktop.onServiceState((state) => {
      if (state.running || state.error) { ready = true; finish() }
    })
    void window.goTvDesktop.getRuntime().then((runtime) => {
      if (runtime.service.running || runtime.service.error) { ready = true; finish() }
    }).catch(() => { ready = true; finish() })
  }
  const startVisibleSplash = () => window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
    painted = true
    // Cached catalogue parsing and Home mounting now happen after welcome paint.
    // Their network requests overlap shader compilation and native capture.
    if (returning) Catalog.start(false)
    prepare()
    if (returning) {
      const warming = warmStartupSweep()
      window.setTimeout(async () => {
        const message = status.querySelector('p')
        if (message) message.textContent = 'Let’s watch.'
        await warming
        try {
          prepareSweepReveal(host, sweep.from, sweep.tune)
          preparedWidth = innerWidth; preparedHeight = innerHeight
        } catch { /* The regular sweep can still prepare its own textures. */ }
        graphicsReady = true
        finish()
      }, 400)
    }
    window.setTimeout(() => { shownLongEnough = true; finish() }, 1_450)
    if (!ready) deadline = window.setTimeout(() => { ready = true; finish() }, 2_000)
  }))
  // Both platforms settle their native window before the two paint frames
  // above start the welcome clock and prepare viewport-sized textures.
  void window.goTvDesktop.whenWindowShown().then(startVisibleSplash, startVisibleSplash)
}
