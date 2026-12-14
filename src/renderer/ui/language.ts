import { glassAction, glassChoice, glassGetStartedAction, glassSegments } from './glass'
import { h, icon, clear } from '../dom'
import { focusFirst, setFocus } from '../nav/focus'
import { Store } from '../store'
import { Free } from '../free'
import { Catalog } from '../catalog'
import { searchGroups } from '../search-groups'
import { selectionOptions } from '../selection-options'
import { App, type Name, type Screen } from './app'
import { artBg } from './widgets'

/**
 * Onboarding chooses languages and app-wide genres. Settings separately manages Home genre order.
 */
export function languageScreen(params?: { first?: boolean; categories?: boolean; returnTo?: Name; modal?: boolean; settingsBack?: boolean; onDone?: () => void; onCancel?: () => void }): Screen {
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
  let pickedGenres = Store.genreFilter.slice()
  let chips = new Map<string, ReturnType<typeof glassChoice>>()
  let customOrder = Store.genres.length > 0
  let categoryRows = new Map<string, { el: HTMLElement; select: HTMLButtonElement; rank: HTMLElement; up: HTMLButtonElement; down: HTMLButtonElement }>()
  const back = glassAction(params?.modal ? 'Cancel' : destinationLabel, () => handleBack(), params?.modal ? {} : { icon: 'left' }).el
  const autoSaveOrder = !!params?.modal && !!params?.categories
  const continueAction = glassAction('Continue', () => save(), { primary: true })
  const getStarted = first ? glassGetStartedAction(() => {
    Store.setGenreFilter(pickedGenres)
    if (freeMode) Store.setFreeLangs(chosenFree)
    Store.setLangs(freeMode ? [] : chosenLangs)
  }, () => App.home()) : null
  const go = continueAction.button
  go.dataset.go = ''
  const categoryTools = h('div', { class: 'category-order-mode' })
  const grid = h('div', { class: 'chips language-options' })
  const step = h('div', { class: 'step' }), heading = h('h1'), lead = h('div', { class: 'lead' })
  const intro = h('div', { class: 'lleft', style: { top: '300px' } },
    first ? h('div', { class: 'onboarding-back' }, back) : null, step, heading, lead)
  const card = h('div', { class: 'card2 language-card', style: { width: '900px', top: '110px' } }, categoryTools, grid, h('div', { class: 'language-actions' }, first ? null : back, continueAction.el, getStarted))
  const el = params?.modal ? h('div', { class: 'preference-content preference-choices' }, lead, categoryTools, grid,
    autoSaveOrder ? null : h('div', { class: 'preference-actions' }, params?.settingsBack ? null : back, continueAction.el)) : h('div', { class: 'screen' + (first ? ' onboarding-choices' : '') },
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
    heading.textContent = cats ? (first ? 'Genre' : 'Genre order') : 'Languages'
    lead.textContent = cats ? (first ? 'Choose the genres shown across the app, or keep them all.' : 'Arrange your Home page.')
      : 'Choose your languages, or keep them all.'
    chips = new Map(); categoryRows = new Map(); clear(grid); clear(categoryTools); categoryTools.hidden = !cats || first; grid.scrollTop = 0
    grid.classList.toggle('category-priority-list', cats && !first)
    grid.classList.toggle('genre-filter-options', cats && first)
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
    if (cats && first) {
      const jio = Store.jioAvailable && Store.loggedIn ? Catalog.all : []
      const free = current ? Free.channels : []
      const groups = searchGroups(jio, free, ch => Free.catName(ch.lang))
      const add = (key: string, name: string, channels: typeof free) => {
        const goCount = channels.filter(ch => !!ch.url).length
        const count = Store.jioAvailable && Store.loggedIn
          ? `Jio TV ${channels.length - goCount} • Go TV ${goCount} = ${channels.length}` : `${channels.length} channels`
        const choice = glassChoice(name, () => {
          if (key === '__all__') pickedGenres = []
          else pickedGenres = pickedGenres.includes(key) ? pickedGenres.filter(value => value !== key) : [...pickedGenres, key]
          paint()
        }, key === '__all__', count)
        chips.set(key, choice); grid.appendChild(choice.el)
      }
      add('__all__', 'All genres', [...jio, ...free])
      groups.forEach(group => add(group.name.toLowerCase(), group.name, group.list))
      pickedGenres.filter(key => !chips.has(key)).forEach(key => add(key, key.charAt(0).toUpperCase() + key.slice(1), []))
      if (Free.error) grid.appendChild(h('div', { class: 'selection-empty', role: 'status' },
        h('p', null, 'Couldn’t load genres. Try again or continue with all.'),
        glassAction('Try again', () => { void loadChoices() }).el))
      paint()
      return
    }
    const available = cats ? data.categories : data.languages
    const keys = new Set(available.map(([key]) => key))
    if (cats || !freeMode) picked = picked.filter(id => keys.has(String(id)))
    else pickedFree = pickedFree.filter(name => keys.has(name))
    if (cats) {
      categoryTools.appendChild(glassSegments('Genre order', customOrder ? 'custom' : 'auto', [['Auto', 'auto'], ['Custom', 'custom']], value => {
        customOrder = value === 'custom'
        if (!customOrder) picked = []
        saveOrder(); paint()
      }, 'md'))
      if (!available.length) grid.appendChild(h('p', { class: 'selection-empty', role: 'status' }, 'Genres will appear when channels are available.'))
      available.forEach(([key, name, count]) => {
        const rank = h('span', { class: 'category-order-rank', 'aria-hidden': 'true' })
        const select = h('button', { type: 'button', f: true, class: 'category-order-select',
          'aria-label': `Prioritize ${name}`, onclick: () => {
            const id = Number(key), index = picked.indexOf(id)
            if (index < 0) picked.push(id); else picked.splice(index, 1)
            saveOrder(); paint(); setFocus(select)
          } }, rank, h('span', { class: 'category-order-name' }, name)) as HTMLButtonElement
        const move = (direction: number) => {
          const index = picked.indexOf(Number(key)), next = index + direction
          if (index < 0 || next < 0 || next >= picked.length) return
          ;[picked[index], picked[next]] = [picked[next], picked[index]]
          saveOrder(); paint(); setFocus(select)
        }
        const up = h('button', { type: 'button', f: true, 'aria-label': `Move ${name} up`, onclick: () => move(-1) }, icon('up', 18)) as HTMLButtonElement
        const down = h('button', { type: 'button', f: true, 'aria-label': `Move ${name} down`, onclick: () => move(1) }, icon('down', 18)) as HTMLButtonElement
        const split = data.categoryCounts.get(key)
        const splitCount = Store.jioAvailable && Store.loggedIn && split
        const label = splitCount ? `Jio TV ${split.jio} • Go TV ${split.go} = ${count}` : String(count)
        const row = h('div', { class: 'category-priority-row' }, select, h('div', { class: 'category-priority-controls' }, up, down),
          h('span', { class: 'category-order-count' + (splitCount ? ' provider-count' : '') }, label))
        categoryRows.set(key, { el: row, select, rank, up, down }); grid.appendChild(row)
      })
      paint()
      return
    }
    const splitLanguages = Store.jioAvailable && Store.loggedIn
    const languageCount = (key: string) => {
      const counts = key === '__all__' ? data.providerCounts : data.languageCounts.get(key)
      return splitLanguages && counts ? `Jio TV ${counts.jio} • Go TV ${counts.go} = ${counts.jio + counts.go}` : ''
    }
    const options: Array<[string, string]> = [
      ['__all__', splitLanguages ? 'All languages' : `All languages${data.total ? ` · ${data.total}` : ''}`],
      ...available.map(([key, name, count]): [string, string] => [key, splitLanguages ? name : `${name} · ${count}`]),
    ]
    if (!available.length || (!cats && Free.languageError)) {
      const message = Free.error ? 'Couldn’t load channels. Try again or continue with all.'
        : cats ? 'Genre details are unavailable. All channels will be included.'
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
      }, key === '__all__', languageCount(key))
      const c = choice.el
      c.addEventListener('vfocus', () => {
        const top = c.getBoundingClientRect().top - grid.getBoundingClientRect().top + grid.scrollTop
        const bottom = top + c.offsetHeight
        if (top < grid.scrollTop + 10) grid.scrollTop = Math.max(0, top - 10)
        else if (bottom > grid.scrollTop + grid.clientHeight - 10) grid.scrollTop = bottom - grid.clientHeight + 10
      })
      chips.set(key, choice)
      grid.appendChild(c)
    })
    paint()
  }
  function saveOrder() { if (autoSaveOrder) Store.setGenres(picked) }

  function paint() {
    if (first && categories) {
      chips.forEach((chip, key) => chip.setSelected(key === '__all__' ? pickedGenres.length === 0 : pickedGenres.includes(key)))
      continueAction.setLabel('Get started')
      return
    }
    const count = freeMode && !categories ? pickedFree.length : picked.length
    chips.forEach((chip, k) => {
      const all = k === '__all__'
      const at = freeMode && !categories ? pickedFree.indexOf(k) : picked.indexOf(Number(k))
      chip.setSelected((all && count === 0) || (!all && at >= 0), categories && !all && at >= 0 ? `Priority ${at + 1}` : '')
    })
    if (categories) {
      lead.textContent = customOrder ? 'Choose which genres appear first on Home. Use the arrows to reorder.' : 'Genres on Home are arranged automatically.'
      grid.classList.toggle('category-order-auto', !customOrder)
      const ordered = [...picked.map(String), ...[...categoryRows.keys()].filter(key => !picked.includes(Number(key)))]
      ordered.forEach((key, position) => {
        const row = categoryRows.get(key)
        if (!row) return
        const index = picked.indexOf(Number(key))
        row.el.classList.toggle('prioritized', index >= 0)
        row.select.disabled = !customOrder
        row.select.setAttribute('aria-pressed', String(index >= 0))
        row.rank.textContent = customOrder ? (index >= 0 ? String(index + 1) : '+') : String(position + 1)
        row.select.setAttribute('aria-description', !customOrder ? `Position ${position + 1} on Home, automatic order` : index >= 0 ? `Position ${index + 1} on Home` : 'Automatic order')
        row.up.disabled = index <= 0
        row.down.disabled = index < 0 || index === picked.length - 1
        grid.appendChild(row.el)
      })
    }
    continueAction.setLabel(params?.modal ? 'Done' : categories && first ? 'Get started' : 'Continue')
  }
  const focusChips = () => { const c = grid.querySelector<HTMLElement>('.chip, .category-order-select:not(:disabled)'); if (c) setFocus(c) }
  function save() {
    if (loading) return
    if (categories) {
      if (first) { Store.setGenreFilter(pickedGenres); if (freeMode) Store.setFreeLangs(chosenFree); Store.setLangs(freeMode ? [] : chosenLangs); App.home() }
      else { Store.setGenres(picked); returnTo() }
    }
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
