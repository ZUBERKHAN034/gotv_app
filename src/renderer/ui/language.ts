import { h, icon, brandMark, clear } from '../dom'
import { focusFirst, setFocus } from '../nav/focus'
import { Store } from '../store'
import { Free } from '../free'
import { GENRES, LANGUAGES } from '../types'
import { App, type Name, type Screen } from './app'
import { artBg } from './widgets'

/**
 * Language and category choice, shown on first run as two steps and again from Settings one at a time. Languages limit which channels are listed;
 * categories, in the order they are picked, set the order of the rows on Home. Port of LanguageActivity.
 */
export function languageScreen(params?: { first?: boolean; categories?: boolean; returnTo?: Name }): Screen {
  const first = !!(params && params.first)
  const returnTo = () => App.go(params?.returnTo || 'settings', params?.returnTo ? undefined : { cat: 0 })
  const destinationLabel = params?.returnTo === 'home' || first ? 'Home' : 'Settings'
  let categories = !!(params && params.categories)
  const freeMode = !Store.jioAvailable
  let chosenLangs: number[] = Store.langs.slice()
  let chosenFree: string[] = Store.freeLangs.slice()
  let picked: number[] = []
  let pickedFree: string[] = []
  let chips = new Map<string, HTMLElement>()
  const back = h('div', { class: 'btn', f: true, style: { height: '80px', marginRight: '16px' }, onclick: () => handleBack() }, icon('left', 22), destinationLabel)
  const go = h('div', { class: 'bigbtn go', f: true, 'data-go': true, style: { flex: '1', marginTop: '0' }, onclick: () => save() })
  const grid = h('div', { class: 'chips language-options' })
  const step = h('div', { class: 'step' }), heading = h('h1'), lead = h('div', { class: 'lead' })
  const sectionLabel = h('span', { class: 'brand-section' })
  const intro = h('div', { class: 'lleft', style: { top: '300px' } }, step, heading, lead)
  const card = h('div', { class: 'card2 language-card', style: { width: '900px', top: '110px' } }, grid, h('div', { class: 'language-actions' }, back, go))
  const el = h('div', { class: 'screen' },
    h('div', { class: 'bg-art', style: { background: artBg('language') } }), h('div', { class: 'bg-shade' }),
    h('div', { class: 'lbrand' }, brandMark(40), 'GO TV', h('span', { class: 'brand-divider', 'aria-hidden': 'true' }, '|'), sectionLabel),
    intro,
    card)

  function showStep(cats: boolean) {
    categories = cats
    picked = (cats ? Store.genres : Store.langsDone ? Store.langs : chosenLangs).slice()
    pickedFree = (Store.langsDone ? Store.freeLangs : chosenFree).slice()
    const label = cats ? 'Categories' : 'Languages'
    sectionLabel.textContent = label.toUpperCase()
    step.textContent = first ? `Step ${cats ? 2 : 1} of 2` : ''
    step.hidden = !first
    intro.classList.toggle('no-step', !first)
    heading.textContent = cats ? 'What do you like?' : 'What do you watch?'
    lead.textContent = cats ? 'Pick your favourites, most important first. Home shows their rows in that order. You can change this any time in Settings.'
      : 'Pick one or more. Only channels in these languages are listed, and they are checked first. You can change this any time in Settings.'
    chips = new Map(); clear(grid); grid.scrollTop = 0
    grid.classList.toggle('free-language-options', !cats && freeMode)
    const options: Array<[string, string]> = cats ? [['__all__', 'All categories'], ...GENRES.map(([id, name]): [string, string] => [String(id), name])]
      : [['__all__', 'All languages'] as [string, string]].concat(freeMode ? Free.availableLanguages.map(([name, count]) => [name, `${name} · ${count}`] as [string, string])
        : Object.keys(LANGUAGES).map((k) => [k, LANGUAGES[Number(k)]]))
    if (!cats && freeMode && options.length === 1) grid.appendChild(h('div', { class: 'lead' }, Free.error || (Free.languageLoading || Free.loading || !Free.channels.length ? 'Finding channel languages…' : Free.languageError || 'No language information is available for this playlist. All channels will be shown.')))
    options.forEach(([key, name]) => {
      // A category shows its place in your order; a language just a tick.
      const c = h('div', { class: 'chip', f: true, onclick: () => {
        if (key === '__all__') { pickedFree = []; picked = [] }
        else if (freeMode && !cats) { const i = pickedFree.indexOf(key); if (i >= 0) pickedFree.splice(i, 1); else pickedFree.push(key) }
        else { const id = Number(key), i = picked.indexOf(id); if (i >= 0) picked.splice(i, 1); else picked.push(id) }
        paint()
      } }, name, cats && key !== '__all__' ? h('span', { class: 'ord' }) : icon('check', 24))
      c.addEventListener('vfocus', () => {
        const top = c.getBoundingClientRect().top - grid.getBoundingClientRect().top + grid.scrollTop
        const bottom = top + c.offsetHeight
        if (top < grid.scrollTop + 10) grid.scrollTop = Math.max(0, top - 10)
        else if (bottom > grid.scrollTop + grid.clientHeight - 10) grid.scrollTop = bottom - grid.clientHeight + 10
      })
      chips.set(key, c); grid.appendChild(c)
    })
    paint()
  }
  function paint() {
    const count = freeMode && !categories ? pickedFree.length : picked.length
    chips.forEach((chip, k) => {
      const all = k === '__all__'
      const at = freeMode && !categories ? pickedFree.indexOf(k) : picked.indexOf(Number(k))
      if ((all && count === 0) || (!all && at >= 0)) chip.classList.add('on'); else chip.classList.remove('on')
      const ord = chip.querySelector('.ord'); if (ord) ord.textContent = at >= 0 ? String(at + 1) : ''
    })
    go.textContent = count ? `Continue  ·  ${count} selected` : 'Continue'
    go.className = 'bigbtn go' + (go.classList.contains('focus') ? ' focus' : '')
  }
  const focusChips = () => { const c = grid.firstElementChild as HTMLElement | null; if (c) setFocus(c) }
  function save() {
    if (categories) { Store.setGenres(picked); if (first) { if (freeMode) Store.setFreeLangs(chosenFree); Store.setLangs(freeMode ? [] : chosenLangs); App.home() } else returnTo() }
    else if (first) { if (freeMode) chosenFree = pickedFree.slice(); else chosenLangs = picked.slice(); showStep(true); focusChips() }
    else { if (freeMode) { Store.setFreeLangs(pickedFree); void Free.loadCountryLanguages(() => {}) } else { Store.setLangs(picked); void Free.loadLangs(() => {}) } returnTo() }
  }
  function handleBack() {
    if (!first) { returnTo(); return }
    if (categories) { showStep(false); focusChips(); return }
    if (!Store.langsDone) { Store.setLangs([]); if (freeMode) Store.setFreeLangs([]) }
    App.home()
  }
  showStep(categories)
  return {
    el,
    mount() {
      focusFirst()
      if (freeMode && !categories) void Free.load(false, () => { if (App.name === 'language') showStep(false) }).then(() => {
        if (App.name !== 'language') return
        void Free.loadCountryLanguages(() => { if (App.name === 'language') showStep(false) })
      })
    },
    onBack() { handleBack(); return true },
  }
}

export { setFocus }
