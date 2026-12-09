import { Catalog } from '../catalog'
import { clear, h, icon } from '../dom'
import { Store } from '../store'
import { Free } from '../free'
import type { Channel } from '../types'
import { App, makeHeader, type Screen } from './app'
import { card, langName } from './widgets'

/** Desktop search: native text entry, recent searches, and a scrollable result grid. */
export function searchScreen(): Screen {
  const header = makeHeader('search')
  const input = h('input', {
    class: 'desktop-search-input', type: 'search', autocomplete: 'off', spellcheck: 'false',
    placeholder: 'Search channels, programmes, sports', 'aria-label': 'Search channels',
  }) as HTMLInputElement
  const recentRow = h('div', { class: 'desktop-search-recents' })
  const recentSection = h('div', { class: 'desktop-search-recent-section' },
    h('div', { class: 'desktop-search-label' }, 'Recent searches'), recentRow)
  const heading = h('h2', { class: 'desktop-search-heading' })
  const none = h('div', { class: 'desktop-search-empty' })
  const grid = h('div', { class: 'gridin search-grid' })
  const content = h('main', { class: 'desktop-search-content' },
    h('h1', { class: 'desktop-search-title' }, 'Search'),
    h('div', { class: 'desktop-search-field' }, icon('search', 25), input),
    recentSection,
    h('div', { class: 'desktop-search-result-head' }, heading),
    h('div', { class: 'desktop-search-results' }, none, grid))
  const el = h('div', { class: 'screen desktop-search-screen' }, content, header.el)

  const recentQueries = () => Store.str('queries').split('|').filter((q) => q.trim())
  function open(c: Channel) {
    const query = input.value.trim()
    if (query) Store.put('queries', [query].concat(recentQueries().filter((q) => q !== query)).slice(0, 5).join('|'))
    App.go('player', { id: c.id, from: { name: 'search' } })
  }
  function update() {
    const query = input.value.trim()
    const pool = Catalog.playableChannels().concat(Free.shown)
    const q = query.toLowerCase()
    const hits = !q
      ? (Catalog.favourites().length ? Catalog.favourites() : Catalog.recents().length ? Catalog.recents() : pool.slice(0, 12))
      : pool.filter((c) => (c.name + ' ' + Catalog.label(c)).toLowerCase().includes(q))
    heading.textContent = !q ? 'Suggested channels' : `Results · ${hits.length}`
    none.textContent = q && !hits.length
      ? (Catalog.scanning ? 'Still checking channels. Try again in a moment.' : `No matches for “${query}”. Try another channel name.`)
      : !q && !hits.length ? 'No channels are available yet.' : ''
    clear(grid)
    hits.slice(0, 30).forEach((c) => grid.appendChild(card(c, c.url ? Free.catName(c.lang) : langName(c.lang), () => open(c), () => { Catalog.toggleFav(c.id) })))
    clear(recentRow)
    const recents = recentQueries()
    recentSection.hidden = recents.length === 0
    recents.forEach((q) => recentRow.appendChild(h('button', {
      class: 'desktop-search-chip', type: 'button', onclick: () => { input.value = q; update(); input.focus() },
    }, q)))
  }
  input.addEventListener('input', update)
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && input.value) { input.value = ''; update(); event.stopPropagation() }
  })

  return {
    el,
    mount() { Catalog.onChange = () => { header.update(); update() }; Catalog.start(false); update(); input.focus() },
    unmount() { Catalog.onChange = null },
    onBack() { App.go('home'); return true },
  }
}
