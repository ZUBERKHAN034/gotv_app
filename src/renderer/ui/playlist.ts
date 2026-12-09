import { Catalog } from '../catalog'
import { Free } from '../free'
import { clear, h, icon } from '../dom'
import { focusFirst } from '../nav/focus'
import { Store } from '../store'
import { playlistCountryCode, presetOf, presetUrl, type PlaylistSource } from '../playlist-sources'
import { countryFlag, countryName, FALLBACK_COUNTRIES, loadCountries, type CountryOption } from '../countries'
import { App, type Screen } from './app'

/** Choose a source and country, or enter an M3U link. A failed switch keeps the old list. */
export function playlistScreen(params?: { backCat?: number }): Screen {
  let presets: CountryOption[] = FALLBACK_COUNTRIES
  let url = Store.playlistUrl
  let country = presetOf(url)?.code || Store.countryCode
  let busy = false
  const urlInput = h('input', { class: 'playlist-url-input', type: 'url', inputmode: 'url', autocomplete: 'url', spellcheck: 'false', f: true, 'aria-label': 'Custom M3U playlist URL', placeholder: 'https://example.com/playlist.m3u' }) as HTMLInputElement
  const status = h('div', { class: 'playlist-status' })
  const say = (m: string, bad: boolean) => { status.textContent = m; status.style.color = bad ? 'var(--amber)' : 'var(--muted)' }
  const currentCard = h('div', { class: 'playlist-current' })
  const selectedCountry = h('div', { class: 'playlist-selected-country' })
  const sourceBox = h('div', { class: 'playlist-source-choices' })
  const countrySearch = document.createElement('input')
  countrySearch.type = 'search'; countrySearch.placeholder = 'Search countries'; countrySearch.setAttribute('aria-label', 'Search countries'); countrySearch.className = 'playlist-country-search'
  const presetList = h('div', { class: 'playlist-country-list' })
  const detect = h('button', { class: 'btn small playlist-detect-country', type: 'button', f: true }, 'Use my location')
  const paint = () => {
    if (urlInput.value !== url) urlInput.value = url
    const active = presetOf(Free.loadedUrl || Store.playlistUrl)
    clear(currentCard)
    currentCard.append(
      h('span', { class: 'playlist-current-label' }, 'CURRENT PLAYLIST'),
      h('strong', { class: 'playlist-current-country' }, active ? countryFlag(active.code) : null, active ? countryName(active.code) : 'Custom playlist'),
      h('span', { class: 'playlist-current-source' }, active ? (active.source === 'validated' ? 'Validated list' : 'IPTV-org') : 'Custom M3U link'))
    selectedCountry.textContent = active ? 'Selected: ' + countryName(active.code) : 'Custom link selected'
    renderSources()
    renderPresets()
  }
  const showSelectedCountry = () => {
    const selected = presetList.querySelector<HTMLElement>('.selected')
    if (selected && !countrySearch.value) {
      const top = selected.getBoundingClientRect().top - presetList.getBoundingClientRect().top + presetList.scrollTop
      presetList.scrollTop = Math.max(0, top - 8)
    }
  }

  async function apply(link: string, fallback?: string) {
    if (busy) return
    if (!/^https?:\/\//.test(link)) { say('The link must start with http:// or https://', true); return }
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
      const active = presetOf(url); if (active) country = active.code
      say(err + '. The previous playlist is still in use.', true)
    } else {
      url = Store.playlistUrl
      const active = presetOf(url)
      if (active && active.code !== 'all') Store.setCountry(active.code)
      say((usedFallback ? 'Validated list unavailable. Using IPTV-org. ' : '') + 'Loaded ' + Free.channels.length + ' channels.', false)
      Free.langKey = ''; Catalog.start(false)
    }
    paint()
    showSelectedCountry()
  }

  function renderSources() {
    clear(sourceBox)
    const choices: Array<[PlaylistSource, string]> = [['validated', 'Validated list'], ['iptv-org', 'IPTV-org']]
    choices.forEach(([key, label]) => {
      const selected = presetOf(Free.loadedUrl || Store.playlistUrl)?.source === key
      sourceBox.appendChild(h('div', { class: 'btn small playlist-source-option' + (selected ? ' selected' : ''), f: true,
        'aria-pressed': selected, onclick: () => {
          if (busy) return
          void apply(presetUrl(key, country), key === 'validated' ? presetUrl('iptv-org', country) : undefined)
        } }, h('span', null, label), selected ? icon('check', 18) : null))
    })
  }

  function renderPresets() {
    const query = countrySearch.value.trim().toLowerCase()
    clear(presetList)
    ;([['All countries', 'all'], ...presets] as CountryOption[]).filter(([name, code]) => !query || name.toLowerCase().includes(query) || code.includes(query)).forEach(([name, code]) => {
      const selected = presetOf(Store.playlistUrl)?.code === code
      const row = h('div', { class: 'srow' + (selected ? ' selected' : ''), f: true, 'aria-current': selected ? 'true' : undefined, onclick: () => {
        if (busy) return
        country = code; void apply(presetUrl('validated', code), presetUrl('iptv-org', code))
      } }, h('div', { class: 'l' }, h('div', { class: 'playlist-country-name' }, countryFlag(code), h('span', { class: 'lb p' }, name))), h('div', { class: 'v s mono' }, code === 'all' ? 'World' : code.toUpperCase()), selected ? icon('check', 18) : null)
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
    countrySearch.value = ''; renderPresets()
    await apply(presetUrl('validated', country), presetUrl('iptv-org', country))
  })

  urlInput.addEventListener('input', () => { url = urlInput.value })
  urlInput.addEventListener('keydown', (event) => { if (event.key === 'Enter') { event.preventDefault(); void apply(urlInput.value.trim()) } })
  const use = h('button', { class: 'bigbtn go playlist-use', type: 'button', f: true, onclick: () => apply(url.trim()) }, 'Use custom link')
  const el = h('div', { class: 'screen playlist-screen' },
    h('div', { class: 'playlist-background', style: { position: 'absolute', right: '0', top: '0', width: '640px', height: '1080px', background: 'var(--surface2)' } }),
    h('div', { class: 'backp', f: true, onclick: () => App.go('settings', { cat: params?.backCat ?? 1 }) }, icon('left', 20), 'Settings'),
    h('div', { class: 'playlist-editor', style: { position: 'absolute', left: '96px', top: '150px', width: '1000px' } },
      h('h1', { class: 'playlist-heading' }, 'Free TV playlist'),
      h('p', { class: 'playlist-intro' }, 'Choose a country to load its validated playlist first. If unavailable, GO TV uses IPTV-org. Jio TV appears for India.'),
      currentCard,
      h('h2', { class: 'playlist-section-heading' }, 'Playlist source'),
      sourceBox,
      h('div', { class: 'playlist-custom' }, h('h2', { class: 'playlist-section-heading' }, 'Use a custom link'),
        h('label', { class: 'playlist-url-label' }, 'M3U playlist URL'), urlInput, use, status)),
    h('div', { class: 'playlist-countries', style: { position: 'absolute', right: '70px', top: '150px', width: '500px', bottom: '54px', overflowY: 'auto' } },
      h('div', { class: 'playlist-country-header' }, h('h2', { class: 'playlist-country-heading' }, 'Countries'), detect), selectedCountry, countrySearch, presetList))
  paint()
  return { el, mount() {
    focusFirst('.playlist-url-input'); urlInput.focus(); urlInput.setSelectionRange(0, 0); urlInput.scrollLeft = 0
    requestAnimationFrame(showSelectedCountry)
    void loadCountries().then((list) => { presets = list; paint(); showSelectedCountry() })
  }, onBack() { App.go('settings', { cat: params?.backCat ?? 1 }); return true } }
}
