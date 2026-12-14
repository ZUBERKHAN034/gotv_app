import { GuidePreviews } from './guide-previews'
import { Catalog, Epg } from '../catalog'
import { clear, h } from '../dom'
import { focused, setFocus } from '../nav/focus'
import * as TL from '../timeline'
import type { Channel, Program } from '../types'
import { App, makeHeader, type Name, type Screen } from './app'
import { Store } from '../store'
import { Free } from '../free'
import { fmtTime, liveBadge, logoBox, channelAmbient, premiumCrown, langName, refreshPremiumBadges } from './widgets'
import { glassAction, glassPrimaryAction, glassGuideCard } from './glass'

/**
 * Programme guide: a time grid. Channels down the left, a 90-minute window of programmes across, and a compact selection preview below.
 * Left/Right move between programmes (and slide the window at its edges), Up/Down between channels at the same time. Port of GuideActivity.
 */

const ROW_STEP = 120 // 108px cards + 12px spacing
const VIEW_MIN = 90
const VIEW_W = TL.PPM * VIEW_MIN
const STEP_MS = TL.STEP_MIN * 60_000
const MAX_DAYS = 7

interface Blk { el: HTMLElement; p: Program | null; b: TL.Block | null }
interface Row { idx: number; ch: Channel; el: HTMLElement; tl: HTMLElement; poster: HTMLElement; language: HTMLElement; programs: Program[] | null; blocks: Blk[]; pendingAt: number | null; day: number; windowStart: number }

