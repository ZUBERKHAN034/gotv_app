import { GENRES } from '../types'
import { Order } from './reorder'
import * as Api from '../api'
import { Catalog } from '../catalog'
import { Free } from '../free'
import { FreeFallback } from '../free-fallback'
import { clear, h, icon } from '../dom'
import { focusFirst, setFocus } from '../nav/focus'
import { Platform } from '../platform'
import { DEFAULT_PLAYLIST, Store } from '../store'
import { LANGUAGES } from '../types'
import { VERSION } from '../version'
import { App, navTabs, startTab, dialog, type Screen } from './app'
import { fmtTime } from './widgets'
import { countryFlag, countryName } from '../countries'
import { presetOf } from '../playlist-sources'

/** Settings: Library, Account, About. Every row does something real. Port of SettingsActivity. */
/** [selected] is set only for the rows of a one-of-many choice: it shows a tick on the chosen row instead of an arrow. */
interface Row { label: string; desc?: string; value?: string; flag?: string; kind?: 'action' | 'info' | 'select'; actionIcon?: string; busy?: boolean; destructive?: boolean; options?: Array<[string, string]>; act?: () => void }
interface Cat { label: string; icon: string; intro: string; rows: () => Row[] }

function genreSummary(): string {
  const names = Store.genres.map((id) => (GENRES.filter((g) => g[0] === id)[0] || [0, ''])[1]).filter(Boolean)
  return names.length ? names.slice(0, 2).join(', ') + (names.length > 2 ? ' +' + (names.length - 2) : '') : 'Default order'
}

