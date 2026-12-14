import { playlistSourceScreen } from './playlist-source'
import { glassTextInput, glassAction } from './glass'
import { Catalog } from '../catalog'
import { Free } from '../free'
import { clear, h, icon } from '../dom'
import { focusFirst } from '../nav/focus'
import { Store } from '../store'
import { playlistCountryCode, presetOf, presetUrl, type PlaylistSource } from '../playlist-sources'
import { countryFlag, countryName, FALLBACK_COUNTRIES, loadCountries, type CountryOption } from '../countries'
import { App, type Name, type Screen } from './app'
import { artBg } from './widgets'

/** Choose a country using the current provider. Source controls live in Go TV settings. */
export function playlistScreen(params?: { backCat?: number; returnTo?: Name; sourceOnly?: boolean; modal?: boolean; onDone?: () => void; onCancel?: () => void }): Screen {
  if (params?.sourceOnly) return playlistSourceScreen(params)
  let disposed = false
  const goBack = () => { if (busy) return; if (params?.onCancel) params.onCancel(); else App.go(params?.returnTo || 'settings', params?.returnTo ? undefined : { cat: params?.backCat ?? 1 }) }
  let presets: CountryOption[] = FALLBACK_COUNTRIES
  let url = Store.playlistUrl
  let country = presetOf(url)?.code || Store.countryCode
  let source: PlaylistSource = presetOf(url)?.source || 'validated'
  let busy = false
  const channelTotals = h('div', { class: 'preference-channel-totals', role: 'status' })
  const status = h('div', { class: 'playlist-status' })
  const say = (m: string, bad: boolean) => { status.textContent = m; status.style.color = bad ? 'var(--amber)' : 'var(--muted)' }
  const searchField = glassTextInput({ type: 'search', placeholder: 'Search countries', 'aria-label': 'Search countries', clearLabel: 'Clear country search' }, () => renderPresets())
  const countrySearch = searchField.input
  const presetList = h('div', { class: 'country-setup-list playlist-country-list' })
  const detectAction = glassAction('Use my location', () => { void detectCountry() })
  const detect = detectAction.button
  const paint = () => {
    renderPresets()
  }
  async function apply(link: string, fallback?: string): Promise<boolean> {
    if (busy) return false
    if (!/^https?:\/\//.test(link)) { say('The link must start with http:// or https://', true); return false }
    busy = true; say('Loading playlist…', false)
    let err = await Free.switchTo(link)
    let usedFallback = false
    if (err && fallback) {
      const fallbackError = await Free.switchTo(fallback)
      if (!fallbackError) { err = null; usedFallback = true }
      else err = `${err}; IPTV-org: ${fallbackError}`
    }
    busy = false
    if (err) {
      url = Store.playlistUrl
      say(err + '. The previous playlist is still in use.', true)
    } else {
      url = Store.playlistUrl
      const active = presetOf(url)
      if (active) { country = active.code; source = active.source; Store.setCountry(active.code) }
      say((usedFallback ? 'Validated list unavailable. Using IPTV-org. ' : '') + 'Loaded ' + Free.channels.length + ' channels.', false)
      Free.langKey = ''; Catalog.start(false)
    }
    const listScroll = presetList.scrollTop
    paint()
    presetList.scrollTop = listScroll
    return !err
  }

  function renderPresets() {
    const currentCatalogue = Free.loadedRequestUrl === Store.playlistUrl && !!Free.loadedUrl
    const jioCount = Store.jioAvailable && Store.loggedIn ? Catalog.all.length : 0
    const counts = Store.jioAvailable && Store.loggedIn ? `Jio TV ${jioCount} • Go TV ${Free.channels.length} = ${jioCount + Free.channels.length}` : `${Free.channels.length} channels`
    channelTotals.hidden = !currentCatalogue
    channelTotals.textContent = currentCatalogue ? `${countryName(Store.countryCode)} · ${counts}` : ''
    const query = countrySearch.value.trim().toLowerCase()
    const activeCode = country
    const options = ([['All countries', 'all'], ...presets] as CountryOption[]).filter(([name, code]) => !query || name.toLowerCase().includes(query) || code.includes(query))
    if (!query && activeCode) options.sort((a, b) => Number(b[1] === activeCode) - Number(a[1] === activeCode))
    clear(presetList)
    options.forEach(([name, code]) => {
      const selected = activeCode === code
      const row = h('button', { class: 'country-setup-option' + (selected ? ' selected' : ''), type: 'button', f: true, 'aria-current': selected ? 'true' : undefined, onclick: () => {
        if (busy) return
        country = code; renderPresets(); presetList.scrollTop = 0
      } }, countryFlag(code), h('span', { class: 'country-choice-copy' }, name, currentCatalogue && code === Store.countryCode ? h('small', { class: 'country-choice-count' }, counts) : null), selected ? icon('check', 20) : null)
      row.addEventListener('vfocus', () => {
        const top = row.getBoundingClientRect().top - presetList.getBoundingClientRect().top + presetList.scrollTop
        const bottom = top + row.offsetHeight
        if (top < presetList.scrollTop + 4) presetList.scrollTop = Math.max(0, top - 4)
        else if (bottom > presetList.scrollTop + presetList.clientHeight - 4) presetList.scrollTop = bottom - presetList.clientHeight + 4
      })
      presetList.appendChild(row)
    })
  }
  async function detectCountry() {
    if (busy) return
    busy = true; detectAction.setLabel('Finding country…'); say('Detecting your country…', false)
    let code: string | null = null
    try { code = await window.goTvDesktop.detectCountry() } catch { /* manual selection remains available */ }
    busy = false; detectAction.setLabel('Use my location')
    if (!code) { say('Could not detect your country. Choose one from the list.', true); return }
    country = playlistCountryCode(code)
    searchField.setValue(''); renderPresets(); presetList.scrollTop = 0
    say('Selected ' + (presets.find(([, value]) => value === country)?.[0] || country) + '. Continue to load its channels.', false)
  }
  const continueButton = glassAction(params?.modal ? 'Done' : 'Continue', async () => {
    const loaded = await apply(presetUrl(source, country), source === 'validated' ? presetUrl('iptv-org', country) : undefined)
    if (loaded && !disposed) { if (params?.onDone) params.onDone(); else goBack() }
  }, { primary: true }).el
  const el = params?.modal ? h('div', { class: 'preference-content preference-country' },
    h('p', { class: 'lead' }, 'Choose the country whose channels you want to browse.'),
    h('div', { class: 'preference-country-search' }, searchField.el, detectAction.el), status, channelTotals, presetList,
    h('div', { class: 'preference-actions' }, glassAction('Cancel', goBack).el, continueButton)) : h('div', { class: 'screen playlist-screen' },
    h('div', { class: 'bg-art', style: { background: artBg('language') } }), h('div', { class: 'bg-shade' }),
    h('div', { class: 'lleft playlist-editor' },
      h('h1', { class: 'playlist-heading' }, 'Where do you watch TV?'),
      h('p', { class: 'playlist-intro' }, 'Choose where you watch Go TV. You can manage your playlist source in Settings.'), status),
    h('main', { class: 'card2 playlist-countries' },
      h('div', { class: 'playlist-country-header' }, h('h2', { class: 'playlist-country-heading' }, 'Choose a country'), detectAction.el), searchField.el, presetList,
      h('div', { class: 'playlist-actions' },
        glassAction(params?.returnTo === 'home' ? 'Home' : 'Settings', goBack, { icon: 'left' }).el,
        continueButton)))
  paint()
  return { el, mount() {
    focusFirst('.playlist-country-search'); countrySearch.focus({ preventScroll: true })
    void loadCountries().then((list) => { if (!disposed) { presets = list; paint() } })
  }, unmount() { disposed = true }, onBack() { goBack(); return true } }
}
