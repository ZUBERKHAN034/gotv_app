import { Catalog } from '../catalog'
import { clear, h } from '../dom'
import { Free } from '../free'
import { Store } from '../store'
import { GENRES, type Channel } from '../types'
import { focused, focusFirst, setFocus } from '../nav/focus'
import { App, makeHeader, menu, type Name, type Screen } from './app'
import { channelCard, langName, refreshPremiumBadges } from './widgets'
import { glassAction, glassSegments } from './glass'
import { Order } from './reorder'
import { stopCardPreview } from './card-preview'

type Kind = 'jio' | 'free' | 'hd'
const BATCH = 36
const saved: Partial<Record<Kind, { category: string; byGenre: boolean; limit: number; scroll: number }>> = {}

/** The same artwork cards as Home, with categories and incremental browsing. */
export function channelBrowserScreen(kind: Kind): Screen {
  const name: Name = kind === 'jio' ? 'jiotv' : kind === 'free' ? 'freetv' : 'hd'
  const groupingKey = kind === 'free' ? 'freeByGenre' : 'liveByGenre'
  const state = saved[kind] || (saved[kind] = { category: '*', byGenre: Store.str(groupingKey) !== '0', limit: BATCH, scroll: 0 })
  const header = makeHeader(name)
  let premiumOnly = Store.str('premiumOnlyJio') === '1'
  let items: Channel[] = [], signature = '', categorySignature = '', mounted = false
  let requestedLanguages: Channel[] | null = null
  const categoryList = h('nav', { class: 'channel-browser-categories', 'aria-label': 'Channel categories' })
  const grid = h('div', { class: 'channel-grid', 'aria-label': 'Channels' })
  const heading = h('h2')
  const count = h('span', { class: 'channel-browser-count' })
  const empty = h('p', { class: 'channel-browser-empty', role: 'status' })
  const next = h('button', { class: 'channel-browser-more', type: 'button', f: true, onclick: () => appendBatch() }, 'Show more channels')
  const scroll = h('div', { class: 'channel-browser-scroll' }, h('div', { class: 'channel-browser-section' }, heading, count), grid, empty, next)
  const grouping = kind !== 'hd' ? glassSegments('Group channels by', state.byGenre ? 'genre' : 'language', [['Genre', 'genre'], ['Language', 'language']], value => {
    state.byGenre = value === 'genre'; Store.put(groupingKey, state.byGenre ? '1' : '0')
    if (Free.languageError) requestedLanguages = null
    state.category = '*'; state.limit = BATCH; state.scroll = 0; signature = ''; refresh(); scroll.scrollTop = 0
  }, 'md') : null
  const premiumFilter = kind === 'jio' ? glassAction('Show premium channels only', () => {
    premiumOnly = !premiumOnly; Store.put('premiumOnlyJio', premiumOnly ? '1' : '0')
    state.limit = BATCH; state.scroll = 0; signature = ''
    stopCardPreview(); refresh(); scroll.scrollTop = 0
  }, { icon: 'crown', iconOnly: true, className: 'channel-premium-filter' }) : null
  const el = h('div', { class: 'screen channel-browser-screen' },
    h('main', { class: 'channel-browser-content' },
      h('div', { class: 'channel-browser-toolbar' }, h('h1', null, kind === 'jio' ? 'Jio TV' : kind === 'free' ? 'Go TV' : 'HD'),
        grouping ? h('div', { class: 'channel-browser-tools' }, premiumFilter?.el, grouping) : null),
      h('div', { class: 'channel-browser-layout' }, categoryList, scroll)), header.el)
  scroll.addEventListener('scroll', () => { state.scroll = scroll.scrollTop }, { passive: true })
  const observer = new IntersectionObserver(entries => {
    if (mounted && entries.some(entry => entry.isIntersecting)) appendBatch()
  }, { root: scroll, rootMargin: '500px' })

  function pool(): Channel[] {
    if (kind === 'free') return Catalog.freeChannels()
    if (kind === 'jio') return Catalog.playableChannels().filter(ch => !premiumOnly || (!ch.url && ch.premium))
    return Catalog.playableChannels().filter(ch => ch.hd).concat(Catalog.freeChannels().filter(ch => ch.hd))
  }
  function categories(ch: Channel): string[] {
    if (kind === 'free') {
      if (state.byGenre) return [Free.catName(ch.lang)]
      const languages = Array.from(new Set((Free.channelLanguages.get(ch.id) || ch.languages || []).map(name => name.trim()).filter(name => name && !/^(unknown|undefined)$/i.test(name))))
      return languages.length ? languages : ['Other languages']
    }
    if (kind === 'hd') return [ch.url ? 'Go TV' : 'Jio TV']
    return [state.byGenre ? String(GENRES.some(([id]) => id === ch.cat) ? ch.cat : 0) : String(ch.lang)]
  }
  function ensureLanguages() {
    if (!mounted || kind !== 'free' || state.byGenre || !Free.channels.length || !Free.loadedUrl || Free.loadedRequestUrl !== Store.playlistUrl) return
    if (Free.languageForUrl === Free.loadedUrl && !Free.languageError || requestedLanguages === Free.channels) return
    requestedLanguages = Free.channels
    void Free.loadCountryLanguages(() => { if (mounted) refresh() }).catch(() => { if (mounted) refresh() })
  }
  function categoryName(key: string): string {
    if (key === '*') return kind === 'jio' && premiumOnly ? 'Premium channels' : 'All channels'
    if (kind !== 'jio') return /^(undefined|unknown|other)$/i.test(key) ? 'More channels' : key
    return state.byGenre ? GENRES.find(([id]) => String(id) === key)?.[1] || 'Other' : langName(Number(key))
  }
  function play(ch: Channel) {
    stopCardPreview()
    App.go('player', { id: ch.id, list: kind, chs: items.slice(), from: { name } })
  }
  function options(ch: Channel) {
    menu(h('span', null, Catalog.label(ch)), [
      { label: 'Watch Live', primary: true, act: () => play(ch) },
      { label: 'Programme guide', act: () => App.go('guide', { id: ch.id }) },
      { label: Catalog.isFav(ch.id) ? 'Remove from favourites' : 'Add to favourites', act: () => { Catalog.toggleFav(ch.id) } },
    ])
  }
  function appendBatch(limit = grid.children.length + BATCH) {
    const end = Math.min(items.length, limit)
    for (let index = grid.children.length; index < end; index++) {
      const ch = items[index]
      const card = channelCard(ch, ch.url ? Free.catName(ch.lang) : langName(ch.lang), () => play(ch), () => { Catalog.toggleFav(ch.id) }, () => options(ch))
      card.addEventListener('vfocus', () => card.scrollIntoView({ block: 'nearest', inline: 'nearest' }))
      grid.appendChild(card)
    }
    state.limit = Math.max(BATCH, end)
    next.hidden = end >= items.length
  }
  function select(key: string) {
    if (key === state.category) return
    state.category = key; state.limit = BATCH; state.scroll = 0; signature = ''
    stopCardPreview(); refresh(); scroll.scrollTop = 0
  }
  function refresh() {
    ensureLanguages()
    header.update()
    categoryList.setAttribute('aria-label', kind !== 'hd' && !state.byGenre ? 'Channel languages' : 'Channel categories')
    if (premiumFilter) {
      premiumFilter.setLabel(premiumOnly ? 'Show all channels' : 'Show premium channels only')
      premiumFilter.button.setAttribute('aria-pressed', String(premiumOnly))
    }
    const all = pool(), counts = new Map<string, number>()
    for (const ch of all) for (const key of categories(ch)) counts.set(key, (counts.get(key) || 0) + 1)
    let keys = Array.from(counts.keys())
    if (kind === 'free' && state.byGenre) keys = Order.arrange(Free.cats.filter(key => counts.has(key)), 'free', key => key)
    else if (kind === 'free') keys.sort((a, b) => Number(a === 'Other languages') - Number(b === 'Other languages') || (counts.get(b) || 0) - (counts.get(a) || 0) || a.localeCompare(b))
    else if (kind === 'jio' && state.byGenre) keys = Order.arrange(GENRES.map(([id]) => String(id)).concat('0').filter(key => counts.has(key)), 'jio.genre', key => key)
    else if (kind === 'jio') keys = Order.arrange(keys.sort((a, b) => (counts.get(b) || 0) - (counts.get(a) || 0)), 'jio.lang', key => key)
    if (state.category !== '*' && !counts.has(state.category)) state.category = '*'
    const newCategories = JSON.stringify([state.byGenre, premiumOnly, all.length, keys.map(key => [key, counts.get(key)])])
    if (categorySignature !== newCategories) {
      categorySignature = newCategories; clear(categoryList)
      for (const key of ['*', ...keys]) {
        categoryList.appendChild(h('button', { class: 'channel-category', type: 'button', f: true, 'data-category': key, onclick: () => select(key) },
          h('span', null, categoryName(key)), h('span', { class: 'channel-category-count' }, key === '*' ? all.length : counts.get(key))))
      }
    }
    for (const button of Array.from(categoryList.children)) button.setAttribute('aria-current', button.getAttribute('data-category') === state.category ? 'true' : 'false')
    const shown = state.category === '*' ? all : all.filter(ch => categories(ch).includes(state.category))
    heading.textContent = categoryName(state.category)
    count.textContent = `${shown.length} ${shown.length === 1 ? 'channel' : 'channels'}${kind === 'jio' && premiumOnly && state.category !== '*' ? ' · Premium only' : ''}`
    if (kind === 'free' && !state.byGenre && Free.languageLoading) count.textContent += ' · Loading languages…'
    empty.hidden = !!shown.length
    empty.textContent = kind === 'free' && Free.loading || kind !== 'free' && Catalog.scanning ? 'Loading channels…'
      : Free.error && kind === 'free' ? 'Channels could not be loaded. Try again later.' : 'No channels in this category.'
    const newSignature = shown.map(ch => ch.id).join(',')
    if (signature !== newSignature || grid.children.length === 0) {
      signature = newSignature; items = shown; stopCardPreview(); clear(grid); appendBatch(state.limit)
    }
    refreshPremiumBadges(grid)
  }
  return {
    el,
    mount() { mounted = true; Catalog.onChange = refresh; Catalog.start(false); refresh(); observer.observe(next); scroll.scrollTop = state.scroll; focusFirst('.channel-category[aria-current="true"]') },
    unmount() { mounted = false; observer.disconnect(); stopCardPreview(); Catalog.onChange = null },
    onKey(action) {
      const target = focused()
      if (action.type !== 'dir' || !target) return false
      if (categoryList.contains(target)) {
        if (action.dir === 'right' && grid.firstElementChild) { setFocus(grid.firstElementChild as HTMLElement); return true }
        if (action.dir === 'up' || action.dir === 'down') {
          const buttons = Array.from(categoryList.children) as HTMLElement[]
          const nextIndex = buttons.indexOf(target) + (action.dir === 'down' ? 1 : -1)
          if (buttons[nextIndex]) { setFocus(buttons[nextIndex]); buttons[nextIndex].scrollIntoView({ block: 'nearest' }) }
          return true
        }
      }
      if (grid.contains(target)) {
        const card = target.closest('.channel-card') as HTMLElement | null
        if (card && action.dir === 'left' && card.offsetLeft === (grid.firstElementChild as HTMLElement)?.offsetLeft) {
          setFocus(categoryList.querySelector('[aria-current="true"]')); return true
        }
        if (action.dir === 'down' && card && Array.from(grid.children).indexOf(card) >= grid.children.length - 6) appendBatch()
      }
      return false
    },
  }
}
