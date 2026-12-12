import { glassTextInput, glassAction } from './glass'
import { countryFlag, countryName, FALLBACK_COUNTRIES, loadCountries, type CountryOption } from '../countries'
import { clear, h, icon } from '../dom'
import { focusFirst, setFocus } from '../nav/focus'
import { playlistCountryCode, presetOf, presetUrl } from '../playlist-sources'
import { Store } from '../store'
import { App, type Screen } from './app'
import { artBg } from './widgets'

/** First launch country choice. The playlist loads after setup, so the choice also works offline. */
export function countryScreen(): Screen {
  const back = () => App.go('disclaimer', { onContinue: () => App.go('country') })
  let disposed = false
  let countries: CountryOption[] = FALLBACK_COUNTRIES
  let selected = Store.countryCode
  let touched = Store.countryDone
  let detected: string | null = null
  let countriesReady = false
  let countryIndexAvailable = false
  const list = h('div', { class: 'country-setup-list' })
  const searchField = glassTextInput({ type: 'search', placeholder: 'Search countries', 'aria-label': 'Search countries', clearLabel: 'Clear country search' }, () => paint())
  const search = searchField.input
  const continueAction = glassAction('Continue', () => {
    Store.setCountry(selected)
    const current = presetOf(Store.playlistUrl)
    if (!current || current.code !== selected) Store.playlistUrl = presetUrl('validated', selected)
    App.home()
  }, { primary: true })

  function paint() {
    continueAction.setLabel('Continue')
    clear(list)
    const query = search.value.trim().toLowerCase()
    for (const [name, code] of countries) {
      if (query && !name.toLowerCase().includes(query) && !code.includes(query)) continue
      list.appendChild(h('button', {
        class: 'country-setup-option' + (selected === code ? ' selected' : ''),
        type: 'button', f: true, 'aria-pressed': selected === code,
        onclick: () => { touched = true; selected = code; paint(); focusSelected() },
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
    if (disposed || !countriesReady || touched || App.name !== 'country') return
    if (detected && !countryIndexAvailable && !countries.some(([, code]) => code === detected)) {
      countries = [[countryName(detected), detected], ...countries]
    }
    if (detected && countries.some(([, code]) => code === detected)) {
      selected = detected
      paint(); focusSelected()
    }
  }

  const el = h('div', { class: 'screen country-setup-screen' },
    h('div', { class: 'bg-art', style: { background: artBg('language') } }), h('div', { class: 'bg-shade' }),
    h('div', { class: 'lleft' },
      h('div', { class: 'onboarding-back' }, glassAction('Back', back, { icon: 'left' }).el),
      h('div', { class: 'step' }, 'Step 1 of 3'), h('h1', null, 'Country'),
      h('div', { class: 'lead' }, 'Choose where you watch.')),
    h('main', { class: 'card2 country-setup-main' },
      h('h2', null, 'Choose a country'),
      searchField.el, list, continueAction.el))
  paint()
  return {
    el,
    mount() {
      focusFirst('.country-setup-option.selected')
      void loadCountries().then((loaded) => {
        if (disposed || App.name !== 'country') return
        countries = loaded; countryIndexAvailable = loaded !== FALLBACK_COUNTRIES; countriesReady = true; paint(); focusSelected(); applyDetected()
      })
      void window.goTvDesktop.detectCountry().then((code) => {
        detected = code ? playlistCountryCode(code) : null
        applyDetected()
      }).catch(() => { detected = null; applyDetected() })
    },
    unmount() { disposed = true },
    onBack() { back(); return true },
  }
}
