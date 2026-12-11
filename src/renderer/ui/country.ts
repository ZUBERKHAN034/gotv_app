import { countryFlag, countryName, FALLBACK_COUNTRIES, loadCountries, type CountryOption } from '../countries'
import { clear, h, icon, brandMark } from '../dom'
import { focusFirst, setFocus } from '../nav/focus'
import { Platform } from '../platform'
import { playlistCountryCode, presetOf, presetUrl } from '../playlist-sources'
import { Store } from '../store'
import { App, type Screen } from './app'
import { artBg } from './widgets'

/** First launch country choice. The playlist loads after setup, so the choice also works offline. */
export function countryScreen(): Screen {
  let countries: CountryOption[] = FALLBACK_COUNTRIES
  let selected = Store.countryCode
  let touched = false
  let detected: string | null = null
  let countriesReady = false
  let countryIndexAvailable = false
  const selectedCard = h('div', { class: 'country-setup-selection' })
  const locationStatus = h('small', { class: 'country-setup-location', role: 'status', 'aria-live': 'polite' }, 'Checking your location…')
  const list = h('div', { class: 'country-setup-list' })
  const search = h('input', { class: 'country-setup-search', type: 'search', placeholder: 'Search countries', 'aria-label': 'Search countries', f: true }) as HTMLInputElement
  const continueButton = h('button', { class: 'bigbtn go country-setup-continue', type: 'button', f: true, onclick: () => {
    Store.setCountry(selected)
    const current = presetOf(Store.playlistUrl)
    if (!current || current.code !== selected) Store.playlistUrl = presetUrl('validated', selected)
    App.home()
  } })

  function paint() {
    clear(selectedCard)
    selectedCard.append(countryFlag(selected), h('div', null,
      h('strong', null, countryName(selected)),
      h('span', null, selected === 'in' ? 'Free TV and Jio TV are available here.' : 'Free TV channels for this country.')))
    continueButton.textContent = `Continue with ${countryName(selected)}`
    clear(list)
    const query = search.value.trim().toLowerCase()
    for (const [name, code] of countries) {
      if (query && !name.toLowerCase().includes(query) && !code.includes(query)) continue
      list.appendChild(h('button', {
        class: 'country-setup-option' + (selected === code ? ' selected' : ''),
        type: 'button', f: true, 'aria-pressed': selected === code,
        onclick: () => { touched = true; selected = code; locationStatus.textContent = 'Your choice will be saved on this device.'; paint(); focusSelected() },
      }, countryFlag(code), h('span', null, name), selected === code ? icon('check', 20) : null))
    }
  }
  function focusSelected() {
    const row = list.querySelector<HTMLElement>('.country-setup-option.selected')
    if (!row) return
    setFocus(row)
    const top = row.getBoundingClientRect().top - list.getBoundingClientRect().top + list.scrollTop
    list.scrollTop = Math.max(0, top - 8)
  }
  function applyDetected() {
    if (!countriesReady || touched || App.name !== 'country') return
    if (detected && !countryIndexAvailable && !countries.some(([, code]) => code === detected)) {
      countries = [[countryName(detected), detected], ...countries]
    }
    if (detected && countries.some(([, code]) => code === detected)) {
      selected = detected
      locationStatus.textContent = `Suggested from your connection. You can choose another country.`
      paint(); focusSelected()
    } else locationStatus.textContent = 'India is selected by default. You can choose another country.'
  }
  search.addEventListener('input', paint)

  const el = h('div', { class: 'screen country-setup-screen' },
    h('div', { class: 'bg-art', style: { background: artBg('language') } }), h('div', { class: 'bg-shade' }),
    h('div', { class: 'lbrand' }, brandMark(40), 'GO TV', h('span', { class: 'brand-divider', 'aria-hidden': 'true' }, '|'), h('span', { class: 'brand-section' }, 'COUNTRY')),
    h('div', { class: 'lleft' },
      h('h1', null, 'Where do you watch TV?'),
      h('div', { class: 'lead' }, 'Choose your country for Free TV. You can change it later in Preferences.'),
      selectedCard, locationStatus,
      h('small', { class: 'country-setup-note' }, 'Jio TV is available when India is selected.')),
    h('main', { class: 'card2 country-setup-main' },
      h('h2', null, 'Choose a country'),
      search, list, continueButton))
  paint()
  return {
    el,
    mount() {
      focusFirst('.country-setup-option.selected')
      void loadCountries().then((loaded) => {
        if (App.name !== 'country') return
        countries = loaded; countryIndexAvailable = loaded !== FALLBACK_COUNTRIES; countriesReady = true; paint(); focusSelected(); applyDetected()
      })
      void window.goTvDesktop.detectCountry().then((code) => {
        detected = code ? playlistCountryCode(code) : null
        applyDetected()
      }).catch(() => { detected = null; applyDetected() })
    },
    onBack() { Platform.exit(); return true },
  }
}
