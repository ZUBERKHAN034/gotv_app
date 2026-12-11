import { Catalog } from '../catalog'
import { Free } from '../free'
import { brandMark, clear, h, icon } from '../dom'
import { focusFirst } from '../nav/focus'
import { Store } from '../store'
import { playlistCountryCode, presetOf, presetUrl, type PlaylistSource } from '../playlist-sources'
import { countryFlag, FALLBACK_COUNTRIES, loadCountries, type CountryOption } from '../countries'
import { App, type Name, type Screen } from './app'
import { artBg } from './widgets'

/** Choose a source and country, or enter an M3U link. A failed switch keeps the old list. */
export function playlistScreen(params?: { backCat?: number; returnTo?: Name }): Screen {
  const goBack = () => App.go(params?.returnTo || 'settings', params?.returnTo ? undefined : { cat: params?.backCat ?? 1 })
  let presets: CountryOption[] = FALLBACK_COUNTRIES
  let url = Store.playlistUrl
  let country = presetOf(url)?.code || Store.countryCode
  let source: PlaylistSource = presetOf(url)?.source || 'validated'
  let busy = false
  const urlInput = h('input', { class: 'playlist-url-input', type: 'url', inputmode: 'url', autocomplete: 'url', spellcheck: 'false', f: true, 'aria-label': 'Custom M3U playlist URL', placeholder: 'https://example.com/playlist.m3u' }) as HTMLInputElement
  const status = h('div', { class: 'playlist-status' })
  const say = (m: string, bad: boolean) => { status.textContent = m; status.style.color = bad ? 'var(--amber)' : 'var(--muted)' }
  const sourceBox = h('div', { class: 'playlist-source-choices' })
  const countrySearch = document.createElement('input')
  countrySearch.type = 'search'; countrySearch.placeholder = 'Search countries'; countrySearch.setAttribute('aria-label', 'Search countries'); countrySearch.setAttribute('data-f', ''); countrySearch.className = 'country-setup-search playlist-country-search'
  const presetList = h('div', { class: 'country-setup-list playlist-country-list' })
  const detect = h('button', { class: 'btn small playlist-detect-country', type: 'button', f: true }, 'Use my location')
  const paint = () => {
    if (urlInput.value !== url) urlInput.value = url
    renderSources()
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

  function renderSources() {
    clear(sourceBox)
    const choices: Array<[PlaylistSource, string]> = [['validated', 'Validated list'], ['iptv-org', 'IPTV-org']]
    choices.forEach(([key, label]) => {
      const selected = source === key
      sourceBox.appendChild(h('div', { class: 'btn small playlist-source-option' + (selected ? ' selected' : ''), f: true,
        'aria-pressed': selected, onclick: () => {
          if (busy) return
          source = key; renderSources()
        } }, h('span', null, label), selected ? icon('check', 18) : null))
    })
  }

  function renderPresets() {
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
      } }, countryFlag(code), h('span', null, name), selected ? icon('check', 20) : null)
      row.addEventListener('vfocus', () => {
        const top = row.getBoundingClientRect().top - presetList.getBoundingClientRect().top + presetList.scrollTop
        const bottom = top + row.offsetHeight
        if (top < presetList.scrollTop + 4) presetList.scrollTop = Math.max(0, top - 4)
        else if (bottom > presetList.scrollTop + presetList.clientHeight - 4) presetList.scrollTop = bottom - presetList.clientHeight + 4
      })
      presetList.appendChild(row)
    })
  }
  countrySearch.addEventListener('input', renderPresets)
  detect.addEventListener('click', async () => {
    if (busy) return
    busy = true; detect.textContent = 'Finding country…'; say('Detecting your country…', false)
    let code: string | null = null
    try { code = await window.goTvDesktop.detectCountry() } catch { /* manual selection remains available */ }
    busy = false; detect.textContent = 'Use my location'
    if (!code) { say('Could not detect your country. Choose one from the list.', true); return }
    country = playlistCountryCode(code)
    countrySearch.value = ''; renderPresets(); presetList.scrollTop = 0
    say('Selected ' + (presets.find(([, value]) => value === country)?.[0] || country) + '. Continue to load its channels.', false)
  })

  urlInput.addEventListener('input', () => { url = urlInput.value })
  urlInput.addEventListener('keydown', (event) => { if (event.key === 'Enter') { event.preventDefault(); void apply(urlInput.value.trim()) } })
  const use = h('button', { class: 'bigbtn go playlist-use', type: 'button', f: true, onclick: () => apply(url.trim()) }, 'APPLY')
  const continueButton = h('button', { class: 'bigbtn go playlist-continue', type: 'button', f: true, onclick: async () => {
    const loaded = await apply(presetUrl(source, country), source === 'validated' ? presetUrl('iptv-org', country) : undefined)
    if (loaded) goBack()
  } }, 'Continue')
  const customBody = h('div', { class: 'playlist-custom-body' },
    h('label', { class: 'playlist-url-label' }, 'M3U playlist URL'), urlInput, use)
  const el = h('div', { class: 'screen playlist-screen' },
    h('div', { class: 'bg-art', style: { background: artBg('language') } }), h('div', { class: 'bg-shade' }),
    h('div', { class: 'lbrand' }, brandMark(40), 'GO TV', h('span', { class: 'brand-divider', 'aria-hidden': 'true' }, '|'), h('span', { class: 'brand-section' }, 'COUNTRY')),
    h('div', { class: 'lleft playlist-editor' },
      h('h1', { class: 'playlist-heading' }, 'Where do you watch TV?'),
      h('p', { class: 'playlist-intro' }, 'Choose where you watch Free TV. GO TV tries a validated list, then IPTV-org. Jio TV is available in India.'),
      h('h2', { class: 'playlist-section-heading' }, 'Playlist source'),
      sourceBox,
      h('div', { class: 'playlist-custom' }, h('h2', { class: 'playlist-section-heading' }, 'Use a custom link'), customBody), status),
    h('main', { class: 'card2 playlist-countries' },
      h('div', { class: 'playlist-country-header' }, h('h2', { class: 'playlist-country-heading' }, 'Choose a country'), detect), countrySearch, presetList,
      h('div', { class: 'playlist-actions' },
        h('button', { class: 'btn playlist-back', type: 'button', f: true, onclick: goBack }, icon('left', 20), params?.returnTo === 'home' ? 'Home' : 'Settings'),
        continueButton)))
  paint()
  return { el, mount() {
    focusFirst('.playlist-country-search'); countrySearch.focus({ preventScroll: true })
    void loadCountries().then((list) => { presets = list; paint() })
  }, onBack() { goBack(); return true } }
}
