import { Catalog, Epg } from '../catalog'
import { clear, h, icon } from '../dom'
import { focused, focusFirst, setFocus } from '../nav/focus'
import { Store } from '../store'
import type { Channel, Program } from '../types'
import { App, dialog, makeHeader, menu, type Screen } from './app'
import { channelCard, channelStatus, fmtTime, langName, logoBox, refreshPremiumBadges } from './widgets'
import { Free } from '../free'
import { buildRows } from '../homerows'
import { createHeroArtwork, prepareHeroPoster } from './hero-artwork'
import { glassPrimaryAction, glassAction, glassHeroArrows } from './glass'
import { createHeroSlideshow } from './hero-slideshow'
import { sweepInProgress, sweepIsAnimating } from '../components/liquid-glass/glass-sweep'

/** Home: a hero for what you watched last, then rows (recent, favourites, categories). Port of HomeActivity. */
export function homeScreen(): Screen {
  const header = makeHeader('home')
  const jio = Store.loggedIn
  let heroCh: Channel | null = null
  let sig = ''
  let featured: Channel[] = []
  let mounted = false, refreshTimer = 0
  let pendingHero: Channel | null = null, slideRequest: AbortController | null = null
  let contentFade: Animation | null = null

  const backdrop = h('div', { class: 'homebg' })
  const shade1 = h('div', { class: 'homebg', style: { background: 'linear-gradient(90deg,rgba(8,9,12,.72),rgba(8,9,12,.42) 38%,rgba(8,9,12,.06) 75%)' } })
  const shade2 = h('div', { class: 'homebg', style: { background: 'linear-gradient(180deg,transparent 35%,rgba(0,0,0,.2) 55%,#1f1f1f)' } })
  const hero = h('div', { class: 'hero' })
  const rows = h('div', { class: 'home-rows', style: { position: 'relative', left: '0', top: '0', width: '100%', marginTop: '40px' } })
  const dots = h('div', { class: 'hero-pages', role: 'group', 'aria-label': 'Featured channels' })
  const arrows = glassHeroArrows(() => step(-1), () => step(1))
  const feature = h('section', { class: 'home-feature', 'aria-label': 'Featured channel' }, backdrop, shade1, shade2, hero)
  const rotation = glassAction('Pause slideshow', () => { slideshow.toggle(); paintRotation() }, { icon: 'pause', iconOnly: true, className: 'hero-carousel-button' })
  const carousel = h('div', { class: 'hero-carousel', role: 'group', 'aria-label': 'Slideshow controls' }, rotation.el, arrows)
  feature.appendChild(dots)
  feature.appendChild(carousel)
  const slideshow = createHeroSlideshow(feature, () => step(1), () => featured.length > 1,
    () => !!pendingHero || sweepInProgress() || !!document.querySelector('dialog[open]') ||
      (document.documentElement.classList.contains('keyboard-nav') && !!focused() && feature.contains(focused())))
  function paintRotation() {
    rotation.setLabel(slideshow.paused ? 'Play slideshow' : 'Pause slideshow')
    rotation.setIcon(slideshow.paused ? 'play' : 'pause')
  }
  paintRotation()
  const col = h('div', { class: 'hcol' }, feature, rows)
  const scroll = h('div', { class: 'hscroll' }, col)
  scroll.addEventListener('scroll', () => {
    if (document.documentElement.classList.contains('desktop-ui')) header.el.classList.toggle('home-scrolled', scroll.scrollTop > 48)
  }, { passive: true })
  const loading = h('div', { class: 'home-channel-state', role: 'status', 'aria-live': 'polite' }, 'Loading your channels…')
  const el = h('div', { class: 'screen home-screen' }, scroll, loading, header.el)

  const artwork = createHeroArtwork(backdrop, hero, scroll)
  const homePool = (): Channel[] => { const p = Catalog.playableChannels(); return p.length ? p : Catalog.scanning ? [] : Catalog.freeChannels() }
  const play = (c: Channel) => App.go('player', { id: c.id, list: 'jio', from: { name: 'home' } })

  function step(direction: number) {
    if (!featured.length) return
    const index = featured.findIndex(c => c.id === (pendingHero || heroCh)?.id)
    bindHero(featured[(index + direction + featured.length) % featured.length])
  }
  function updateDots() {
    Array.from(dots.children).forEach((dot, index) => dot.setAttribute('aria-pressed', String(featured[index]?.id === heroCh?.id)))
  }
  async function bindHero(ch: Channel) {
    slideshow.restart()
    slideRequest?.abort()
    const request = new AbortController(); slideRequest = request; pendingHero = ch
    if (!heroCh) paintHero(ch, null, null, false)
    // Keep the previous slide intact while guide data and artwork arrive.
    let timeout = 0
    let cancelWait = () => {}
    const limit = new Promise<[]>(resolve => {
      cancelWait = () => resolve([])
      request.signal.addEventListener('abort', cancelWait, { once: true })
      timeout = window.setTimeout(cancelWait, 3000)
    })
    const programmes = await Promise.race([Epg.load(ch.id).catch(() => []), limit])
    window.clearTimeout(timeout)
    request.signal.removeEventListener('abort', cancelWait)
    if (request.signal.aborted || !mounted) return
    const candidate = Epg.now(programmes)
    const programme = candidate && !/^(no data|no programme|no information|unknown)$/i.test(candidate.title.trim()) ? candidate : null
    const poster = await prepareHeroPoster(programme?.poster, request.signal)
    if (request.signal.aborted || !mounted) return
    const animate = !!heroCh && !sweepInProgress() && !matchMedia('(prefers-reduced-motion: reduce)').matches
    pendingHero = null
    paintHero(ch, programme, poster, animate)
    slideshow.restart()
  }
  function paintHero(ch: Channel, programme: Program | null, poster: string | null, animate: boolean) {
    heroCh = ch
    updateDots()
    artwork.show(ch, poster, Catalog.recents()[0]?.id === ch.id)
    contentFade?.cancel(); contentFade = null
    const restoreFocus = !!focused() && hero.contains(focused())
    clear(hero)
    const title = h('h1', { class: 'big' }, Catalog.label(ch))
    const language = ch.url ? (ch.languages || []).join(' · ') : langName(ch.lang)
    const sub = h('span', { class: 'hero-channel-detail' }, [language, ch.hd ? 'HD' : ''].filter(Boolean).join(' · '))
    const timing = h('span', { class: 'hero-airtime' })
    const until = h('div', { class: 'hero-metadata' }, channelStatus(ch), timing)
    const desc = h('p', { class: 'hd' })
    const watch = glassPrimaryAction('Watch Live', () => play(ch), 'watch')
    const guide = glassAction('Guide', () => App.go('guide', { id: ch.id }), { icon: 'guide' }).el
    const favourite = glassAction('', () => { Catalog.toggleFav(ch.id); sig = ''; render() }, { icon: Catalog.isFav(ch.id) ? 'star' : 'starO', className: 'round' })
    favourite.button.setAttribute('aria-label', Catalog.isFav(ch.id) ? 'Remove from favourites' : 'Add to favourites')
    const fav = favourite.el
    hero.appendChild(h('div', { class: 'who' }, logoBox(ch, 40),
      h('div', { class: 'hero-channel-copy' }, h('span', { class: 'hero-channel-name' }, Catalog.label(ch)), sub)))
    hero.appendChild(title); hero.appendChild(until)
    hero.appendChild(desc)
    hero.appendChild(h('div', { class: 'hb' }, watch, guide, fav))
    if (programme) {
      title.textContent = programme.title
      const left = Math.max(0, Math.round((programme.end - Date.now()) / 60000))
      timing.textContent = 'Until ' + fmtTime(programme.end) + ' · ' + left + ' min left'
      desc.textContent = /^https?:\/\//i.test(programme.desc || '') ? '' : programme.desc
    } else desc.textContent = 'Watch live channels, all in one place.'
    if (restoreFocus) focusFirst('[data-watch]')
    if (animate) contentFade = hero.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'translateY(0)' }],
      { duration: 420, easing: 'cubic-bezier(.22,.61,.36,1)' })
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
    const heading = h('h2', null, title)
    const sectionHeading = title === 'Recently watched'
      ? h('div', { class: 'home-recent-header' }, heading, h('button', {
        class: 'desktop-search-clear', type: 'button', f: true, 'aria-label': 'Clear recently watched',
        onclick: () => dialog('Clear Recently Watched?', 'Clearing recently watched will remove your watch history from this device.', 'Cancel', 'Clear',
          () => { Catalog.clearRecents(); render() }, false, 'blue'),
      }, 'Clear'))
      : heading
    return h('div', { class: 'sec' }, sectionHeading, st)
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
    feature.hidden = !pool.length
    loading.textContent = Catalog.scanning || Free.loading ? 'Loading your channels…'
      : Free.error ? 'Couldn’t load channels. Check your connection and try again.' : 'No channels match your preferences.'
    if (!pool.length) { slideRequest?.abort(); pendingHero = null; featured = []; slideshow.sync(); clear(rows); return }
    const cats = buildRows(Catalog.playableChannels(), Catalog.freeChannels(), Store.genres, Store.langs, (c) => Free.catName(c.lang))
    const target = Catalog.recents()[0] || Catalog.favourites()[0] || (cats[0] && cats[0].list[0]) || pool[0]
    const candidates = [target, ...Catalog.favourites(), ...cats.map(r => r.list[0])].filter((c, i, list) => list.findIndex(x => x.id === c.id) === i).slice(0, 6)
    if (candidates.map(c => c.id).join(',') !== featured.map(c => c.id).join(',')) {
      featured = candidates
      clear(dots)
      featured.forEach(c => dots.appendChild(h('button', { type: 'button', f: true, 'aria-label': 'Feature ' + Catalog.label(c), 'aria-pressed': 'false', onclick: () => bindHero(c) })))
    }
    if ((!heroCh || !featured.some(c => c.id === heroCh?.id)) && pendingHero?.id !== target.id) void bindHero(target)
    updateDots()
    dots.hidden = carousel.hidden = featured.length < 2
    slideshow.sync()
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
    mount() { mounted = true; artwork.mount(); slideshow.mount(); Catalog.onChange = render; Catalog.start(false); render(); focusFirst('[data-watch]') },
    unmount() { mounted = false; slideRequest?.abort(); pendingHero = null; contentFade?.cancel(); slideshow.dispose(); window.clearTimeout(refreshTimer); refreshTimer = 0; artwork.unmount(); Catalog.onChange = null },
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