export function settingsScreen(p?: { cat?: number }): Screen {
  const jio = Store.loggedIn
  let current = p?.cat ?? 0
  let signOutState = '', signingOut = false
  let serviceReady = 'Checking…', desktopRuntime = 'Checking…', widevineState = 'Checking…', licenseState = 'No request observed', playerState = 'No Jio player metrics observed'
  let removeServiceListener: (() => void) | null = null
  let removeLicenseListener: (() => void) | null = null
  let removePlayerMetricsListener: (() => void) | null = null

  const checked = () => { const t = Number(Store.str('okAt') || 0); return t ? new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) + ', ' + fmtTime(t) : 'never' }
  const freeChecked = () => { const t = Number(Store.str('freeCheckedAt') || 0); return t ? new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) + ', ' + fmtTime(t) : 'never' }
  const langSummary = () => { const n = Store.jioAvailable ? Store.langs.map((x) => LANGUAGES[x]).filter(Boolean).sort() : Store.freeLangs; return n.length ? (n.length <= 2 ? n.join(', ') : n.length + ' languages') : 'All' }
  const playlistName = () => {
    const u = Free.loadedUrl || Store.playlistUrl
    if (u === 'https://raw.githubusercontent.com/Free-TV/IPTV/master/playlists/playlist_india.m3u8') return 'India · Free-TV'
    const preset = presetOf(u)
    const source = preset?.source === 'validated' ? 'Validated' : preset?.source === 'iptv-org' ? 'IPTV-org' : ''
    if (source) {
      if (u.endsWith('/playlist.m3u') || u.endsWith('/index.m3u')) return `All countries · ${source}`
      const code = /\/countries\/([a-z]{2})\.m3u$/.exec(u)?.[1]
      if (code) return `${code === 'in' ? 'India' : code.toUpperCase()} · ${source}${u === DEFAULT_PLAYLIST ? ' (default)' : ''}`
    }
    return 'Custom · ' + (u.replace(/^https?:\/\//, '').split('/').pop() || u).slice(0, 22)
  }

  async function signOut() {
    if (signingOut) return
    signingOut = true; signOutState = 'Signing out…'; render()
    await Api.logoutRemote()
    Store.clear(); Store.freeOnly = true; Catalog.reset() // back to the free channels
    App.go('home')
  }

  const cats: Cat[] = [
    { label: 'Preferences', icon: 'settings', intro: 'Choose how GO TV shows and remembers channels.', rows: () => [
      { label: 'Country', desc: 'Choose a Free TV country. Jio TV appears for India.', value: countryName(Store.countryCode), flag: Store.countryCode, act: () => App.go('playlist', { backCat: 0 }) },
      { label: 'Channel languages', desc: 'Only show channels in these languages.', value: langSummary(), act: () => App.go('language', { first: false }) },
      { label: 'Home categories', desc: 'Choose which rows appear first on Home.', value: genreSummary(), act: () => App.go('language', { first: false, categories: true }) },
      { label: 'Open on startup', desc: 'Choose the page shown when GO TV opens.', value: startTab(), kind: 'select', options: navTabs().map(([label, name]) => [label, name]) },
      { label: 'Reset tab and category order', desc: 'Return Home and navigation to the default order.', actionIcon: 'reset', act: () => dialog('Reset tab and category order?', 'Return Home and navigation to the default order?', 'Cancel', 'Reset', () => { Order.resetAll(); render() }) },
      { label: 'Clear favourites', desc: 'Remove every saved channel.', value: Catalog.favCount() + ' Channels', actionIcon: 'delete', act: () => dialog('Clear favourites?', 'Remove every saved channel?', 'Cancel', 'Clear', () => { Catalog.clearFavs(); render() }) },
      { label: 'Clear recently watched', desc: 'Clear history and remembered audio choices.', actionIcon: 'delete', act: () => dialog('Clear recently watched?', 'Clear your watch history and remembered audio choices?', 'Cancel', 'Clear', () => { Catalog.clearRecents(); Store.clearAudioPrefs(); render() }) },
    ] },
    { label: 'Free TV', icon: 'list', intro: 'Public playlists and programme guides. No Jio TV sign-in needed.', rows: () => [
      { label: 'Playlist source', desc: 'Choose a country and playlist source, or paste an M3U link.', value: playlistName(), act: () => App.go('playlist') },
      { label: 'Programme guides', desc: 'Add XMLTV guide data for Free TV channels.', act: () => App.go('freeguide') },
      { label: 'Refresh Free TV channels', desc: Free.error || 'Reload the current public playlist.', value: Free.loading ? 'Loading…' : `${Free.channels.length} channels · Checked ${freeChecked()}`, actionIcon: 'refresh', busy: Free.loading, act: () => { void Free.load(true, () => render()).then(() => { void FreeFallback.load(Free.channels, Free.catalogSource); if (!Store.jioAvailable) void Free.loadCountryLanguages(() => render()) }) } },
    ] },
    ...(Store.jioAvailable ? [{ label: 'Jio TV', icon: 'play', intro: 'Your Jio TV account and live channels.', rows: () => [
      ...(jio ? [{ label: 'Refresh Jio TV channels', desc: 'Reload channels and recheck premium access as you browse.', value: Catalog.scanning ? `Checking ${Catalog.scanned}/${Catalog.all.length}` : 'Checked ' + checked(), actionIcon: 'refresh', busy: Catalog.scanning, act: () => { if (!Catalog.scanning) Catalog.start(true) } }] : []),
      jio
        ? { label: 'Disconnect Jio TV account', desc: 'Sign out and remove Jio TV channels from this app.', value: signOutState, actionIcon: 'logout', destructive: true,
          act: () => dialog('Disconnect Jio TV?', 'Your Free TV channels will still be available.', 'Cancel', 'Disconnect', () => { void signOut() }) }
        : { label: 'Connect Jio TV account', desc: 'Sign in with your Jio mobile number to watch channels on your plan.', act: () => App.go('login', { returnTo: 'settings' }) },
    ] }] : []) as Cat[],
    { label: 'About', icon: 'info', intro: 'App and playback diagnostics.', rows: () => [
      { label: 'App version', value: VERSION, kind: 'info' },
      { label: 'Disclaimer', desc: 'About GO TV and content sources', act: () => App.go('disclaimer', { view: true }) },
      { label: 'Device', value: Platform.name + ' · Chromium ' + Platform.chromium, kind: 'info' },
      { label: 'Electron / Chromium', value: desktopRuntime, kind: 'info' },
      { label: 'Widevine / EME', value: widevineState, kind: 'info' },
      { label: 'Last license request', value: licenseState, kind: 'info' },
      { label: 'Channel player media', value: playerState, kind: 'info' },
    ].concat(jio && Store.jioAvailable ? [{ label: 'Jio TV channels listed', value: String(Catalog.all.length), kind: 'info' }, { label: 'Channel list last checked', value: checked(), kind: 'info' }] : []) as Row[] },
  ]

  const nav = h('nav', { class: 'set-nav', 'aria-label': 'Settings sections' })
  const title = h('h1'), intro = h('div', { class: 'intro' }), accountCard = h('div', { class: 'settings-account-card' }), rowsBox = h('div', { class: 'settings-rows' })
  const el = h('div', { class: 'screen desktop-settings-screen' },
    h('div', { class: 'set-side' }),
    h('button', { class: 'backp settings-back', type: 'button', f: true, onclick: () => App.go('home') }, icon('left', 20), 'Home'),
    nav, h('main', { class: 'set-main' }, title, intro, accountCard, rowsBox))

  function render(focusNav = false) {
    clear(nav)
    nav.appendChild(h('h1', null, 'Settings'))
    cats.forEach((c, i) => {
      nav.appendChild(h('button', { class: 'sitem' + (i === current ? ' on' : ''), type: 'button', f: true,
        'aria-current': i === current ? 'page' : undefined,
        onclick: () => { current = i; render(true) } }, icon(c.icon, 23), c.label))
    })
    const c = cats[current] || cats[0]
    title.textContent = c.label; intro.textContent = c.intro
    accountCard.hidden = c.label !== 'Jio TV'
    if (c.label === 'Jio TV') {
      clear(accountCard)
      accountCard.append(
        h('span', { class: 'settings-account-indicator' + (jio ? ' connected' : '') }),
        h('div', { class: 'settings-account-copy' },
          h('strong', null, jio ? 'Jio TV connected' : 'Jio TV not connected'),
          h('span', null, jio ? 'Jio TV channels appear alongside Free TV. Premium access is marked as you browse.' : 'Connect your account to add Jio TV channels.'),
          h('small', null, `Jio TV service: ${serviceReady}`)))
    }
    clear(rowsBox)
    c.rows().forEach((r) => {
      const details = h('span', { class: 'l' }, h('span', { class: 'lb p' }, r.label), r.desc ? h('span', { class: 'ds s' }, r.desc) : null)
      if (r.kind === 'select') {
        const select = h('select', { class: 'settings-select', 'aria-label': r.label, f: true },
          r.options?.map(([label, name]) => h('option', { value: name, selected: name === r.value }, label))) as HTMLSelectElement
        select.value = r.value || ''
        select.addEventListener('change', () => { Store.startTab = select.value as ReturnType<typeof startTab>; render() })
        rowsBox.appendChild(h('div', { class: 'srow settings-select-row' }, details, select))
        return
      }
      const info = r.kind === 'info'
      const tag = info ? 'div' : 'button'
      rowsBox.appendChild(h(tag, { class: 'srow' + (r.destructive ? ' bad' : ''),
        type: info ? undefined : 'button', f: !info, onclick: r.act },
        details,
        r.value ? h('span', { class: 'v s' + (info ? ' mono' : '') + (r.flag ? ' settings-country-value' : '') }, r.flag ? countryFlag(r.flag) : null, r.value) : null,
        info ? null : h('span', { class: 'chev m' + (r.busy ? ' spin' : '') }, icon(r.actionIcon || 'right', 18))))
    })
    if (focusNav) setFocus(nav.children[current + 1] as HTMLElement)
  }
  render()
  return {
    el,
    mount() {
      Catalog.onChange = () => render(); Catalog.start(false); focusFirst('.set-nav .sitem')
      void window.goTvDesktop.getRuntime().then(async (runtime) => {
        serviceReady = runtime.service.running ? 'ready' : 'stopped'
        desktopRuntime = `${runtime.electron} / ${runtime.chromium} · ${runtime.platform} ${runtime.architecture}; Local service ${serviceReady}`
        const component = runtime.cdm.status ? JSON.stringify(runtime.cdm.status) : runtime.cdm.error || 'not reported'
        widevineState = `Component ${component}; checking EME…`
        render()
        if (typeof navigator.requestMediaKeySystemAccess !== 'function') { widevineState = 'EME API unavailable'; render(); return }
        try {
          const access = await navigator.requestMediaKeySystemAccess('com.widevine.alpha', [{
            initDataTypes: ['cenc'], distinctiveIdentifier: 'optional', persistentState: 'optional', sessionTypes: ['temporary'],
            videoCapabilities: [{ contentType: 'video/mp4; codecs="avc1.640028"', robustness: '' }],
            audioCapabilities: [{ contentType: 'audio/mp4; codecs="mp4a.40.2"', robustness: '' }],
          }])
          await access.createMediaKeys()
          widevineState = `EME exposed; MediaKeys created; ${component}`
        } catch (error) { widevineState = `EME/CDM failed: ${error instanceof Error ? error.message : String(error)}` }
        render()
      }).catch((error) => { desktopRuntime = error instanceof Error ? error.message : 'Runtime query failed'; render() })
      removeServiceListener = window.goTvDesktop.onServiceState((state) => {
        serviceReady = state.running ? 'ready' : 'stopped'
        desktopRuntime = `${desktopRuntime.split('; Local service')[0]}; Local service ${serviceReady}`
        render()
      })
      removeLicenseListener = window.goTvDesktop.onLicenseResult((result) => { licenseState = result.error || result.result; render() })
      removePlayerMetricsListener = window.goTvDesktop.onPlayerMetrics((metrics) => {
        const frames = metrics.decodedFrames === null ? 'frames n/a' : `frames ${metrics.decodedFrames}`
        const audio = metrics.decodedAudioBytes === null ? 'audio bytes n/a' : `audio bytes ${metrics.decodedAudioBytes}`
        const dimensions = metrics.width && metrics.height ? `${metrics.width}×${metrics.height}` : 'no video dimensions'
        playerState = `#${metrics.channelId}: ${metrics.state}, ${dimensions}, ${frames}, ${audio}${metrics.mediaError === null ? '' : `, media error ${metrics.mediaError}`}`
        render()
      })
    },
    unmount() { Catalog.onChange = null; removeServiceListener?.(); removeLicenseListener?.(); removePlayerMetricsListener?.() },
    onBack() { App.go('home'); return true },

  }
}

export { dialog, Free }