export function guideScreen(p?: { id?: string; from?: { name: Name; params?: any } }): Screen {
  const header = makeHeader('guide')
  let day = 0
  let maxDay = Store.loggedIn ? 6 : 0
  let followNow = true
  const clampWindow = (time: number, d: number) => Math.max(TL.dayStart(Date.now(), d), Math.min(time, TL.dayStart(Date.now(), d + 1) - VIEW_MIN * 60_000))
  const openWindow = (d: number) => clampWindow(d === 0 ? TL.floorStep(Date.now()) - 5 * 60_000 : TL.dayStart(Date.now(), d) + 18 * 60 * 60_000, d)
  let winStart = openWindow(0)
  let channels: Channel[] = []
  let top = 0 // index of the first visible channel
  let rows: Row[] = []
  let initial = false
  let languageChannels: Channel[] | null = null
  let selTimer = 0, clockTimer = 0
  let mounted = false
  let lastScrollAt = 0
  const info = new WeakMap<HTMLElement, { row: Row; i: number }>()

  // ---- selected programme
  const art = h('div', { class: 'gart' })
  const previews = new GuidePreviews()
  let drawingRows = false
  let selectedChannelId = ''
  const live = liveBadge()
  const when = h('span')
  const title = h('div', { class: 'gtitle' })
  const desc = h('div', { class: 'gdesc' })
  let watchChannel: Channel | null = null
  const watch = glassPrimaryAction('Watch Live', () => { if (watchChannel) play(watchChannel) })
  const panelAmbient = h('div', { class: 'guide-dock-ambient', 'aria-hidden': 'true' })
  const panel = h('div', { class: 'gpanel' }, panelAmbient, glassGuideCard([art, h('div', { class: 'gtx' }, h('div', { class: 'gwhen' }, live, when), title, desc), watch]))

  // ---- time bar
  const dayLabel = h('span')
  const prev = glassAction('Previous day', () => setDay(day - 1), { icon: 'left', iconOnly: true, className: 'round guide-day-prev' })
  const next = glassAction('Next day', () => setDay(day + 1), { icon: 'right', iconOnly: true, className: 'round guide-day-next' })
  const ticksEl = h('div', { class: 'gticks' })
  const nowPill = h('div', { class: 'gnowp' })
  const earlier = glassAction('Earlier programmes', () => shift(-STEP_MS, null), { icon: 'left', iconOnly: true, className: 'round guide-earlier' })
  const nowBtn = glassAction('Now', () => setDay(0, true), { className: 'guide-now', primary: true })
  const later = glassAction('Later programmes', () => shift(STEP_MS, null), { icon: 'right', iconOnly: true, className: 'round guide-later' })
  const toolbar = h('div', { class: 'guide-toolbar' },
    h('div', { class: 'gday' }, prev.el, dayLabel, next.el),
    h('div', { class: 'gbtns' }, earlier.el, nowBtn.el, later.el))
  const bar = h('div', { class: 'gbar' }, h('span', { class: 'guide-channel-label' }, 'Channels'), h('div', { class: 'gtime' }, ticksEl, nowPill))

  // ---- grid
  const rowHost = h('div', { class: 'guide-row-host' })
  const spacer = h('div', { class: 'guide-scroll-spacer', 'aria-hidden': 'true' })
  const grid = h('div', { class: 'ggrid', tabindex: '0', 'aria-label': 'Programme schedule' }, spacer, rowHost)
  const visibleRows = () => Math.max(1, Math.ceil(grid.clientHeight / ROW_STEP) + 1)
  grid.addEventListener('scroll', () => {
    lastScrollAt = Date.now(); clearTimeout(selTimer)
    const nextTop = Math.max(0, Math.floor(grid.scrollTop / ROW_STEP))
    if (nextTop !== top) { top = nextTop; drawRows() } else syncPreviews()
  }, { passive: true })
  let renderedRowCount = 0
  const resizeObserver = new ResizeObserver(() => {
    const count = visibleRows()
    if (count === renderedRowCount) { syncPreviews(); return }
    const selected = focused()
    const entry = selected ? info.get(selected) : undefined
    const selectedIndex = entry?.row.idx
    const selectedTime = entry ? centerTime(entry.row.blocks[entry.i]) : Date.now()
    top = Math.min(top, Math.max(0, channels.length - count))
    drawRows()
    if (selectedIndex !== undefined) focusRow(selectedIndex, selectedTime)
  })
  let wheelHorizontal = 0, wheelFrame = 0
  const empty = h('div', { class: 'empty hide', role: 'status', 'aria-live': 'polite' }, 'Loading channels…')
  const el = h('div', { class: 'screen programme-guide-screen' }, h('h1', { class: 'guide-page-title' }, 'Guide'), toolbar, panel, bar, grid, empty, header.el)
  el.addEventListener('wheel', (e) => {
    if (e.ctrlKey || (!grid.contains(e.target as Node) && !bar.contains(e.target as Node)) || (e.target instanceof Node && header.el.contains(e.target))) return
    if (Math.abs(e.deltaX) > 2 && Math.abs(e.deltaX) > Math.abs(e.deltaY) * 1.5) {
      e.preventDefault()
      wheelHorizontal += e.deltaX
      if (!wheelFrame) wheelFrame = window.requestAnimationFrame(() => {
        wheelFrame = 0
        const pixels = wheelHorizontal; wheelHorizontal = 0
        shift(Math.round(pixels / Math.max(1, rows[0]?.tl.clientWidth || TL.GRID_W) * VIEW_MIN * 60_000), null)
      })
      return
    }
  }, { passive: false })

  const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
  const dayText = (d: number) => { const t = new Date(TL.dayStart(Date.now(), d)); return dayNames[t.getDay()] + ' ' + t.getDate() }

  function paintBar() {
    const now = Date.now()
    const t = new Date(TL.dayStart(now, day))
    dayLabel.textContent = day === 0 ? 'Today · ' + dayText(0) : day === 1 ? 'Tomorrow · ' + dayText(1) : dayText(day) + ' ' + months[t.getMonth()]
    prev.setDisabled(day === 0); next.setDisabled(day === maxDay)
    clear(ticksEl)
    const firstTick = TL.floorStep(winStart)
    for (let i = 0; i <= VIEW_MIN / TL.STEP_MIN; i++) {
      const time = firstTick + i * STEP_MS
      const x = Math.round((time - winStart) / 60_000 * TL.PPM) + 4
      if (x >= 0 && x < VIEW_W && !(day === 0 && Math.abs(now - time) < 8 * 60_000)) ticksEl.appendChild(h('span', { class: 'gtick mono', style: { left: (x / VIEW_W * 100) + '%' } }, fmtTime(time)))
    }
    const nx = day === 0 ? TL.nowX(winStart, now) : null
    if (nx === null || nx > VIEW_W) nowPill.style.display = 'none'
    else { const d = new Date(now); nowPill.style.display = ''; nowPill.style.left = Math.max(0, nx / VIEW_W * 100) + '%'; nowPill.textContent = (d.getHours() % 12 || 12) + ':' + ('0' + d.getMinutes()).slice(-2) }
  }

  // ---- selection panel
  function showSel(ch: Channel | null, pr: Program | null) {
    if (!ch) { selectedChannelId = ''; panel.classList.remove('has-selection'); title.textContent = ''; when.textContent = ''; desc.textContent = ''; live.style.visibility = 'hidden'; watchChannel = null; watch.classList.add('hide'); return }
    selectedChannelId = ch.id
    panelAmbient.style.backgroundImage = ch.logo ? 'url(' + JSON.stringify(ch.logo) + ')' : ''
    panel.classList.add('has-selection')
    rows.forEach(row => row.el.classList.toggle('selected', row.ch.id === ch.id))
    const now = Date.now()
    const airing = !pr || (now >= pr.start && now < pr.end)
    if (art.dataset.channel !== ch.id) { clear(art); art.appendChild(logoBox(ch, 48)); art.dataset.channel = ch.id }
    live.style.display = airing ? '' : 'none'; live.style.visibility = ''
    title.textContent = pr ? pr.title : Catalog.label(ch)
    when.textContent = pr ? Catalog.label(ch) + '  ·  ' + (airing ? 'Now  ·  ' : '') + fmtTime(pr.start) + ' – ' + fmtTime(pr.end) : 'Live channel'
    desc.textContent = pr && pr.desc ? pr.desc : pr ? '' : ''
    watchChannel = ch
    watch.classList.remove('hide')
  }
  function syncPreviews() {
    if (drawingRows) return
    previews.sync(mounted && !document.hidden ? rows.filter(row =>
      row.programs !== null && row.poster.dataset.poster === '' &&
      row.idx * ROW_STEP + 108 > grid.scrollTop &&
      row.idx * ROW_STEP < grid.scrollTop + grid.clientHeight
    ).map(row => ({ ch: row.ch, host: row.poster })) : [])
  }
  function play(ch: Channel) { App.go('player', { id: ch.id, from: { name: 'guide', params: p } }) }

  // ---- rows
  function drawRows() {
    const count = visibleRows()
    renderedRowCount = count
    drawingRows = true
    const previous = rows
    rows = []
    spacer.style.height = channels.length * ROW_STEP + 'px'
    for (let i = 0; i < count; i++) {
      const idx = top + i
      if (idx >= channels.length) break
      const existing = previous.find(row => row.idx === idx && row.ch.id === channels[idx].id && row.day === day)
      if (existing && existing.windowStart !== winStart) layoutRow(existing)
      rows.push(existing || makeRow(idx))
    }
    previous.filter(row => !rows.includes(row)).forEach(row => { clear(row.el); row.el.remove() })
    drawingRows = false
    syncPreviews()
  }
  function updateLanguage(row: Row) {
    const names = row.ch.url ? (Free.channelLanguages.get(row.ch.id) || row.ch.languages || []) : [langName(row.ch.lang)]
    const known = names.filter(name => name && !/^(other|unknown|undefined)$/i.test(name))
    row.language.textContent = known.length > 1 ? 'Multilingual' : known[0] || ''
    row.language.title = known.join(', ')
    row.language.hidden = !known.length
  }
  function makeRow(idx: number): Row {
    const ch = channels[idx]
    const tl = h('div', { class: 'gtl' })
    const language = h('span', { class: 'guide-channel-language' })
    const premium = ch.premium && !ch.url
    const cell = h('button', { type: 'button', f: true, class: 'gcell', title: Catalog.label(ch) + (premium ? ' · Premium' : ''), 'aria-label': 'Watch ' + Catalog.label(ch) + (premium ? ', premium channel' : ''), onclick: () => play(ch) }, channelAmbient(ch), logoBox(ch, 64), premium ? h('span', { class: 'guide-premium-mark', title: 'Premium' }, premiumCrown(14)) : null, language)
    const poster = h('div', { class: 'guide-row-poster', 'aria-hidden': 'true' }, logoBox(ch, 64))
    const selectChannel = () => { if (Date.now() - lastScrollAt > 180) showSel(ch, row.programs?.find(p => p.start <= Date.now() && p.end > Date.now()) || null) }
    cell.addEventListener('mouseenter', selectChannel)
    poster.addEventListener('mouseenter', selectChannel)
    const el = h('div', { class: 'grow', style: { top: idx * ROW_STEP + 'px' } }, cell, poster, tl)
    el.classList.toggle('selected', selectedChannelId === ch.id)
    rowHost.appendChild(el)
    const row: Row = { idx, ch, el, tl, poster, language, programs: null, blocks: [], pendingAt: null, day, windowStart: winStart }
    updateLanguage(row)
    const d = day
    const hit = Epg.cached(ch.id, d)
    if (hit) { row.programs = hit; layoutRow(row) }
    else Epg.load(ch.id, d).then((l) => { if (rows.indexOf(row) >= 0 && row.day === d) { row.programs = l; layoutRow(row); void updateHorizon() } })
    return row
  }
  function layoutRow(row: Row) {
    const pr = row.programs; if (!pr) return
    row.windowStart = winStart
    const hadFocus = !!focused() && row.tl.contains(focused())
    const oldEntry = focused() ? info.get(focused()!) : undefined
    const keepTime = oldEntry?.row === row ? centerTime(row.blocks[oldEntry.i]) : Date.now()
    clear(row.tl)
    const now = Date.now()
    const artwork = pr.find(p => p.start <= (followNow ? now : winStart) && p.end > (followNow ? now : winStart)) || pr.find(p => p.end > winStart)
    if (row.poster.dataset.poster !== (artwork?.poster || '')) {
      row.poster.dataset.poster = artwork?.poster || ''
      clear(row.poster)
      if (artwork?.poster) {
        const img = h('img', { src: artwork.poster, alt: '', decoding: 'async', loading: 'lazy' })
        img.addEventListener('error', () => { row.poster.dataset.poster = ''; clear(row.poster); row.poster.appendChild(logoBox(row.ch, 64)); syncPreviews() }, { once: true })
        row.poster.appendChild(img)
      } else row.poster.appendChild(logoBox(row.ch, 64))
      syncPreviews()
    }
    const out: Blk[] = []
    pr.forEach((programme) => {
      // Keep even short portions at either edge, including already aired programmes.
      const b = TL.block(winStart, programme.start, programme.end, VIEW_MIN, 0)
      if (b) out.push(blockEl(row, programme, b, now, out.length))
    })
    if (!out.length) out.push(blockEl(row, null, null, now, 0))
    out.forEach((k) => row.tl.appendChild(k.el))
    row.blocks = out
    const nx = row.day === 0 ? TL.nowX(winStart, now) : null
    if (nx !== null && nx <= VIEW_W) row.tl.appendChild(h('div', { class: 'gnow', style: { left: (nx / VIEW_W * 100) + '%' } }))
    const at = row.pendingAt
    if (at !== null) { row.pendingAt = null; focusAt(row, at) } else if (hadFocus) focusAt(row, keepTime)
  }
  function blockEl(row: Row, pr: Program | null, b: TL.Block | null, now: number, i: number): Blk {
    const airing = !!pr && now >= pr.start && now < pr.end
    const past = !!pr && pr.end <= now
    const w = b ? b.w : VIEW_W - TL.GAP
    const kids: Array<HTMLElement | null> = []
    if (airing && pr) kids.push(h('div', { class: 'guide-live-progress', role: 'progressbar', 'aria-label': 'Programme progress', 'aria-valuemin': 0, 'aria-valuemax': 100,
      'aria-valuenow': Math.round(Math.max(0, Math.min(1, (now - pr.start) / Math.max(1, pr.end - pr.start))) * 100) },
      h('span', { style: { width: Math.max(0, Math.min(100, (now - pr.start) / Math.max(1, pr.end - pr.start) * 100)) + '%' } })))
    kids.push(h('div', { class: 'gt' }, pr ? pr.title : 'No schedule available'))
    if (pr) kids.push(h('div', { class: 'gs' }, fmtTime(pr.start) + ' – ' + fmtTime(pr.end)))
    const el = h('button', { type: 'button', title: pr ? `${pr.title} · ${fmtTime(pr.start)} – ${fmtTime(pr.end)}` : 'Watch ' + Catalog.label(row.ch), class: 'gblk' + (airing ? ' air' : '') + (past ? ' past' : ''), f: true, style: { left: ((b ? b.x : 0) / VIEW_W * 100) + '%', width: (w / VIEW_W * 100) + '%' }, onclick: () => { if (airing || !pr) play(row.ch); else showSel(row.ch, pr) } }, kids)
    const select = () => { clearTimeout(selTimer); selTimer = window.setTimeout(() => { if (Date.now() - lastScrollAt > 180 && rows.includes(row)) showSel(row.ch, pr) }, 180) }
    el.addEventListener('vfocus', select)
    el.addEventListener('mouseenter', select)
    el.addEventListener('mouseleave', () => clearTimeout(selTimer))
    el.addEventListener('focus', () => showSel(row.ch, pr))
    info.set(el, { row, i })
    return { el, p: pr, b }
  }
  const centerTime = (k: Blk) => (k.b ? winStart + (k.b.x + k.b.w / 2) / TL.PPM * 60_000 : winStart + VIEW_MIN * 30_000)

  /** Focuses the programme at time t in a row (or the nearest one); waits for the programmes if they are still loading. */
  function focusAt(row: Row, t: number) {
    if (!row.programs) { row.pendingAt = t; return }
    let best: Blk | null = null
    row.blocks.forEach((k) => { if (k.p && t >= k.p.start && t < k.p.end) best = best || k })
    if (!best) { let d = Infinity; row.blocks.forEach((k) => { const x = Math.abs(centerTime(k) - t); if (x < d) { d = x; best = k } }) }
    if (best) setFocus((best as Blk).el)
  }
  function focusRow(idx: number, t: number) {
    const first = Math.floor(grid.scrollTop / ROW_STEP)
    const last = Math.floor((grid.scrollTop + grid.clientHeight) / ROW_STEP) - 1
    if (idx < first) grid.scrollTop = idx * ROW_STEP
    else if (idx > last) grid.scrollTop = Math.max(0, (idx + 1) * ROW_STEP - grid.clientHeight)
    const nextTop = Math.floor(grid.scrollTop / ROW_STEP)
    const moved = nextTop !== top
    top = nextTop
    if (moved || !rows.some(r => r.idx === idx)) drawRows()
    const row = rows.filter((r) => r.idx === idx)[0]
    if (row) focusAt(row, t)
  }

  // ---- window and day
  function shift(delta: number, keep: { id: string; t: number } | null) {
    const nxt = clampWindow(winStart + delta, day)
    if (nxt === winStart) return
    followNow = false; winStart = nxt; paintBar()
    rows.forEach((r) => layoutRow(r))
    if (keep) { const i = channels.findIndex((c) => c.id === keep.id); if (i >= 0) focusRow(i, keep.t) }
  }
  function setDay(d: number, jump = false) {
    const nd = Math.max(0, Math.min(maxDay, d))
    if (nd === day && !jump) return
    day = nd; followNow = day === 0; winStart = openWindow(day); paintBar(); drawRows()
  }

  function refresh() {
    header.update()
    rows.forEach(updateLanguage)
    if (Free.channels.length && languageChannels !== Free.channels) {
      languageChannels = Free.channels
      void Free.loadCountryLanguages(() => { if (mounted) rows.forEach(updateLanguage) })
    }
    refreshPremiumBadges(el)
    const l = Catalog.playableChannels().concat(Catalog.freeChannels())
    empty.textContent = l.length ? '' : Catalog.scanning || Free.loading ? 'Loading channels…' : 'No channels match your preferences.'
    empty.className = 'empty' + (l.length ? ' hide' : '')
    if (l.length === channels.length && l.every((c, i) => c.id === channels[i].id)) return
    channels = l; top = Math.min(top, Math.max(0, channels.length - visibleRows())); drawRows()
    if (!l.length) showSel(null, null)
    if (!initial && l.length) {
      initial = true
      const at = p && p.id ? l.findIndex((c) => c.id === p.id) : -1
      const rec = Catalog.recents().map((r) => l.findIndex((c) => c.id === r.id)).filter((i) => i >= 0)[0]
      focusRow(at >= 0 ? at : rec !== undefined ? rec : 0, Date.now())
    }
  }

  async function updateHorizon() {
    if (Store.loggedIn || !mounted) return
    const state = await window.goTvDesktop.getFreeGuideStatus()
    if (!mounted) return
    const tomorrow = new Date(); tomorrow.setHours(0, 0, 0, 0); tomorrow.setDate(tomorrow.getDate() + 1)
    const days = state.availableThrough > tomorrow.getTime()
      ? Math.ceil((state.availableThrough - tomorrow.getTime()) / 86_400_000) : 0
    const nextMax = Math.max(0, Math.min(MAX_DAYS - 1, days))
    if (nextMax !== maxDay) { maxDay = nextMax; paintBar() }
  }

  return {
    el,
    mount() { mounted = true; document.addEventListener('visibilitychange', syncPreviews); clockTimer = window.setInterval(() => { if (followNow) winStart = openWindow(0); paintBar(); rows.forEach(layoutRow) }, 30000); resizeObserver.observe(grid); paintBar(); showSel(null, null); Catalog.onChange = refresh; Catalog.start(false); refresh(); void updateHorizon() },
    unmount() { mounted = false; clearInterval(clockTimer); resizeObserver.disconnect(); if (wheelFrame) cancelAnimationFrame(wheelFrame); clearTimeout(selTimer); previews.clear(); document.removeEventListener('visibilitychange', syncPreviews); Catalog.onChange = null },
    onBack() { if (p && p.from && p.from.name === 'player') { App.go('player', p.from.params); return true } return false },
    onKey(a) {
      const f = focused()
      const at = f ? info.get(f) : undefined
      if (a.type !== 'dir' || !at || !rows.includes(at.row)) return false
      const { row, i } = at
      const me = row.blocks[i]
      if (a.dir === 'left') { if (i > 0) setFocus(row.blocks[i - 1].el); else shift(-STEP_MS, { id: row.ch.id, t: (me.p ? me.p.start : winStart) - 1000 }); return true }
      if (a.dir === 'right') { if (i < row.blocks.length - 1) setFocus(row.blocks[i + 1].el); else shift(STEP_MS, { id: row.ch.id, t: (me.p ? me.p.end : (winStart + VIEW_MIN * 60_000)) + 1000 }); return true }
      const to = a.dir === 'down' ? row.idx + 1 : row.idx - 1
      if (to >= channels.length) return true // last channel: stay put
      if (to < 0) return false // first channel: up goes on to the time bar
      focusRow(to, centerTime(me)); return true
    },
  }
}
