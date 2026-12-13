import { Catalog } from '../catalog'
import { Free } from '../free'
import { clear, h, icon } from '../dom'
import { focused, focusFirst, setFocus } from '../nav/focus'
import { LANGUAGES, type Channel } from '../types'
import { App, makeHeader, menu, type Screen } from './app'
import { logoBox, channelStatus, refreshPremiumBadges } from './widgets'
import { glassAction } from './glass'

/** A desktop collection with direct playback and visible channel actions. */
export function favouritesScreen(params?: { focus?: string }): Screen {
  const header = makeHeader('favs')
  let items: Channel[] = []
  let sig = ''
  let playback: { channelId: string; playing: boolean } | null = null
  let disposed = false, checkingPlayback = false, playbackTimer = 0
  function paintPlayback() {
    for (const row of Array.from(list.children) as HTMLElement[]) {
      const active = row.dataset.id === playback?.channelId
      row.classList.toggle('is-current', active)
      row.classList.toggle('is-playing', active && !!playback?.playing)
      const button = row.querySelector<HTMLButtonElement>('.favourites-channel')!
      const channel = items.find(c => c.id === row.dataset.id)
      if (channel) button.setAttribute('aria-label', `${active ? playback?.playing ? 'Now playing: ' : 'Paused: ' : 'Watch '}${Catalog.label(channel)}`)
    }
  }
  async function refreshPlayback() {
    if (checkingPlayback || disposed) return
    checkingPlayback = true
    try { const state = await window.goTvDesktop.getPlaybackStatus(); if (!disposed) { playback = state; paintPlayback() } }
    catch { if (!disposed) { playback = null; paintPlayback() } }
    finally { checkingPlayback = false }
  }
  const count = h('p', { class: 'favourites-count' })
  const list = h('div', { class: 'favourites-list', role: 'list', 'aria-label': 'Favourite channels' })
  const play = (c: Channel) => App.go('player', { id: c.id, list: 'favs', chs: items.slice(), from: { name: 'favs', params: { focus: c.id } } })
  const watch = glassAction('Watch Live', () => { if (items[0]) play(items[0]) }, { icon: 'play', primary: true, watch: true })
  const browse = glassAction('Browse channels', () => App.go('search'), { icon: 'search' })
  const empty = h('div', { class: 'favourites-empty' },
    h('h2', null, 'Your favourites start here'),
    h('p', null, 'Select the star on a channel to save it to your collection.'), browse.el)
  const el = h('div', { class: 'screen favourites-screen' },
    h('main', { class: 'favourites-scroll' },
      h('div', { class: 'favourites-header-space', 'aria-hidden': 'true' }, '\u00a0'),
      h('section', { class: 'favourites-hero', 'aria-label': 'Your favourites' },
        h('div', { class: 'favourites-cover', 'aria-hidden': 'true' }, icon('star', 96)),
        h('div', { class: 'favourites-intro' },
          h('span', { class: 'favourites-eyebrow' }, 'YOUR COLLECTION'),
          h('h1', null, 'Favourites'),
          h('p', { class: 'favourites-description' }, 'The channels you love, all in one place.'), count,
          h('div', { class: 'favourites-actions' }, watch.el))),
      list, empty), header.el)
  const rowOf = (id: string) => Array.from(list.children).find(row => row.getAttribute('data-id') === id) as HTMLElement | undefined
  function move(c: Channel, delta: number) {
    const next = items.slice(), at = next.indexOf(c)
    if (at < 0 || at + delta < 0 || at + delta >= next.length) return
    ;[next[at], next[at + delta]] = [next[at + delta], next[at]]
    Catalog.saveFavOrder(next.map(item => item.id)); render(c.id)
  }
  function options(c: Channel) {
    const at = items.indexOf(c)
    menu(h('div', { class: 'mhead' }, logoBox(c, 48), h('span', null, Catalog.label(c))), [
      ...(at > 0 ? [{ label: 'Move up', act: () => move(c, -1) }] : []),
      ...(at < items.length - 1 ? [{ label: 'Move down', act: () => move(c, 1) }] : []),
      { label: 'Rename', act: () => App.go('rename', { id: c.id }) },
      { label: 'Remove from favourites', bad: true, act: () => remove(c) },
    ])
  }
  function remove(c: Channel) {
    const at = items.indexOf(c)
    Catalog.toggleFav(c.id)
    render(items[at + 1]?.id || items[at - 1]?.id)
  }
  function row(c: Channel, index: number) {
    const name = Catalog.label(c)
    const metadata = [c.languages?.join(', ') || (c.url ? Free.catName(c.lang) : LANGUAGES[c.lang]), c.hd ? 'HD' : ''].filter(Boolean).join(' · ')
    const playButton = h('button', { class: 'favourites-channel', type: 'button', f: true, 'aria-label': 'Watch ' + name, onclick: () => play(c) },
      h('span', { class: 'favourites-number', 'aria-hidden': 'true' },
        h('span', { class: 'favourites-index' }, String(index + 1)),
        h('span', { class: 'favourites-waves' }, h('i'), h('i'), h('i'))),
      logoBox(c.logo ? c : { ...c, logo: Catalog.freeTwinOf(c.id)?.logo || '' }, 52),
      h('span', { class: 'favourites-copy' }, h('span', { class: 'favourites-name' }, name), metadata ? h('span', { class: 'favourites-meta' }, metadata) : null, channelStatus(c)),
      h('span', { class: 'favourites-row-play', 'aria-hidden': 'true' }, icon('play', 20)))
    const removeButton = h('button', { class: 'favourites-remove', type: 'button', f: true, title: 'Remove from favourites', 'aria-label': 'Remove ' + name + ' from favourites', onclick: () => remove(c) }, icon('star', 20))
    const more = h('button', { class: 'favourites-more', type: 'button', f: true, title: 'More options', 'aria-label': 'Options for ' + name, onclick: () => options(c) }, h('span', { 'aria-hidden': 'true' }, '•••'))
    const result = h('div', { class: 'favourites-row', role: 'listitem', 'data-id': c.id }, playButton, removeButton, more)
    result.addEventListener('contextmenu', event => { event.preventDefault(); options(c) })
    result.addEventListener('focusin', () => result.scrollIntoView({ block: 'nearest' }))
    return result
  }
  function render(focusId?: string) {
    header.update()
    refreshPremiumBadges(list)
    const next = Catalog.favourites()
    count.textContent = next.length + (next.length === 1 ? ' saved channel' : ' saved channels')
    watch.el.hidden = !next.length
    empty.hidden = !!next.length
    const nextSig = JSON.stringify(next.map(c => [c.id, Catalog.label(c), c.logo, c.lang, c.languages, c.hd]))
    if (nextSig === sig) return
    const active = document.activeElement as HTMLElement | null
    const current = active && list.contains(active) ? active : focused()
    const had = current?.closest('[data-id]')?.getAttribute('data-id')
    items = next; sig = nextSig
    clear(list)
    items.forEach((c, index) => list.appendChild(row(c, index)))
    paintPlayback()
    const target = rowOf(focusId || had || params?.focus || '')?.querySelector<HTMLButtonElement>('button')
    if (target) { setFocus(target); if (active && !active.isConnected) target.focus() }
    else if (!items.length && active && !active.isConnected) browse.button.focus()
  }
  return {
    el,
    mount() { Catalog.onChange = () => render(); Catalog.start(false); render(); void refreshPlayback(); playbackTimer = window.setInterval(() => { void refreshPlayback() }, 750); const target = rowOf(params?.focus || '')?.querySelector<HTMLElement>('button'); if (target) { setFocus(target); target.scrollIntoView({ block: 'nearest' }) } else focusFirst() },
    unmount() { disposed = true; clearInterval(playbackTimer); Catalog.onChange = null },
    onBack() { App.go('home'); return true },
  }
}
