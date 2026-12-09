import { Catalog } from '../catalog'
import { clear, h, icon } from '../dom'
import { focused, focusFirst, setFocus } from '../nav/focus'
import { Engine, audioTrackDisplay, preferredJioAudioLanguages, resolve, travelxpSourceAudioCode, type Resolved } from '../playback'
import { Store } from '../store'
import type { Channel, Program } from '../types'
import { App, type Name, type Screen } from './app'
import { fmtTime, langName, liveBadge, logoBox, progressBar } from './widgets'
import { JioTVGoProvider, checkJioPremiumEntitlement } from '../providers/jiotv-go'
import { Free } from '../free'
import { FreeFallback } from '../free-fallback'
import type { JioPlayerState } from '../../../shared/contracts'

/** Full-screen playback: info overlay, channel zapping with neighbour prefetch, quality/audio sheet, error card. Port of PlayerActivity. */

interface Params { id: string; list?: 'jio' | 'free' | 'hd' | 'favs'; chs?: Channel[]; from?: { name: Name; params?: any } }

export function playerScreen(p: Params): Screen {
  const want = p.id
  let channels: Channel[] = p.chs && p.chs.length ? p.chs : p.list === 'favs' ? Catalog.favourites() : (want[0] === 'f' ? Catalog.freeChannels() : Catalog.playableChannels()).filter((c) => p.list !== 'hd' || c.hd)
  let index = channels.findIndex((c) => c.id === want)
  const leave = () => App.go(p.from ? p.from.name : 'home', p.from ? p.from.params : undefined)
  if (index < 0) { setTimeout(leave, 0); return { el: h('div', { class: 'screen player' }) } }

  const video = h('video', { playsinline: true }) as HTMLVideoElement
  const jioFrame = h('iframe', { class: 'jio-player hide', title: 'Jio TV video', allow: 'autoplay; encrypted-media', tabindex: '-1', 'aria-hidden': 'true', referrerpolicy: 'no-referrer' }) as HTMLIFrameElement
  const engine = new Engine(video, false)
  const ready = new Map<string, Resolved>()
  let gen = 0, retries = 0, lastId = '', program: Program | null = null, upcoming: Program | null = null
  let hideTimer = 0, tickTimer = 0, aspect = 0, embeddedPlayer = false
  let jioFailureTimer = 0, fallbackToastTimer = 0, jioPlaying = false
  let frameLoadHandler: (() => void) | null = null
  let freeFailureTimer = 0, activeFreeBackup = false, pendingFallbackNotice = ''
  let freeBackupStarting = false
  const attemptedFreeBackups = new Set<string>()
  const ASPECTS: Array<[string, string]> = [['contain', 'Fit'], ['cover', 'Full']]
  let aspectFullscreen = false
  let fullscreenGeneration = 0
  let fullscreenUpdate: Promise<unknown> = Promise.resolve()
  let panelOpen = false, errorShown = false
  let volume = 1, muted = false, paused = false
  let suppressPointerRevealUntil = 0

  // ---- overlay
  const logoSlot = h('span'), chName = h('div', { class: 'chn' }), chNum = h('div', { class: 'chnum' })
  const star = h('span', { class: 'a', style: { marginLeft: '16px', color: 'var(--accent)' } }, icon('star', 26))
  const ptitle = h('div', { class: 'ptitle' }), pmeta = h('span'), tStart = h('span'), tEnd = h('span')
  const bar = progressBar(0)
  const timeRow = h('div', { class: 'ptime' }, tStart, bar, tEnd)
  const ctl = (ic: string, label: string | null, click: () => void) => h('div', { class: 'btn' + (label ? '' : ' round'), f: true, onclick: click }, icon(ic, 24), label)
  const favB = ctl('starO', 'Favourite', () => { Catalog.toggleFav(channels[index].id); labels(); bump() })
  const playB = ctl('pause', 'Pause', () => { void togglePlayback() })
  const qualB = ctl('quality', 'Quality', () => openQuality())
  const audB = ctl('audio', 'Audio', () => openAudio())
  const aspB = ctl('aspect', 'Fit', () => toggleAspect())
  const guideB = ctl('guide', 'Guide', () => { const c = channels[index]; App.go('guide', { id: c.id, from: { name: 'player', params: p } }) })
  const muteB = ctl('audio', null, () => { void toggleMute() })
  const volumeRange = h('input', { type: 'range', min: '0', max: '100', value: '100', step: '1', f: true, 'aria-label': 'Volume' }) as HTMLInputElement
  const volumeControl = h('div', { class: 'player-volume' }, muteB, volumeRange)
  const controls = h('div', { class: 'ctl player-actions' }, playB, guideB, favB, qualB, audB, aspB, volumeControl)
  const hud = h('div', { class: 'hud hide' },
    h('div', { class: 'grad' }),
    h('div', { class: 'btn small close', f: true, onclick: () => leave() }, icon('left', 22), 'Back'),
    h('div', { class: 'info' },
      h('div', { class: 'ch' }, logoSlot, h('div', null, chName, chNum), star),
      ptitle, h('div', { class: 'pmeta' }, liveBadge(), pmeta), timeRow,
      h('div', { class: 'tip' }, 'Move the pointer for controls   ·   ▲ ▼ change channel   ·   Back to leave')),
    controls)

  // ---- panel + error
  const panelTitle = h('h3'), panelList = h('div')
  const panel = h('div', { class: 'panel hide' }, panelTitle, panelList)
  const errTitle = h('h2'), errMsg = h('p')
  const retryB = h('div', { class: 'btn', f: true, onclick: () => { hideError(); retries = 0; attemptedFreeBackups.clear(); tune(index) } }, 'Try again')
  const errCard = h('div', { class: 'errcard hide' }, h('div', { class: 'wi' }, icon('warning', 56)), errTitle, errMsg,
    h('div', { class: 'bs' }, retryB, h('div', { class: 'btn', f: true, onclick: () => leave() }, 'Back')))
  const fallbackToast = h('div', { class: 'fallback-toast', role: 'status', 'aria-live': 'polite' })
  const loading = h('div', { style: { position: 'absolute', right: '96px', top: '70px', fontSize: '22px', color: 'var(--text2)' } })

  const el = h('div', { class: 'screen player' }, video, jioFrame, hud, loading, panel, errCard, fallbackToast)

  function toggleAspect() {
    aspect = aspect === 0 ? 1 : 0
    applyAspect()
    labels()
    bump()
  }

  function applyAspect() {
    const mode = ASPECTS[aspect][0]
    video.style.objectFit = mode
    video.style.transform = ''
    jioFrame.style.transform = ''
    if (embeddedPlayer) void controlJio('aspect', mode)
    const full = aspect === 1
    if (full !== aspectFullscreen) {
      aspectFullscreen = full
      const request = ++fullscreenGeneration
      fullscreenUpdate = fullscreenUpdate.then(() => window.goTvDesktop.setFullscreen(full)).catch(() => { if (request === fullscreenGeneration) aspectFullscreen = false })
    }
  }

  function updateSoundControls() {
    volumeRange.value = String(Math.round(volume * 100))
    muteB.setAttribute('aria-label', muted ? 'Unmute' : 'Mute')
    muteB.replaceChild(icon(muted ? 'mute' : 'audio', 24), muteB.firstChild!)
    playB.lastChild!.textContent = paused ? 'Play' : 'Pause'
    playB.replaceChild(icon(paused ? 'play' : 'pause', 24), playB.firstChild!)
  }

  function applyJioState(state: JioPlayerState) {
    if (!state.ready) return
    volume = state.volume
    muted = state.muted
    paused = state.paused
    updateSoundControls()
    labels()
  }

  async function controlJio(action: 'play' | 'pause' | 'volume' | 'mute' | 'quality' | 'audio' | 'aspect', value?: number | boolean | string) {
    const ch = channels[index]
    if (!embeddedPlayer || ch.url) return
    try {
      const state = await window.goTvDesktop.controlJioPlayer(ch.id, action, value)
      if (channels[index].id === ch.id) applyJioState(state)
    } catch { /* the frame may still be loading or the channel may have changed */ }
  }

  async function togglePlayback() {
    paused = !paused; updateSoundControls(); bump()
    if (embeddedPlayer) await controlJio(paused ? 'pause' : 'play')
    else if (paused) video.pause()
    else void video.play().catch(() => { paused = true; updateSoundControls() })
  }

  async function toggleMute() {
    muted = !muted; updateSoundControls(); bump()
    if (embeddedPlayer) await controlJio('mute', muted)
    else video.muted = muted
  }

  volumeRange.addEventListener('input', () => {
    volume = Number(volumeRange.value) / 100
    if (volume > 0) muted = false
    updateSoundControls(); bump()
    if (embeddedPlayer) void controlJio('volume', volume)
    else { video.volume = volume; if (volume > 0) video.muted = false }
  })
  video.addEventListener('play', () => { if (!embeddedPlayer) { paused = false; updateSoundControls() } })
  video.addEventListener('pause', () => { if (!embeddedPlayer) { paused = true; updateSoundControls() } })
  el.addEventListener('pointermove', (event) => {
    if ((event.pointerType === 'mouse' || event.pointerType === 'pen') && Date.now() >= suppressPointerRevealUntil) reveal(false)
  })
  el.addEventListener('pointerdown', (event) => {
    if (panelOpen && !panel.contains(event.target as Node)) { closePanel(); return }
    if (panelOpen || errorShown) return
    const target = event.target
    if (target instanceof Element && target.closest('.btn, .panel, .errcard, input, select, button')) return
    if (hudOn()) {
      suppressPointerRevealUntil = Date.now() + 300
      clearTimeout(hideTimer)
      hideHud()
    } else reveal(false)
  })
  el.addEventListener('dblclick', (event) => {
    if (panelOpen || errorShown) return
    if (event.target instanceof Element && event.target.closest('.btn, .panel, .errcard, input, select, button')) return
    event.preventDefault()
    toggleAspect()
  })
  updateSoundControls()

  function notifyFallback(message: string) {
    fallbackToast.textContent = message
    fallbackToast.classList.add('visible')
    clearTimeout(fallbackToastTimer)
    fallbackToastTimer = window.setTimeout(() => fallbackToast.classList.remove('visible'), 5_500)
  }

  function fallbackToFree(ch: Channel, reason = 'Jio stream unavailable'): boolean {
    if (ch.url) return false
    const free = Catalog.freeTwinOf(ch.id)
    if (!free) return false
    clearTimeout(jioFailureTimer)
    channels[index] = free
    lastId = free.id
    activeFreeBackup = false
    pendingFallbackNotice = `${reason}. Playing the Free TV stream for ${Catalog.label(free)}.`
    void tune(index)
    return true
  }

  async function tryAvailableFallback(ch: Channel, expectedGeneration: number): Promise<boolean> {
    if (expectedGeneration !== gen || channels[index].id !== ch.id) return false
    if (!ch.url) return fallbackToFree(ch)
    try { return await tryFreeBackup(ch, expectedGeneration) }
    catch { freeBackupStarting = false; return false }
  }

  async function tryFreeBackup(ch: Channel, expectedGeneration: number): Promise<boolean> {
    if (!ch.url || Free.catalogSource !== 'validated') return false
    if (attemptedFreeBackups.has(ch.id)) return freeBackupStarting
    attemptedFreeBackups.add(ch.id)
    freeBackupStarting = true
    const backup = await FreeFallback.forChannel(ch)
    if (!backup || expectedGeneration !== gen || channels[index].id !== ch.id) { freeBackupStarting = false; return false }
    try {
      const resolved = await resolve(backup)
      if (expectedGeneration !== gen || channels[index].id !== ch.id) { freeBackupStarting = false; return false }
      activeFreeBackup = true
      pendingFallbackNotice = `${ch.name} is unavailable from the primary list. Playing its Free TV backup stream.`
      loading.textContent = 'Trying the Free TV backup…'
      video.style.display = ''
      engine.load(backup, resolved)
      freeFailureTimer = window.setTimeout(() => {
        if (expectedGeneration !== gen || !activeFreeBackup) return
        activeFreeBackup = false; freeBackupStarting = false
        showError('Backup stream did not start', `${ch.name}'s alternate Free TV stream did not start.`)
      }, 20_000)
      return true
    } catch {
      activeFreeBackup = false; freeBackupStarting = false
      pendingFallbackNotice = ''
      return false
    }
  }

  const removePlayerMetricsListener = window.goTvDesktop.onPlayerMetrics((metrics) => {
    const ch = channels[index]
    if (!ch || ch.url || !embeddedPlayer || metrics.channelId !== ch.id) return
    if (!volumeRange.matches(':active')) { volume = metrics.volume; muted = metrics.muted; updateSoundControls() }
    if (metrics.state === 'playing') {
      jioPlaying = true
      loading.textContent = ''
      paused = false; updateSoundControls()
      clearTimeout(jioFailureTimer)
      if (pendingFallbackNotice) { notifyFallback(pendingFallbackNotice); pendingFallbackNotice = '' }
    } else if (metrics.state === 'paused') {
      paused = true; updateSoundControls()
    } else if (metrics.state === 'error') {
      clearTimeout(jioFailureTimer)
      if (!fallbackToFree(ch) && !errorShown) showError('Channel unavailable', `${ch.name}'s Jio stream failed, and no matching Free TV stream is available.`)
    }
  })

  engine.onFirstFrame = () => {
    paused = false; updateSoundControls()
    loading.textContent = ''; video.style.opacity = '1'; Catalog.clearBad(channels[index].id); retries = 0; freeBackupStarting = false
    clearTimeout(freeFailureTimer)
    if (pendingFallbackNotice) { notifyFallback(pendingFallbackNotice); pendingFallbackNotice = '' }
  }
  engine.onTracks = () => labels()
  engine.onError = (msg) => {
    clearTimeout(freeFailureTimer)
    if (activeFreeBackup) {
      activeFreeBackup = false; freeBackupStarting = false
      showError('Backup stream unavailable', `The alternate Free TV stream also failed (${String(msg).slice(0, 60)}).`)
      return
    }
    ready.delete(channels[index].id)
    if (retries++ < 2) { setMeta('Reconnecting…'); reveal(true); tune(index) }
    else {
      const ch = channels[index], g = gen
      void tryAvailableFallback(ch, g).then((switched) => {
        if (!switched && g === gen) { Catalog.markBad(ch.id); showError('Playback error', `The stream stopped (${String(msg).slice(0, 60)}). No different Free TV stream was available.`) }
      })
    }
  }

  // ---- hud
  const hudOn = () => !hud.classList.contains('hide')
  const HUD_IDLE_MS = 5_000
  function reveal(sticky: boolean) {
    clearTimeout(hideTimer); hud.classList.remove('hide')
    clearInterval(tickTimer); tickTimer = window.setInterval(progress, 15000)
    if (!sticky) hideTimer = window.setTimeout(hideHud, HUD_IDLE_MS)
  }
  function hideHud() {
    if (!errorShown) {
      hud.classList.add('hide')
      if (focused() && hud.contains(focused())) setFocus(null)
    }
  }
  function bump() { if (hudOn()) { clearTimeout(hideTimer); hideTimer = window.setTimeout(hideHud, HUD_IDLE_MS) } }
  function progress() { const pr = program; if (!pr) return; (bar.firstChild as HTMLElement).style.width = Math.max(0, Math.min(1, (Date.now() - pr.start) / Math.max(1, pr.end - pr.start))) * 100 + '%' }
  function setMeta(s: string) { pmeta.textContent = s }
  function labels() {
    const ch = channels[index]
    const fav = Catalog.isFav(ch.id)
    favB.lastChild!.textContent = fav ? 'Favourited' : 'Favourite'
    favB.firstChild!.parentNode!.replaceChild(icon(fav ? 'star' : 'starO', 24), favB.firstChild!)
    star.style.display = fav ? '' : 'none'
    qualB.lastChild!.textContent = 'Quality'
    audB.lastChild!.textContent = 'Audio'
    aspB.lastChild!.textContent = ASPECTS[aspect][1]
    ;(guideB as HTMLElement).style.display = ''
  }
  function showLoading() {
    const ch = channels[index]
    embeddedPlayer = !ch.url
    jioFrame.classList.add('hide')
    jioFrame.src = 'about:blank'
    video.style.display = ch.url ? '' : 'none'
    video.style.opacity = '0'
    clear(logoSlot); logoSlot.appendChild(logoBox(ch, 64)); chName.textContent = Catalog.label(ch); chNum.textContent = String(Catalog.numberOf(ch))
    ptitle.textContent = Catalog.label(ch); setMeta('Loading…'); tStart.textContent = tEnd.textContent = ''; (bar.firstChild as HTMLElement).style.width = '0%'
    labels(); reveal(true); loading.textContent = 'Loading…'
  }
  function showInfo(focusControls = false) {
    const ch = channels[index]
    clear(logoSlot); logoSlot.appendChild(logoBox(ch, 64)); chName.textContent = Catalog.label(ch); chNum.textContent = String(Catalog.numberOf(ch))
    ptitle.textContent = program ? program.title : Catalog.label(ch)
    setMeta([langName(ch.lang), ch.hd ? 'HD' : '', program ? 'Until ' + fmtTime(program.end) : '', upcoming ? 'Next: ' + upcoming.title : ''].filter(Boolean).join('  ·  '))
    tStart.textContent = program ? fmtTime(program.start) : ''; tEnd.textContent = program ? fmtTime(program.end) : ''
    timeRow.style.visibility = program ? '' : 'hidden'; progress(); labels(); reveal(false)
    if (focusControls) setFocus(playB)
  }

  // ---- panel (quality / audio)
  function openPanel(title: string, items: Array<{ label: string; sub: string; checked: boolean }>, pick: (i: number) => void) {
    panelTitle.textContent = title; clear(panelList)
    items.forEach((it, i) => panelList.appendChild(h('div', { class: 'popt', f: true, onclick: () => pick(i) }, h('div', { class: 'l' }, h('div', { class: 'a1 p' }, it.label), it.sub ? h('div', { class: 'a2 s' }, it.sub) : null), it.checked ? icon('check', 26) : null)))
    clearTimeout(hideTimer); panelOpen = true; el.classList.add('panel-open'); panel.classList.remove('hide')
    hideTimer = window.setTimeout(hideHud, HUD_IDLE_MS)
    const sel = Math.max(0, items.findIndex((x) => x.checked))
    setFocus(panelList.children[sel] as HTMLElement)
  }
  function closePanel() {
    const returnTo = panelTitle.textContent === 'Audio' ? audB : qualB
    panelOpen = false; panel.classList.add('hide'); el.classList.remove('panel-open')
    reveal(false); setFocus(returnTo)
  }
  async function openQuality() {
    if (embeddedPlayer) {
      const id = channels[index].id
      try {
        const state = await window.goTvDesktop.getJioPlayerState(id)
        if (channels[index].id !== id) return
        applyJioState(state)
        if (!state.qualities.length) { setMeta('No quality options on this channel'); reveal(false); return }
        const qualities = state.qualities.slice().sort((a, b) => b.index - a.index)
        const items = [{ label: 'Auto', sub: 'Adapts to your connection', checked: state.autoQuality }].concat(qualities.map((quality) => ({ label: quality.label, sub: quality.bitrate ? (quality.bitrate / 1e6).toFixed(1) + ' Mbps' : '', checked: quality.selected })))
        openPanel('Quality', items, (i) => { void controlJio('quality', i === 0 ? -1 : qualities[i - 1].index); closePanel() })
      } catch { setMeta('Quality options are loading'); reveal(false) }
      return
    }
    const lv = engine.levels()
    if (!lv.length) { setMeta('No quality options on this channel'); reveal(false); return }
    const auto = engine.autoLevel
    const items = [{ label: 'Auto', sub: 'Adapts to your connection', checked: auto }].concat(lv.map((l) => ({ label: l.height ? l.height + 'p' : (l.bitrate / 1e6).toFixed(1) + ' Mbps', sub: l.height ? (l.bitrate / 1e6).toFixed(1) + ' Mbps' : '', checked: !auto && engine.hls!.currentLevel === l.index })))
    openPanel('Quality', items, (i) => { engine.setLevel(i === 0 ? -1 : lv[i - 1].index); closePanel(); labels() })
  }
  async function openAudio() {
    if (embeddedPlayer) {
      const id = channels[index].id
      try {
        const state = await window.goTvDesktop.getJioPlayerState(id)
        if (channels[index].id !== id) return
        applyJioState(state)
        if (!state.audios.length) { setMeta('No alternative audio tracks on this channel'); reveal(false); return }
        openPanel('Audio', state.audios.map((audio) => ({ ...audioTrackDisplay(channels[index], audio.label, audio.language), checked: audio.selected })), (i) => {
          const audio = state.audios[i]
          const sourceCode = travelxpSourceAudioCode(channels[index], audio.label, audio.language)
          if (sourceCode) Store.setAudioPref(id, sourceCode)
          void controlJio('audio', audio.index)
          closePanel()
        })
      } catch { setMeta('Audio options are loading'); reveal(false) }
      return
    }
    const au = engine.audios()
    if (au.length < 1) { setMeta('No alternative audio tracks on this channel'); reveal(false); return }
    openPanel('Audio', au.map((a) => ({ label: a.name, sub: '', checked: a.selected })), (i) => { const a = au[i]; if (a.key) Store.setAudioPref(channels[index].id, a.key); engine.setAudio(a.index); closePanel() })
  }

  function showError(t: string, m: string) {
    pendingFallbackNotice = ''
    engine.stop()
    jioFrame.src = 'about:blank'
    jioFrame.classList.add('hide')
    errorShown = true; errTitle.textContent = t; errMsg.textContent = m; errCard.classList.remove('hide'); clearTimeout(hideTimer); hud.classList.add('hide'); panel.classList.add('hide'); panelOpen = false; el.classList.remove('panel-open')
    setFocus(retryB)
  }
  function hideError() { errorShown = false; errCard.classList.add('hide') }

  // ---- playback
  async function tune(i: number) {
    if (frameLoadHandler) { jioFrame.removeEventListener('load', frameLoadHandler); frameLoadHandler = null }
    index = (i + channels.length) % channels.length
    const ch = channels[index]; const g = ++gen
    clearTimeout(jioFailureTimer); jioPlaying = false
    clearTimeout(freeFailureTimer)
    if (ch.id !== lastId) { retries = 0; activeFreeBackup = false; freeBackupStarting = false; pendingFallbackNotice = ''; aspect = aspect } // new channel: fresh retry budget
    hideError(); lastId = ch.id; program = null; upcoming = null
    showLoading()
    try {
      if (!ch.url && ch.premium) {
        const entitlement = await checkJioPremiumEntitlement(ch).catch(() => 'unknown' as const)
        if (g !== gen) return
        if (entitlement === 'not-entitled') {
          if (!fallbackToFree(ch, 'Not included in your Jio plan')) {
            showError('Subscription required', `${ch.name} is not included in your Jio plan, and no matching Free TV stream is available.`)
          }
          return
        }
      }
      const cached = ready.get(ch.id); ready.delete(ch.id)
      const r = cached && Date.now() - cached.at < 90_000 ? cached : await resolve(ch)
      if (g !== gen) return
      program = r.cur; upcoming = r.nxt; Catalog.pushRecent(ch.id)
      if (r.embedded) {
        engine.stop()
        video.style.display = 'none'
        embeddedPlayer = true
        jioFrame.classList.remove('hide')
        loading.textContent = 'Opening channel…'
        frameLoadHandler = () => {
          if (g !== gen) return
          try { if (jioFrame.contentWindow?.location.href === 'about:blank') return } catch { /* cross-origin player */ }
          void (async () => {
            for (let attempt = 0; attempt < 16 && g === gen; attempt++) {
              try {
                const state = await window.goTvDesktop.getJioPlayerState(ch.id)
                if (g !== gen) return
                if (state.ready) {
                  await controlJio('volume', volume)
                  await controlJio('mute', muted)
                  await controlJio('aspect', ASPECTS[aspect][0])
                  await controlJio('play')
                  return
                }
              } catch { /* the player frame is not ready yet */ }
              await new Promise((resolve) => window.setTimeout(resolve, 250))
            }
          })()
        }
        jioFrame.addEventListener('load', frameLoadHandler)
        jioFrame.src = await JioTVGoProvider.getEmbeddedPlayerUrl(ch, preferredJioAudioLanguages(ch))
        if (g !== gen) return
        jioFailureTimer = window.setTimeout(() => {
          if (g !== gen || !embeddedPlayer || jioPlaying) return
          if (!fallbackToFree(ch)) showError('Channel unavailable', `${ch.name}'s Jio stream did not start, and no matching Free TV stream is available.`)
        }, 60_000)
      } else {
        embeddedPlayer = false
        jioFrame.classList.add('hide')
        jioFrame.src = 'about:blank'
        video.style.display = ''
        engine.load(ch, r)
        video.volume = volume; video.muted = muted
        if (ch.url) {
          freeFailureTimer = window.setTimeout(() => {
            if (g !== gen || activeFreeBackup) return
            void tryAvailableFallback(ch, g).then((switched) => {
              if (!switched && g === gen && !activeFreeBackup) showError('Channel unavailable', `${ch.name} did not start, and no different Free TV stream was available.`)
            })
          }, 25_000)
        }
      }
      showInfo()
      prefetch(index + 1); prefetch(index - 1)
    } catch (e) {
      if (g !== gen) return
      if (await tryAvailableFallback(ch, g)) return
      const msg = String((e as Error).message || '')
      showError('Channel unavailable', (ch.url ? `${ch.name} can't be played right now. Free streams go offline often, so try another channel.`
        : msg.indexOf('419') >= 0 ? 'Your Jio session has expired. Sign out and sign in again from Settings.'
        : `${ch.name} can't be played right now. It may not be part of your plan, or the broadcaster is off air.`) + '\n(' + msg.slice(0, 90) + ')')
    }
  }
  /** Warms the next/previous Jio channel so a channel change doesn't wait on two round trips. */
  function prefetch(i: number) {
    const ch = channels[(i + channels.length) % channels.length]
    const hit = ready.get(ch.id)
    if (ch.url || (hit && Date.now() - hit.at < 60_000)) return
    ready.forEach((v, k) => { if (Date.now() - v.at > 90_000) ready.delete(k) })
    resolve(ch).then((r) => ready.set(ch.id, r)).catch(() => {})
  }

  tune(index)

  return {
    el,
    mount() { applyAspect() },
    unmount() { gen++; if (aspectFullscreen) { aspectFullscreen = false; ++fullscreenGeneration; fullscreenUpdate = fullscreenUpdate.then(() => window.goTvDesktop.setFullscreen(false)).catch(() => {}) } if (frameLoadHandler) jioFrame.removeEventListener('load', frameLoadHandler); engine.stop(); jioFrame.src = 'about:blank'; clearTimeout(hideTimer); clearTimeout(jioFailureTimer); clearTimeout(freeFailureTimer); clearTimeout(fallbackToastTimer); removePlayerMetricsListener(); clearInterval(tickTimer) },
    onBack() {
      if (panelOpen) { closePanel(); return true }
      if (errorShown) { leave(); return true }
      if (hudOn()) { clearTimeout(hideTimer); hideHud(); return true }
      leave(); return true
    },
    onKey(a) {
      if (panelOpen || errorShown) return false // let the sheet / error buttons handle focus
      if (focused() === volumeRange && a.type === 'dir' && (a.dir === 'left' || a.dir === 'right')) {
        volumeRange.value = String(Math.max(0, Math.min(100, Number(volumeRange.value) + (a.dir === 'right' ? 5 : -5))))
        volumeRange.dispatchEvent(new Event('input'))
        return true
      }
      bump()
      if (a.type === 'chUp') { tune(index - 1); return true }
      if (a.type === 'chDown') { tune(index + 1); return true }
      if (a.type === 'dir' && (a.dir === 'up' || a.dir === 'down')) { // first press shows what is on; the next one changes channel
        if (!hudOn()) { showInfo(); return true }
        tune(index + (a.dir === 'up' ? -1 : 1)); return true
      }
      if (a.type === 'ok') { if (!hudOn() || !focused() || !el.contains(focused())) { showInfo(true); return true } return false }
      if (a.type === 'dir' && !hudOn()) { showInfo(true); return true }
      return false
    },
  }
}
