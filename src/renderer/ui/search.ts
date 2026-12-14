import { glassAction, glassTextInput } from './glass'
import { Catalog, Epg } from '../catalog'
import { clear, h } from '../dom'
import { Store } from '../store'
import { Free } from '../free'
import { type Channel } from '../types'
import { searchGroups } from '../search-groups'
import { App, dialog, makeHeader, menu, type Screen } from './app'
import { channelCard, langName, refreshPremiumBadges } from './widgets'
import { categoryArtwork } from './category-artwork'

interface SearchParams {
  query?: string
  category?: string
  scrollTop?: number
}

/** Search uses the same library rail as Home, with artwork-led category browsing. */
export function searchScreen(params: SearchParams = {}): Screen {
  const header = makeHeader('search')
  let category = params.category || '', browseSignature = ''
  let pendingScroll = params.scrollTop
  const field = glassTextInput({ type: 'search', size: 'md', material: 'tinted', autoComplete: 'off', spellCheck: false,
    defaultValue: params.query || '',
    placeholder: 'Channels, programmes and more', 'aria-label': 'Search channels', clearLabel: 'Clear search',
  }, () => { pendingScroll = undefined; category = ''; update() })
  const input = field.input
  const recentRow = h('div', { class: 'desktop-search-recents' })
  const clearRecent = h('button', { class: 'desktop-search-clear', type: 'button', f: true, 'aria-label': 'Clear recent searches',
    onclick: () => dialog('Clear Searches?', 'Clearing your searches will remove your search history from this device.', 'Cancel', 'Clear',
      () => { Store.put('queries', ''); update(); input.focus({ preventScroll: true }) }, false, 'blue') }, 'Clear')
  const recentSection = h('div', { class: 'desktop-search-recent-section' },
    h('div', { class: 'desktop-search-recent-header' }, h('div', { class: 'desktop-search-label' }, 'Recent searches'), clearRecent), recentRow)
  const heading = h('h1', { class: 'desktop-search-heading' }, 'Browse')
  const back = glassAction('Back', () => { pendingScroll = undefined; category = ''; update() }, { icon: 'left', className: 'search-browse-back' }).el
  back.classList.add('search-toolbar-back')
  const none = h('div', { class: 'desktop-search-empty', role: 'status' })
  const grid = h('div', { class: 'gridin search-grid' })
  const browse = h('div', { class: 'search-browse-grid' })
  const results = h('div', { class: 'desktop-search-results' }, recentSection, heading, none, browse, grid)
  const content = h('main', { class: 'desktop-search-content' },
    h('div', { class: 'search-toolbar' }, back, field.el), results)
  const el = h('div', { class: 'screen desktop-search-screen' }, content, header.el)
  const recentQueries = () => Store.str('queries').split('|').filter(q => q.trim())
  const groups = () => searchGroups(Catalog.playableChannels(), Free.shown, c => Free.catName(c.lang))
  function open(c: Channel) {
    const query = input.value.trim()
    if (query) Store.put('queries', [query].concat(recentQueries().filter(q => q !== query)).slice(0, 5).join('|'))
    App.go('player', { id: c.id, from: { name: 'search', params: {
      query: input.value, category, scrollTop: results.scrollTop,
    } } })
  }
  function update() {
    const scrollTop = pendingScroll ?? results.scrollTop
    const query = input.value.trim(), q = query.toLowerCase(), rows = groups()
    const isBrowse = !q && !category
    const pool = Catalog.playableChannels().concat(Free.shown)
    const hits = category ? rows.find(r => r.name === category)?.list || [] : pool.filter(c =>
      (c.name + ' ' + Catalog.label(c) + ' ' + (Epg.now(Epg.cached(c.id) || [])?.title || '')).toLowerCase().includes(q))
    heading.textContent = isBrowse ? 'Browse' : category || `Results · ${hits.length}`
    back.classList.toggle('hide', !category); browse.hidden = !isBrowse; grid.hidden = isBrowse
    none.textContent = isBrowse && !rows.length ? 'Your channels will appear here when they are available.' : !isBrowse && !hits.length
      ? (Catalog.scanning ? 'Still checking channels…' : `No matches for “${query}”. Try another channel or programme.`) : ''
    const signature = rows.map(r => r.name + ':' + r.list.slice(0, 3).map(c => c.id).join(',')).join('|')
    if (signature !== browseSignature) {
      browseSignature = signature; clear(browse)
      rows.forEach(row => {
        const art = categoryArtwork(row.name)
        const tile = h('button', { class: 'search-category', type: 'button', f: true,
          style: { background: art.dark },
          onclick: () => { pendingScroll = undefined; category = row.name; update(); results.scrollTop = 0 } },
          h('img', { class: 'search-category-image', src: art.src, alt: '', loading: 'lazy', decoding: 'async', draggable: 'false' }),
          h('span', { class: 'search-category-label' }, row.name))
        tile.style.setProperty('--poster-light', art.light)
        tile.style.setProperty('--poster-dark', art.dark)
        browse.appendChild(tile)
      })
    }
    clear(grid)
    if (!isBrowse) hits.slice(0, 60).forEach(c => grid.appendChild(channelCard(c, c.url ? Free.catName(c.lang) : langName(c.lang), () => open(c), () => Catalog.toggleFav(c.id), () => menu(h('span', null, Catalog.label(c)), [
      { label: 'Watch Live', primary: true, act: () => open(c) },
      { label: 'Programme guide', act: () => App.go('guide', { id: c.id }) },
      { label: Catalog.isFav(c.id) ? 'Remove from favourites' : 'Add to favourites', act: () => { Catalog.toggleFav(c.id) } },
    ]))))
    refreshPremiumBadges(grid)
    clear(recentRow)
    const recents = recentQueries()
    recentSection.hidden = !isBrowse || recents.length === 0
    recents.forEach(q => recentRow.appendChild(h('button', { class: 'desktop-search-chip', type: 'button', f: true,
      onclick: () => { pendingScroll = undefined; field.setValue(q); category = ''; update(); input.focus() } }, q)))
    // Keep the return position until asynchronously loaded channels are available.
    if (isBrowse || hits.length) {
      results.scrollTop = scrollTop
      pendingScroll = undefined
    }
  }
  input.addEventListener('keydown', event => {
    if (event.key === 'Escape' && (input.value || category)) { pendingScroll = undefined; field.setValue(''); category = ''; update(); event.stopPropagation() }
  })
  return {
    el,
    mount() { Catalog.onChange = () => { header.update(); update() }; Catalog.start(false); update(); input.focus({ preventScroll: true }) },
    unmount() { Catalog.onChange = null },
    onBack() { if (category || input.value) { pendingScroll = undefined; category = ''; field.setValue(''); update() } else App.go('home'); return true },
  }
}
