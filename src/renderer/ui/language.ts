import { glassAction, glassChoice, glassGetStartedAction } from './glass'
import { h, icon, clear } from '../dom'
import { focusFirst, setFocus } from '../nav/focus'
import { Store } from '../store'
import { Free } from '../free'
import { Catalog } from '../catalog'
import { selectionOptions } from '../selection-options'
import { App, type Name, type Screen } from './app'
import { artBg } from './widgets'

/**
 * Language and category choice, shown on first run as two steps and again from Settings one at a time. Languages limit which channels are listed;
 * categories, in the order they are picked, set the order of the rows on Home. Port of LanguageActivity.
 */
export function languageScreen(params?: { first?: boolean; categories?: boolean; returnTo?: Name; modal?: boolean; onDone?: () => void; onCancel?: () => void }): Screen {
  let disposed = false
  let loading = true
  const playlistUrl = Store.playlistUrl
  const first = !!(params && params.first)
  const returnTo = () => params?.onDone ? params.onDone() : App.go(params?.returnTo || 'settings', params?.returnTo ? undefined : { cat: 0 })
  const destinationLabel = params?.returnTo === 'home' || first ? 'Home' : 'Settings'
  let categories = !!(params && params.categories)
  const freeMode = !Store.jioAvailable
  let chosenLangs: number[] = Store.langs.slice()
  let chosenFree: string[] = Store.freeLangs.slice()
  let picked: number[] = []
  let pickedFree: string[] = []
  let chips = new Map<string, ReturnType<typeof glassChoice>>()
  const back = glassAction(params?.modal ? 'Cancel' : destinationLabel, () => handleBack(), params?.modal ? {} : { icon: 'left' }).el
  const continueAction = glassAction('Continue', () => save(), { primary: true })
  const getStarted = first ? glassGetStartedAction(() => {
    Store.setGenres(picked)
    if (freeMode) Store.setFreeLangs(chosenFree)
    Store.setLangs(freeMode ? [] : chosenLangs)
  }, () => App.home()) : null
  const go = continueAction.button
  go.dataset.go = ''
  const grid = h('div', { class: 'chips language-options' })
  const step = h('div', { class: 'step' }), heading = h('h1'), lead = h('div', { class: 'lead' })
  const intro = h('div', { class: 'lleft', style: { top: '300px' } },
    first ? h('div', { class: 'onboarding-back' }, back) : null, step, heading, lead)
  const card = h('div', { class: 'card2 language-card', style: { width: '900px', top: '110px' } }, grid, h('div', { class: 'language-actions' }, first ? null : back, continueAction.el, getStarted))
  const el = params?.modal ? h('div', { class: 'preference-content preference-choices' }, lead, grid,
    h('div', { class: 'preference-actions' }, back, continueAction.el)) : h('div', { class: 'screen' + (first ? ' onboarding-choices' : '') },
    h('div', { class: 'bg-art', style: { background: artBg('language') } }), h('div', { class: 'bg-shade' }),
    intro,
    card)

  function showStep(cats: boolean, reset = true) {
    categories = cats
    continueAction.el.classList.toggle('setup-next-hidden', first && cats && !loading)
    getStarted?.classList.toggle('setup-next-hidden', !cats || loading)
    continueAction.setDisabled(loading)
    if (reset) {
      picked = (cats ? Store.genres : Store.langsDone ? Store.langs : chosenLangs).slice()
      pickedFree = (Store.langsDone ? Store.freeLangs : chosenFree).slice()
    }
    step.textContent = first ? `Step ${cats ? 3 : 2} of 3` : ''
    step.hidden = !first
    intro.classList.toggle('no-step', !first)
    heading.textContent = cats ? 'Categories' : 'Languages'
    lead.textContent = cats ? 'Choose your favourites, or keep all categories.'
      : 'Choose your languages, or keep them all.'
    chips = new Map(); clear(grid); grid.scrollTop = 0
    grid.classList.toggle('free-language-options', !cats && freeMode)
    grid.setAttribute('aria-busy', String(loading))
    if (loading) {
      grid.appendChild(h('span', { class: 'selection-loading-label', role: 'status' }, 'Loading choices'))
      for (let i = 0; i < 8; i++) grid.appendChild(h('div', { class: 'selection-placeholder', 'aria-hidden': 'true' },
        h('span', { class: 'selection-placeholder-check' }), h('span', { class: 'selection-placeholder-line' })))
      return
    }
    const current = Free.loadedRequestUrl === playlistUrl
    const data = selectionOptions(current ? Free.channels : [], !freeMode && Store.loggedIn ? Catalog.all : [],
      current ? Free.availableLanguages : [], c => Free.catName(c.lang), freeMode)
    const available = cats ? data.categories : data.languages
    const keys = new Set(available.map(([key]) => key))
    if (cats || !freeMode) picked = picked.filter(id => keys.has(String(id)))
    else pickedFree = pickedFree.filter(name => keys.has(name))
    const options: Array<[string, string]> = [
      ['__all__', `All ${cats ? 'categories' : 'languages'}${data.total ? ` · ${data.total}` : ''}`],
      ...available.map(([key, name, count]): [string, string] => [key, `${name} · ${count}`]),
    ]
    if (!available.length || (!cats && Free.languageError)) {
      const message = Free.error ? 'Couldn’t load channels. Try again or continue with all.'
        : cats ? 'Category details are unavailable. All channels will be included.'
        : 'Language details are unavailable. All channels will be included.'
      grid.appendChild(h('div', { class: 'selection-empty', role: 'status' }, h('p', null, message),
        Free.error || Free.languageError ? glassAction('Try again', () => { void loadChoices() }).el : null))
    }
    options.forEach(([key, name]) => {
      // A category shows its place in your order; a language just a tick.
      const choice = glassChoice(name, () => {
        if (key === '__all__') { pickedFree = []; picked = [] }
        else if (freeMode && !cats) { const i = pickedFree.indexOf(key); if (i >= 0) pickedFree.splice(i, 1); else pickedFree.push(key) }
        else { const id = Number(key), i = picked.indexOf(id); if (i >= 0) picked.splice(i, 1); else picked.push(id) }
        paint()
      }, key === '__all__')
      const c = choice.el
      c.addEventListener('vfocus', () => {
        const top = c.getBoundingClientRect().top - grid.getBoundingClientRect().top + grid.scrollTop
        const bottom = top + c.offsetHeight
        if (top < grid.scrollTop + 10) grid.scrollTop = Math.max(0, top - 10)
        else if (bottom > grid.scrollTop + grid.clientHeight - 10) grid.scrollTop = bottom - grid.clientHeight + 10
      })
      chips.set(key, choice); grid.appendChild(c)
    })
    paint()
  }
  function paint() {
    const count = freeMode && !categories ? pickedFree.length : picked.length
    chips.forEach((chip, k) => {
      const all = k === '__all__'
      const at = freeMode && !categories ? pickedFree.indexOf(k) : picked.indexOf(Number(k))
      chip.setSelected((all && count === 0) || (!all && at >= 0), categories && !all && at >= 0 ? `Priority ${at + 1}` : '')
    })
    continueAction.setLabel(params?.modal ? 'Done' : categories && first ? 'Get started' : 'Continue')
  }
  const focusChips = () => { const c = grid.querySelector<HTMLElement>('.chip'); if (c) setFocus(c) }
  function save() {
    if (loading) return
    if (categories) { Store.setGenres(picked); if (first) { if (freeMode) Store.setFreeLangs(chosenFree); Store.setLangs(freeMode ? [] : chosenLangs); App.home() } else returnTo() }
    else if (first) { if (freeMode) chosenFree = pickedFree.slice(); else chosenLangs = picked.slice(); showStep(true); focusChips() }
    else { if (freeMode) { Store.setFreeLangs(pickedFree); void Free.loadCountryLanguages(() => {}) } else { Store.setLangs(picked); void Free.loadLangs(() => {}) } returnTo() }
  }
  function handleBack() {
    if (params?.onCancel) { params.onCancel(); return }
    if (!first) { returnTo(); return }
    if (categories) { showStep(false); focusChips(); return }
    App.go('country')
  }
  async function loadChoices() {
    loading = true; showStep(categories, false)
    await Free.load(false, () => {})
    if (disposed || Store.playlistUrl !== playlistUrl) return
    await Free.loadCountryLanguages(() => {})
    if (disposed || Store.playlistUrl !== playlistUrl) return
    loading = false; showStep(categories, false)
    // Keep keyboard focus stable when asynchronous choices replace the placeholders.
    if (document.activeElement === document.body || grid.contains(document.activeElement)) focusChips()
  }
  showStep(categories)
  return {
    el,
    mount() {
      focusFirst()
      void loadChoices()
    },
    unmount() { disposed = true },
    onBack() { handleBack(); return true },
  }
}

export { setFocus }
