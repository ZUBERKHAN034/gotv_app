import { Catalog } from '../catalog'
import { clear, h } from '../dom'
import { Free } from '../free'
import { Store } from '../store'
import { focusFirst } from '../nav/focus'
import { searchGroups } from '../search-groups'
import type { Channel } from '../types'
import { App, type Screen } from './app'
import { glassAction, glassChoice } from './glass'

interface GenreParams { onClose?: () => void }

/** App-wide browsing choices; Home row priority is a separate preference. */
export function genreScreen(params: GenreParams = {}): Screen {
  let picked = Store.genreFilter.slice(), disposed = false
  let previousChange: (() => void) | null = null
  const onChange = () => { previousChange?.(); render() }
  const choices = new Map<string, ReturnType<typeof glassChoice>>()
  const grid = h('div', { class: 'chips language-options genre-filter-options' })
  const status = h('p', { class: 'genre-filter-status', role: 'status' })
  const close = () => { if (params.onClose) params.onClose(); else App.go('home') }
  const el = h('div', { class: 'preference-content preference-choices' },
    h('p', { class: 'lead' }, 'Choose the genres shown across the app.'), status, grid,
    h('div', { class: 'preference-actions' }, glassAction('Cancel', close).el, glassAction('Done', () => { Store.setGenreFilter(picked); close() }, { primary: true }).el))
  function count(channels: Channel[]) {
    const go = channels.filter(ch => !!ch.url).length
    return Store.jioAvailable && Store.loggedIn ? `Jio TV ${channels.length - go} • Go TV ${go} = ${channels.length}` : `${channels.length} channels`
  }
  function paint() {
    choices.forEach((choice, key) => choice.setSelected(key === '*' ? picked.length === 0 : picked.includes(key)))
    status.textContent = picked.length ? `${picked.length} selected` : 'All genres'
  }
  function render() {
    if (disposed) return
    // Use the full country catalogue so choosing a genre never hides the other choices.
    const jio = Store.jioAvailable && Store.loggedIn ? Catalog.all : []
    const free = Free.loadedRequestUrl === Store.playlistUrl ? Free.channels : []
    const groups = searchGroups(jio, free, ch => Free.catName(ch.lang))
    const previousScroll = grid.scrollTop
    clear(grid); choices.clear()
    const add = (key: string, name: string, channels: Channel[]) => {
      const choice = glassChoice(name, () => {
        if (key === '*') picked = []
        else picked = picked.includes(key) ? picked.filter(value => value !== key) : [...picked, key]
        paint()
      }, key === '*', count(channels))
      choices.set(key, choice); grid.appendChild(choice.el)
    }
    add('*', 'All genres', [...jio, ...free])
    groups.forEach(group => add(group.name.toLowerCase(), group.name, group.list))
    // Keep saved choices removable if a playlist temporarily loses their channels.
    picked.filter(key => !choices.has(key)).forEach(key => add(key, key.charAt(0).toUpperCase() + key.slice(1), []))
    grid.scrollTop = previousScroll; paint()
  }
  return {
    el,
    mount() {
      previousChange = Catalog.onChange; Catalog.onChange = onChange
      render(); focusFirst('.chip')
      void Free.load(false, () => { if (!disposed) render() }).then(() => { if (!disposed) render() })
    },
    unmount() { disposed = true; if (Catalog.onChange === onChange) Catalog.onChange = previousChange },
    onBack() { close(); return true },
  }
}
