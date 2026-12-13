import { Catalog, Epg } from '../catalog'
import { clear, h, icon } from '../dom'
import { focused, focusFirst, setFocus } from '../nav/focus'
import { Store } from '../store'
import type { Channel } from '../types'
import { App, makeHeader, menu, type Screen } from './app'
import { channelCard, fmtTime, langName, liveBadge, logoBox, premiumBadge, progressBar, refreshPremiumBadges } from './widgets'
import { Free } from '../free'
import { buildRows } from '../homerows'
import { createHeroArtwork } from './hero-artwork'
import { glassPrimaryAction, glassAction } from './glass'
import { sweepIsAnimating } from '../components/liquid-glass/glass-sweep'

/** Home: a hero for what you watched last, then rows (recent, favourites, categories). Port of HomeActivity. */
export function homeScreen(): Screen {
  const header = makeHeader('home')
  const jio = Store.loggedIn
  let heroCh: Channel | null = null
  let sig = ''
  let featured: Channel[] = []
  let mounted = false, refreshTimer = 0

  const backdrop = h('div', { class: 'homebg' })
  const shade1 = h('div', { class: 'homebg', style: { background: 'linear-gradient(90deg,rgba(0,0,0,.38),rgba(0,0,0,.05),transparent)' } })
  const shade2 = h('div', { class: 'homebg', style: { background: 'linear-gradient(180deg,transparent 35%,rgba(0,0,0,.2) 55%,#1f1f1f)' } })
  const hero = h('div', { class: 'hero' })
  const rows = h('div', { class: 'home-rows', style: { position: 'relative', left: '0', top: '0', width: '100%', marginTop: '40px' } })
  const dots = h('div', { class: 'hero-pages', role: 'group', 'aria-label': 'Featured channels' })
  const previous = h('button', { type: 'button', f: true, class: 'hero-step previous', 'aria-label': 'Previous featured channel', onclick: () => step(-1) }, icon('left', 22))
  const nextFeature = h('button', { type: 'button', f: true, class: 'hero-step next', 'aria-label': 'Next featured channel', onclick: () => step(1) }, icon('right', 22))
  const feature = h('section', { class: 'home-feature', 'aria-label': 'Featured channel' }, backdrop, shade1, shade2, hero, previous, nextFeature, dots)
  const col = h('div', { class: 'hcol' }, feature, rows)
  const scroll = h('div', { class: 'hscroll' }, col)
  scroll.addEventListener('scroll', () => {
    if (document.documentElement.classList.contains('desktop-ui')) header.el.classList.toggle('home-scrolled', scroll.scrollTop > 48)
  }, { passive: true })
  const loading = h('div', { class: 'empty', style: { left: '96px', top: '260px', fontSize: '28px' } }, 'Loading your channels…')
  const el = h('div', { class: 'screen home-screen' }, scroll, loading, header.el)

  const artwork = createHeroArtwork(backdrop, hero, scroll)
  const frac = (s: number, e: number) => Math.max(0, Math.min(1, (Date.now() - s) / Math.max(1, e - s)))
  const homePool = (): Channel[] => { const p = Catalog.playableChannels(); return p.length ? p : Catalog.scanning ? [] : Catalog.freeChannels() }
  const play = (c: Channel) => App.go('player', { id: c.id, list: 'jio', from: { name: 'home' } })

  function step(direction: number) {
    if (!featured.length) return
    const index = featured.findIndex(c => c.id === heroCh?.id)
    bindHero(featured[(index + direction + featured.length) % featured.length])
  }
  function updateDots() {
    Array.from(dots.children).forEach((dot, index) => dot.setAttribute('aria-pressed', String(featured[index]?.id === heroCh?.id)))
  }
  function bindHero(ch: Channel) {
    heroCh = ch
    updateDots()
    artwork.reset(ch)
    clear(hero)
    const title = h('div', { class: 'big' }, Catalog.label(ch)), sub = h('div', { class: 'hs' }, langName(ch.lang) + (ch.hd ? ' · HD' : ''))
    const until = h('div', { class: 'until' }, liveBadge(), h('span', null, 'Live now')), desc = h('div', { class: 'hd' }), time = h('div', { class: 'ht hide' })
    const watch = glassPrimaryAction('Watch Live', () => play(ch), 'watch')
    const guide = glassAction('Guide', () => App.go('guide', { id: ch.id }), { icon: 'guide' }).el
    const favourite = glassAction('', () => { Catalog.toggleFav(ch.id); sig = ''; render() }, { icon: Catalog.isFav(ch.id) ? 'star' : 'starO', className: 'round' })
    favourite.button.setAttribute('aria-label', Catalog.isFav(ch.id) ? 'Remove from favourites' : 'Add to favourites')
    const fav = favourite.el
    hero.appendChild(h('div', { class: 'who' }, logoBox(ch, 56), h('span', null, Catalog.label(ch)), h('span', { class: 'nmb' }, Catalog.numberOf(ch))))
    hero.appendChild(title); hero.appendChild(sub); hero.appendChild(until)
    if (ch.premium && !ch.url) hero.appendChild(h('div', { class: 'hero-premium-access' }, premiumBadge(ch)))
    hero.appendChild(desc); hero.appendChild(time)
    hero.appendChild(h('div', { class: 'hb' }, watch, guide, fav))
    if (ch.url) desc.textContent = 'Checking programme guide…'
    Epg.load(ch.id).then((l) => {
      if (heroCh !== ch) return
      const lastWatched = Catalog.recents()[0]?.id === ch.id
      const p = Epg.now(l); if (!p || /^(no data|no programme|no information|unknown)$/i.test(p.title.trim())) { artwork.fallback(ch, lastWatched); desc.textContent = 'Watch live channels, all in one place.'; return }
      if (p.poster) artwork.poster(ch, p.poster, lastWatched)
      else artwork.fallback(ch, lastWatched)
      title.textContent = p.title
      const nx = Epg.next(l); sub.textContent = nx ? 'Up next: ' + nx.title + ' at ' + fmtTime(nx.start) : langName(ch.lang) + (ch.hd ? ' · HD' : '')
      const left = Math.max(0, Math.round((p.end - Date.now()) / 60000))
      until.lastChild!.textContent = 'Until ' + fmtTime(p.end) + '  ·  ' + left + ' min left'
      desc.textContent = /^https?:\/\//i.test(p.desc || '') ? '' : p.desc
      clear(time); time.className = 'ht'; time.appendChild(h('span', null, fmtTime(p.start))); time.appendChild(progressBar(frac(p.start, p.end))); time.appendChild(h('span', null, fmtTime(p.end)))
    })
  }

  function strip(title: string, list: Channel[], tall = false): HTMLElement | null {
    if (!list.length) return null
    const st = h('div', { class: 'strip' })
    list.forEach((c) => {
      const favourite = () => { Catalog.toggleFav(c.id); sig = ''; render() }
      const cd = channelCard(c, c.url ? Free.catName(c.lang) : langName(c.lang), () => play(c), favourite, () => menu(h('span', null, Catalog.label(c)), [
        { label: 'Watch Live', primary: true, act: () => play(c) },
        { label: 'Programme guide', act: () => App.go('guide', { id: c.id }) },
        { label: Catalog.isFav(c.id) ? 'Remove from favourites' : 'Add to favourites', act: favourite },
      ]))
      cd.addEventListener('vfocus', () => reveal(cd, st))
      st.appendChild(cd)
    })
    return h('div', { class: 'sec' }, h('h2', null, title), st)
  }

  /** Keep the focused card on screen: scroll the strip sideways and the page up/down. */
  function reveal(cd: HTMLElement, st: HTMLElement) {
    const x = cd.offsetLeft
    const sec = st.parentElement as HTMLElement
    if (document.documentElement.classList.contains('desktop-ui')) {
      st.scrollTo({ left: Math.max(0, x - (st.clientWidth - cd.clientWidth) / 2), behavior: 'smooth' })
      const y = sec.getBoundingClientRect().top - scroll.getBoundingClientRect().top + scroll.scrollTop
      scroll.scrollTo({ top: Math.max(0, y - 150), behavior: 'smooth' })
      setHeader(false)
      return
    }
    st.style.transition = 'transform .2s'; st.style.transform = `translateX(${-Math.max(0, x - 96 - 400)}px)`
    const y = sec.offsetTop + 790
    col.style.transform = `translateY(${-Math.max(0, y - 150)}px)`
    setHeader(true)
  }
  function setHeader(scrolled: boolean) { header.el.style.opacity = scrolled ? '0' : '1'; header.el.style.pointerEvents = scrolled ? 'none' : '' }

  function render() {
    if (!mounted) return
    // Catalogue requests continue in parallel with the reveal. Coalesce their
    // notifications so rebuilding cards cannot interrupt the bend or glow.
    // Initial preparation is allowed: only an actively moving sweep defers this.
    if (sweepIsAnimating()) {
      if (!refreshTimer) refreshTimer = window.setTimeout(() => { refreshTimer = 0; render() }, 100)
      return
    }
    if (refreshTimer) { window.clearTimeout(refreshTimer); refreshTimer = 0 }
    header.update()
    refreshPremiumBadges(el)
    const pool = homePool()
    loading.style.display = pool.length ? 'none' : ''
    hero.style.display = pool.length ? '' : 'none'
    if (!pool.length) { clear(rows); return }
    const cats = buildRows(Catalog.playableChannels(), Catalog.freeChannels(), Store.genres, Store.langs, (c) => Free.catName(c.lang))
    const target = Catalog.recents()[0] || Catalog.favourites()[0] || (cats[0] && cats[0].list[0]) || pool[0]
    const candidates = [target, ...Catalog.favourites(), ...cats.map(r => r.list[0])].filter((c, i, list) => list.findIndex(x => x.id === c.id) === i).slice(0, 6)
    if (candidates.map(c => c.id).join(',') !== featured.map(c => c.id).join(',')) {
      featured = candidates
      clear(dots)
      featured.forEach(c => dots.appendChild(h('button', { type: 'button', f: true, 'aria-label': 'Feature ' + Catalog.label(c), 'aria-pressed': 'false', onclick: () => bindHero(c) })))
    }
    if (!heroCh || !featured.some(c => c.id === heroCh?.id)) bindHero(target)
    updateDots()
    dots.hidden = previous.hidden = nextFeature.hidden = featured.length < 2
    const specs: Array<[string, Channel[], boolean]> = [
      ['Recently watched', Catalog.recents(), false],
      ['Your favourites', Catalog.favourites(), false],
    ]
    cats.forEach((r) => specs.push([r.name + '  ·  ' + r.list.length + ' channels', r.list.slice(0, 14), false]))
    const next = specs.map((s) => s[0] + ':' + s[1].map((c) => c.id + (Catalog.isFav(c.id) ? '*' : '')).join(',')).join('|')
    if (next === sig) return
    sig = next
    const keepFocus = focused() && rows.contains(focused())
    clear(rows)
    specs.forEach((s) => { const sct = strip(s[0], s[1], s[2]); if (sct) rows.appendChild(sct) })
    if (!keepFocus && !focused()) focusFirst('[data-watch]')
  }

  return {
    el,
    mount() { mounted = true; artwork.mount(); Catalog.onChange = render; Catalog.start(false); render(); focusFirst('[data-watch]') },
    unmount() { mounted = false; window.clearTimeout(refreshTimer); refreshTimer = 0; artwork.unmount(); Catalog.onChange = null },
    onBack() {
      const f = focused()
      if (f && rows.contains(f)) { col.style.transform = 'translateY(0)'; setHeader(false); focusFirst('[data-watch]'); return true }
      return false
    },
    onKey(a) {
      // moving up out of the first row returns to the hero and the header
      if (a.type === 'dir' && a.dir === 'up') { const f = focused(); if (f && hero.contains(f)) { setHeader(false); col.style.transform = 'translateY(0)' } }
      if (a.type === 'dir' && a.dir === 'up') { const f = focused(); if (f && rows.contains(f)) { const first = rows.querySelector('.card'); if (first && f.parentElement === (first as HTMLElement).parentElement) { col.style.transform = 'translateY(0)'; setHeader(false); focusFirst('[data-watch]'); return true } } }
      if (a.type === 'dir' && a.dir === 'down') { const f = focused(); if (f && hero.contains(f)) { const first = rows.querySelector('.card') as HTMLElement | null; if (first) { setFocus(first); return true } } }
      return false
    },
  }
}
