import { JioPlaybackHealth } from '../jio-playback-health'
import { glassNotifications, glassPlayerMenu, glassAction, glassPiPAction, glassPlaybackBar, glassVolume } from './glass'
import { Catalog, Epg } from '../catalog'
import { clear, h, icon } from '../dom'
import { focused, focusFirst, setFocus } from '../nav/focus'
import { Engine, audioTrackDisplay, preferredJioAudioLanguages, resolve, travelxpSourceAudioCode, type Resolved } from '../playback'
import { Store } from '../store'
import type { Channel, Program } from '../types'
import { App, type Name, type Screen } from './app'
import { fmtTime, langName, liveBadge, logoBox, progressBar } from './widgets'
import { checkJioPremiumEntitlement } from '../providers/jiotv-go'
import { Free } from '../free'
import { FreeFallback } from '../free-fallback'
import type { JioPlayerState } from '../../../shared/contracts'

/** Full-screen playback: info overlay, channel zapping with neighbour prefetch, quality/audio sheet, error card. Port of PlayerActivity. */

interface Params { id: string; list?: 'jio' | 'free' | 'hd' | 'favs'; chs?: Channel[]; from?: { name: Name; params?: any } }

export function playerScreen(p: Params): Screen {
  const movablePlayerView = new URLSearchParams(location.search).has('playerView')
  const want = p.id
  const channels: Channel[] = (p.chs && p.chs.length ? p.chs : p.list === 'favs' ? Catalog.favourites() : (want[0] === 'f' ? Catalog.freeChannels() : Catalog.playableChannels()).filter((c) => p.list !== 'hd' || c.hd)).slice()
  // Stream fallbacks may replace a slot, but history belongs to the channel the user chose.
  const selectedChannelIds = channels.map(channel => channel.id)
  let index = channels.findIndex((c) => c.id === want)
  const leave = () => App.go(p.from ? p.from.name : 'home', p.from ? p.from.params : undefined)
  if (index < 0) { setTimeout(leave, 0); return { el: h('div', { class: 'screen player' }) } }

  const video = h('video', { playsinline: true, 'data-go-tv-player-video': true }) as HTMLVideoElement
  const jioFrame = h('iframe', { class: 'jio-player hide', title: 'Jio TV video', allow: 'autoplay; encrypted-media; picture-in-picture', tabindex: '-1', 'aria-hidden': 'true', referrerpolicy: 'no-referrer' }) as HTMLIFrameElement
  const engine = new Engine(video, false)
  const ready = new Map<string, Resolved>()
  let gen = 0, retries = 0, lastId = '', program: Program | null = null, upcoming: Program | null = null
  let hideTimer = 0, tickTimer = 0, aspect = 0, embeddedPlayer = false
  let jioFailureTimer = 0, jioPlaying = false
  let jioStateTimer = 0, jioStatePending = false
  const jioHealth = new JioPlaybackHealth()
  let frameLoadHandler: (() => void) | null = null
  let freeFailureTimer = 0, activeFreeBackup = false, pendingFallbackNotice = ''
  let freeBackupStarting = false
  const attemptedFreeBackups = new Set<string>()
  const attemptedJioHls = new Set<string>()
  const attemptedJioDash = new Set<string>()
  const ASPECTS: Array<[string, string]> = [['contain', 'Fit'], ['contain', 'Full']]
  let aspectFullscreen = false
  let fullscreenGeneration = 0
  let fullscreenUpdate: Promise<unknown> = Promise.resolve()
  let panelOpen = false, errorShown = false
  let volume = 1, muted = false, paused = false
  let suppressPointerRevealUntil = 0
  let pipActive = false, pipLeaving = false, pipBusy = false, pipStopping = false
  let pipFlight: Promise<boolean> = Promise.resolve(false)
  let pipExitFlight: Promise<void> | null = null
  let suppressAutomaticPiPUntil = 0
  let disposed = false
  let pipOwner: { source: 'free' | 'jio'; channelId?: string } | null = null
  let mediaDetailsKey = '', jioMediaDetailsKey = '', lastGuideCheck = 0

  function mediaArtwork(ch: Channel): string | undefined {
    for (const candidate of [program?.poster, ch.logo]) {
      if (!candidate) continue
      try {
        const url = new URL(candidate)
        if (url.protocol === 'http:' || url.protocol === 'https:') return url.href
      } catch { /* ignore an invalid guide image */ }
    }
    return undefined
  }

  function updateNativeMediaSession(forceJio = false) {
    if (disposed || !('mediaSession' in navigator) || !('MediaMetadata' in window)) return
    const ch = channels[index]
    const details = { title: program?.title?.trim() || Catalog.label(ch), channel: Catalog.label(ch), artwork: mediaArtwork(ch) }
    const key = JSON.stringify(details)
    if (key !== mediaDetailsKey) {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: details.title, artist: details.channel, album: 'GO TV · Live TV',
        artwork: details.artwork ? [{ src: details.artwork }] : [],
      })
      mediaDetailsKey = key
    }
    const playing = embeddedPlayer ? jioPlaying : video.readyState >= 2 && !video.paused
    navigator.mediaSession.playbackState = errorShown || !playing && !paused ? 'none' : paused ? 'paused' : 'playing'
    if (embeddedPlayer && jioPlaying && (forceJio || key !== jioMediaDetailsKey)) {
      jioMediaDetailsKey = key
      void window.goTvDesktop.setJioMediaDetails(ch.id, details).catch(() => {
        if (channels[index]?.id === ch.id) jioMediaDetailsKey = ''
      })
    }
  }

  function refreshGuide() {
    const ch = channels[index], g = gen
    if (!ch || Date.now() - lastGuideCheck < 60_000) return
    lastGuideCheck = Date.now()
    void Epg.load(ch.id).then((list) => {
      if (disposed || g !== gen) return
      const current = Epg.now(list), next = Epg.next(list)
      if (current?.srno === program?.srno && current?.title === program?.title && next?.srno === upcoming?.srno) return
      program = current; upcoming = next
      updateNativeMediaSession()
      if (hudOn()) showInfo()
    }).catch(() => {})
  }

  // ---- overlay
  const logoSlot = h('span'), chName = h('div', { class: 'chn' }), chNum = h('div', { class: 'chnum' })
  const star = h('span', { class: 'a', style: { marginLeft: '16px', color: 'var(--accent)' } }, icon('star', 26))
  const ptitle = h('div', { class: 'ptitle' }), pmeta = h('span'), tStart = h('span'), tEnd = h('span')
  const bar = progressBar(0)
  const timeRow = h('div', { class: 'ptime' }, tStart, bar, tEnd)
  const channelButton = (direction: -1 | 1, label: string) => {
    const graphic = h('span', { html: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${direction < 0 ? 'M5 15l7-7 7 7' : 'M5 9l7 7 7-7'}"/></svg>` })
    const action = glassAction(label, () => { void tune(index + direction) },
      { graphic, liveVideo: true, iconOnly: true, className: 'btn round player-channel-button' })
    action.setDisabled(direction < 0 ? index === 0 : index === channels.length - 1)
    return action
  }
  const previousChannelControl = channelButton(-1, 'Previous channel')
  const nextChannelControl = channelButton(1, 'Next channel')
  const channelControls = h('div', { class: 'player-channel-controls', role: 'group', 'aria-label': 'Change channel' },
    previousChannelControl.el, nextChannelControl.el)
  const ctl = (ic: string, label: string | null, click: () => void) => glassAction(label || '', click, { icon: ic, liveVideo: true, iconOnly: true, className: 'btn player-toolbar-icon' })
  const favControl = ctl('starO', 'Favourite', () => { Catalog.toggleFav(channels[index].id); labels(); bump() })
  const playControl = ctl('pause', 'Pause', () => { void togglePlayback() })
  const qualControl = glassPlayerMenu('Quality', 'quality', () => { void openQuality() }, () => closePanel())
  const audControl = glassPlayerMenu('Audio', 'audioTracks', () => { void openAudio() }, () => closePanel())
  const aspControl = ctl('aspect', 'Fit', () => toggleAspect())
  const pipControl = ctl('pip', 'PiP', () => { void togglePiP() })
  const guideControl = ctl('guide', 'Guide', () => { const c = channels[index]; App.go('guide', { id: c.id, from: { name: 'player', params: p } }) })
  const muteControl = glassAction('', () => { void toggleMute() }, { icon: 'audio', quiet: true, className: 'v2-native-action btn round' })
  const favB = favControl.button, playB = playControl.button, qualB = qualControl.button, audB = audControl.button
  const aspB = aspControl.button, pipB = pipControl.button, guideB = guideControl.button, muteB = muteControl.button
  const volumeSlider = glassVolume(value => changeVolume(value))
  const volumeRange = volumeSlider.thumb
  const volumeControl = h('div', { class: 'player-volume' }, muteControl.el, volumeSlider.el)
  const controls = glassPlaybackBar([
    h('div', { class: 'ctl player-toolbar-actions' }, volumeControl,
      h('div', { class: 'player-transport' }, playControl.el),
      h('div', { class: 'player-tools' }, guideControl.el, favControl.el, qualControl.el, audControl.el, aspControl.el, pipControl.el)), timeRow])
  const hud = h('div', { class: 'hud hide' },
    h('div', { class: 'grad' }),
    glassAction('Back', () => leave(), { icon: 'left', liveVideo: true, className: 'btn small close player-back' }).el,
    h('div', { class: 'info' },
      h('div', { class: 'ch' }, logoSlot, h('div', null, chName, chNum), star),
      ptitle, h('div', { class: 'pmeta' }, liveBadge(), pmeta),
      h('div', { class: 'tip' }, 'Move the pointer for controls   ·   ▲ ▼ change channel   ·   Back to leave')),
    controls, channelControls)

  // ---- panel + error
  let optionMenu: 'Quality' | 'Audio' = 'Quality'
  const browse = () => {
    if (p.from) leave()
    else App.go(p.list === 'favs' ? 'favs' : p.list === 'hd' ? 'hd' : p.list === 'free' || channels[index].url ? 'freetv' : 'jiotv')
  }
  const noticeCard = (symbol: string, title: HTMLElement, message: HTMLElement, actions: HTMLElement[]) =>
    h('div', { class: 'player-notice-card' },
      h('div', { class: 'player-notice-symbol', 'aria-hidden': 'true' }, icon(symbol, 36)),
      title, message, h('div', { class: 'player-notice-actions' }, ...actions))
  const errTitle = h('h2', { id: 'player-error-title' }), errMsg = h('p')
  const retryControl = glassAction('Try again', () => { hideError(); retries = 0; attemptedFreeBackups.clear(); attemptedJioHls.clear(); attemptedJioDash.clear(); void tune(index) }, { primary: true })
  const retryB = retryControl.button
  const errCard = h('section', { class: 'player-error hide', role: 'status', 'aria-labelledby': 'player-error-title' },
    noticeCard('warning', errTitle, errMsg, [retryControl.el, glassAction('Browse other channels', browse).el]))
  const notifications = glassNotifications()
  const browseChannels = glassAction('Browse other channels', browse, { primary: true })
  const subscriptionNotice = h('section', { class: 'player-subscription hide', role: 'status', 'aria-labelledby': 'subscription-title' },
    noticeCard('lock', h('h2', { id: 'subscription-title' }, 'Subscription required'),
      h('p', null, 'This channel isn’t included in your Jio plan.'), [browseChannels.el]))
  hud.append(subscriptionNotice, errCard)
  const loading = h('div', { style: { position: 'absolute', right: '96px', top: '70px', fontSize: '22px', color: 'var(--text2)' } })
  const pipCover = h('div', { class: 'pip-active-screen hide' },
    noticeCard('pip', h('h2', null, 'Playing in Picture in Picture'),
      h('p', null, 'Your channel is playing in the floating player.'),
      [glassAction('Return to player', () => { void exitPiP() }, { primary: true }).el]))

  const miniPlayIcon = '<path d="M7 4l13 8-13 8z" fill="currentColor" stroke="none"/>'
  const miniPauseIcon = '<path d="M8 5v14M16 5v14" stroke-width="4"/>'
  const miniPlayControl = glassPiPAction('pip-toggle', 'Pause', miniPauseIcon, () => { void togglePlayback() })
  const miniControls = h('div', { class: 'single-view-pip-controls' },
    glassPiPAction('pip-close', 'Close PiP and stop playback', '<path d="M4 4l16 16M20 4L4 20"/>', () => { void window.goTvDesktop.closePlayerView() }).el,
    miniPlayControl.el,
    glassPiPAction('pip-return', 'Go to channel', '<rect x="9" y="9" width="12" height="12" rx="2" fill="currentColor" stroke="none"/><path d="M15 5V4a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h1"/><path d="M7 7l4 4M7 11V7h4"/>', () => { void exitPiP() }).el)
  const miniDragRegion = h('div', { class: 'single-view-pip-drag', 'aria-hidden': 'true' })
  let miniHovered = false
  function revealMiniControls() {
    if (!movablePlayerView || !pipActive) return
    miniHovered = true
    miniControls.classList.add('visible')
  }
  function onMiniPointerLeave() { miniHovered = false; hideMiniControls() }
  function hideMiniControls() {
    if (!miniControls.querySelector(':focus-visible')) miniControls.classList.remove('visible')
  }
  const removePiPHoverListener = window.goTvDesktop.onPiPHover((inside) => {
    miniHovered = inside
    if (inside) revealMiniControls()
    else hideMiniControls()
  })
  const onMiniFocusOut = () => window.setTimeout(() => {
    if (miniHovered) revealMiniControls()
    else hideMiniControls()
  }, 0)
  window.addEventListener('pointerleave', onMiniPointerLeave)
  window.addEventListener('pointerenter', revealMiniControls)
  window.addEventListener('pointermove', revealMiniControls)
  window.addEventListener('pointerdown', revealMiniControls)
  window.addEventListener('keydown', revealMiniControls)
  miniControls.addEventListener('focusin', revealMiniControls)
  miniControls.addEventListener('focusout', onMiniFocusOut)

  const el = h('div', { class: 'screen player' }, video, jioFrame, hud, loading, notifications.el, pipCover, miniDragRegion, miniControls)

  function updatePiPButton() {
    if (movablePlayerView) {
      document.documentElement.classList.toggle('single-view-pip', pipActive)
      if (pipActive && miniHovered) revealMiniControls()
      else miniControls.classList.remove('visible')
    }
    pipControl.setLabel(pipActive ? 'Exit' : 'PiP')
    pipCover.classList.toggle('hide', !pipActive || movablePlayerView)
    pipB.setAttribute('aria-label', pipActive ? 'Exit Picture in Picture' : 'Enter Picture in Picture')
    pipControl.setDisabled(errorShown)
    pipB.setAttribute('aria-disabled', errorShown || pipBusy || (!pipActive && (embeddedPlayer ? !jioPlaying : video.readyState < 2)) ? 'true' : 'false')
    pipB.classList.toggle('disabled', errorShown || pipBusy || (!pipActive && (embeddedPlayer ? !jioPlaying : video.readyState < 2)))
  }

  const currentPiPSource = () => embeddedPlayer ? 'jio' as const : 'free' as const
  async function requestPiP(action: 'enter' | 'exit' | 'state') {
    const source = action === 'enter' ? currentPiPSource() : pipOwner?.source || currentPiPSource()
    const channelId = source === 'jio' ? (action === 'enter' ? channels[index].id : pipOwner?.channelId || channels[index].id) : undefined
    const streamUrl = source === 'free' && action === 'enter' ? engine.ch?.url : undefined
    return window.goTvDesktop.pictureInPicture(source, action, channelId, streamUrl)
  }

  function finishPiPLeave() {
    const wasActive = pipActive
    pipActive = false; pipOwner = null; updatePiPButton()
    if (wasActive && !disposed) reveal(false)
    if (wasActive && !pipLeaving && !disposed && !movablePlayerView) {
      App.restoreBackgroundPlayer()
      void window.goTvDesktop.restorePlayerWindow()
    }
  }
  function onPiPLeave() {
    const owner = pipOwner
    if (owner && !pipLeaving) {
      void window.goTvDesktop.pictureInPicture(owner.source, 'state', owner.channelId).then((state) => {
        if (!state.active && pipOwner === owner) finishPiPLeave()
      }).catch(() => {})
      return
    }
    finishPiPLeave()
  }
  video.addEventListener('enterpictureinpicture', () => { pipActive = true; updatePiPButton() })
  video.addEventListener('leavepictureinpicture', onPiPLeave)
  const onJioPiPMessage = (event: MessageEvent) => {
    if (!embeddedPlayer || event.origin !== 'http://127.0.0.1:5001' || event.source !== jioFrame.contentWindow) return
    if (event.data?.type !== 'go-tv-picture-in-picture' || !['enterpictureinpicture', 'leavepictureinpicture'].includes(event.data.event)) return
    const channelId = channels[index].id, currentGeneration = gen
    void window.goTvDesktop.pictureInPicture('jio', 'state', channelId).then((result) => {
      if (disposed || gen !== currentGeneration || channels[index].id !== channelId) return
      if (result.active) { pipActive = true; updatePiPButton() }
      else onPiPLeave()
    }).catch(() => {})
  }
  window.addEventListener('message', onJioPiPMessage)
  const removePiPClosedListener = window.goTvDesktop.onPictureInPictureClosed(({ source, channelId, stopped }) => {
    if (disposed || pipOwner?.source !== source || (source === 'jio' && pipOwner.channelId !== channelId)) return
    if (stopped) {
      pipStopping = true
      pipActive = false; pipOwner = null; updatePiPButton()
      if (App.name === 'player' && App.screen?.el === el) App.goNow('home')
      else App.stopBackgroundPlayer()
      return
    }
    onPiPLeave()
  })
  const removePiPReturnListener = window.goTvDesktop.onPictureInPictureReturn(async () => {
    if (disposed || !pipActive) return
    suppressAutomaticPiPUntil = Date.now() + 1500
    App.restoreBackgroundPlayer()
  })

  async function exitPiP() {
    await pipFlight.catch(() => {})
    if (pipExitFlight) return pipExitFlight
    if (!pipActive) return
    pipExitFlight = (async () => {
      pipBusy = pipLeaving = true; updatePiPButton()
      try { await requestPiP('exit') } catch { /* source can disappear during navigation */ }
      pipActive = false; pipOwner = null; pipBusy = pipLeaving = false; updatePiPButton()
      if (!disposed) reveal(false)
    })()
    try { await pipExitFlight } finally { pipExitFlight = null }
  }

  async function enterPiP(automatic = false): Promise<boolean> {
    if (errorShown || disposed) return false
    if (pipActive) return true
    if (pipBusy) { await pipFlight.catch(() => false); return pipActive }
    if (embeddedPlayer ? !jioPlaying : video.readyState < 2) {
      if (!automatic) notifyFallback('Wait for the video to start.')
      return false
    }
    pipBusy = true; updatePiPButton(); bump()
    pipFlight = (async () => {
      try {
        if (aspectFullscreen) { aspect = 0; applyAspect(); labels(); await fullscreenUpdate }
        const result = await requestPiP('enter')
        pipActive = result.active
        if (result.active) pipOwner = { source: currentPiPSource(), channelId: embeddedPlayer ? channels[index].id : undefined }
        if (result.active) hideHud()
        if (!result.active && !automatic) notifyFallback(result.error || 'Picture in Picture could not open.')
        return result.active
      } catch (error) {
        if (!automatic) notifyFallback(String((error as Error).message || 'Picture in Picture could not open.'))
        return false
      }
      finally { pipBusy = false; updatePiPButton() }
    })()
    return pipFlight
  }

  async function togglePiP() {
    if (pipBusy) return
    if (pipActive) await exitPiP()
    else await enterPiP()
  }

  const onWindowBlur = () => {
    if (!disposed && Date.now() >= suppressAutomaticPiPUntil && App.name === 'player' && App.screen?.el === el) void enterPiP(true)
  }
  const onVisibilityChange = () => { if (document.hidden) onWindowBlur() }
  const removeWindowBlurListener = window.goTvDesktop.onWindowBlur(onWindowBlur)
  window.addEventListener('blur', onWindowBlur)
  document.addEventListener('visibilitychange', onVisibilityChange)

  function toggleAspect() {
    if (errorShown || disposed) return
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
    miniPlayControl.setState(paused ? 'Play' : 'Pause', paused ? miniPlayIcon : miniPauseIcon)
    volumeSlider.setValue(Math.round(volume * 100))
    muteB.setAttribute('aria-label', muted ? 'Unmute' : 'Mute')
    muteControl.setIcon(muted ? 'mute' : 'audio')
    playControl.setLabel(paused ? 'Play' : 'Pause')
    playControl.setIcon(paused ? 'play' : 'pause')
    updateNativeMediaSession()
  }

  function confirmJioPlayback() {
    const wasPlaying = jioPlaying
    jioPlaying = true
    loading.textContent = ''
    paused = false
    clearTimeout(jioFailureTimer)
    updatePiPButton()
    updateSoundControls()
    reportPlayback(true)
    if (!wasPlaying) updateNativeMediaSession(true)
    announceFallback()
  }

  async function checkJioPlayback(expected: number): Promise<boolean> {
    if (expected !== gen || disposed || errorShown || !embeddedPlayer) return false
    let state: JioPlayerState | null = null
    try { state = await window.goTvDesktop.getJioPlayerState(channels[index].id) }
    catch { /* a failed navigation may temporarily leave no media element */ }
    if (expected !== gen || disposed || errorShown) return false
    if (state?.mediaError) {
      const ch = channels[index]
      if (!retryJioDash(ch) && !retryJioHls(ch) && !fallbackToFree(ch)) showError('Playback interrupted', 'This stream stopped playing. Try again or choose another channel.')
      return false
    }
    if (jioHealth.stalled(state, Date.now())) {
      const ch = channels[index]
      if (!retryJioDash(ch) && !retryJioHls(ch) && !fallbackToFree(ch)) showError('Playback interrupted', 'This stream stopped playing. Try again or choose another channel.')
      return false
    }
    if (state) applyJioState(state)
    return state?.playing === true
  }

  function applyJioState(state: JioPlayerState) {
    if (errorShown || disposed || !state.ready) return
    if (state.playing) confirmJioPlayback()
    audControl.setDisabled(state.audios.length === 0)
    volume = state.volume
    muted = state.muted
    paused = state.paused
    updateSoundControls()
    labels()
  }

  async function controlJio(action: 'play' | 'pause' | 'volume' | 'mute' | 'quality' | 'audio' | 'aspect', value?: number | boolean | string) {
    const ch = channels[index]
    if (errorShown || disposed || !embeddedPlayer || ch.url) return
    try {
      const state = await window.goTvDesktop.controlJioPlayer(ch.id, action, value)
      if (channels[index].id === ch.id) applyJioState(state)
    } catch { /* the frame may still be loading or the channel may have changed */ }
  }

  async function togglePlayback() {
    if (errorShown || disposed) return
    paused = !paused; updateSoundControls(); bump()
    if (embeddedPlayer) await controlJio(paused ? 'pause' : 'play')
    else if (paused) video.pause()
    else void video.play().catch(() => { paused = true; updateSoundControls() })
  }
  video.addEventListener('play', () => { paused = false; updateSoundControls() })
  video.addEventListener('pause', () => { paused = true; updateSoundControls() })

  async function toggleMute() {
    if (errorShown || disposed) return
    muted = !muted; updateSoundControls(); bump()
    if (embeddedPlayer) await controlJio('mute', muted)
    else video.muted = muted
  }

  function changeVolume(value: number) {
    if (errorShown || disposed) return
    volume = value / 100
    if (volume > 0) muted = false
    updateSoundControls(); bump()
    if (embeddedPlayer) void controlJio('volume', volume)
    else { video.volume = volume; if (volume > 0) video.muted = false }
  }
  video.addEventListener('play', () => { if (!embeddedPlayer) { paused = false; updateSoundControls() } })
  video.addEventListener('pause', () => { if (!embeddedPlayer) { paused = true; updateSoundControls() } })
  video.addEventListener('loadeddata', updatePiPButton)
  video.addEventListener('emptied', updatePiPButton)
  el.addEventListener('pointermove', (event) => {
    if ((event.pointerType === 'mouse' || event.pointerType === 'pen') && Date.now() >= suppressPointerRevealUntil) reveal(false)
  })
  el.addEventListener('pointerdown', (event) => {
    if (panelOpen || errorShown) return
    const target = event.target
    if (target instanceof Element && target.closest('.btn, .panel, .player-error, .player-subscription, .player-toolbar-slot, .pip-active-screen, input, select, button')) return
    if (hudOn()) {
      suppressPointerRevealUntil = Date.now() + 300
      clearTimeout(hideTimer)
      hideHud()
    } else reveal(false)
  })
  el.addEventListener('dblclick', (event) => {
    if (panelOpen || errorShown) return
    if (event.target instanceof Element && event.target.closest('.btn, .panel, .player-error, .player-subscription, .player-toolbar-slot, .pip-active-screen, input, select, button')) return
    event.preventDefault()
    toggleAspect()
  })
  updateSoundControls()

  function notifyFallback(message: string) {
    if (!disposed) notifications.show(message)
  }
  function announceFallback() {
    if (!pendingFallbackNotice || disposed || errorShown) return
    notifications.show('Playing Go TV alternative', pendingFallbackNotice)
    pendingFallbackNotice = ''
  }

  function retryJioDash(ch: Channel): boolean {
    if (ch.url || attemptedJioDash.has(ch.id) || attemptedJioHls.has(ch.id) || disposed) return false
    attemptedJioDash.add(ch.id)
    clearTimeout(jioFailureTimer)
    // Ignore late events from the failed frame while opening its replacement.
    embeddedPlayer = false
    jioFrame.src = 'about:blank'
    void tune(index)
    return true
  }

  function retryJioHls(ch: Channel): boolean {
    if (ch.url || attemptedJioHls.has(ch.id) || disposed) return false
    attemptedJioHls.add(ch.id)
    clearTimeout(jioFailureTimer)
    void tune(index)
    return true
  }

  function fallbackToFree(ch: Channel, reason = 'Jio stream unavailable'): boolean {
    if (ch.url) return false
    const free = Catalog.freeTwinOf(ch.id)
    if (!free) return false
    clearTimeout(jioFailureTimer)
    channels[index] = free
    lastId = free.id
    activeFreeBackup = false
    pendingFallbackNotice = `${Catalog.label(free)} · ${reason}.`
    void tune(index)
    return true
  }

  async function tryAvailableFallback(ch: Channel, expectedGeneration: number): Promise<boolean> {
    if (expectedGeneration !== gen || channels[index].id !== ch.id) return false
    if (!ch.url) return retryJioHls(ch) || fallbackToFree(ch)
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
      pendingFallbackNotice = `${Catalog.label(ch)} · The primary stream is unavailable.`
      loading.textContent = 'Trying the Go TV backup…'
      video.style.display = ''
      engine.load(backup, resolved)
      freeFailureTimer = window.setTimeout(() => {
        if (expectedGeneration !== gen || !activeFreeBackup) return
        activeFreeBackup = false; freeBackupStarting = false
        showError('Channel unavailable', 'The backup stream couldn’t start. Try again in a moment.')
      }, 20_000)
      return true
    } catch {
      activeFreeBackup = false; freeBackupStarting = false
      pendingFallbackNotice = ''
      return false
    }
  }

  let lastTrackCheck = 0, trackCheckPending = false
  let reportedPlayback = ''
  function reportPlayback(playing: boolean) {
    if (!movablePlayerView || disposed || !channels[index]) return
    playing = playing && !errorShown
    const id = channels[index].id, key = id + ':' + playing
    if (key === reportedPlayback) return
    reportedPlayback = key
    void window.goTvDesktop.reportPlaybackStatus(id, playing).catch(() => { reportedPlayback = '' })
  }
  for (const event of ['playing', 'pause', 'waiting', 'ended', 'error', 'emptied']) {
    video.addEventListener(event, () => {
      if (!embeddedPlayer) reportPlayback(event === 'playing' && !video.paused && !video.ended && !video.error)
    })
  }
  const removePlayerMetricsListener = window.goTvDesktop.onPlayerMetrics((metrics) => {
    const ch = channels[index]
    if (disposed || errorShown || !ch || ch.url || !embeddedPlayer || metrics.channelId !== ch.id) return
    reportPlayback(metrics.state === 'playing')
    if (!trackCheckPending && Date.now() - lastTrackCheck > 3000) {
      lastTrackCheck = Date.now(); trackCheckPending = true
      const expected = gen
      void window.goTvDesktop.getJioPlayerState(ch.id).then(state => {
        if (!disposed && !errorShown && gen === expected && state.ready) audControl.setDisabled(state.audios.length === 0)
      }).catch(() => {}).finally(() => { trackCheckPending = false })
    }
    if (!volumeRange.matches(':active')) { volume = metrics.volume; muted = metrics.muted; updateSoundControls() }
    if (metrics.state === 'playing') {
      confirmJioPlayback()
    } else if (metrics.state === 'paused') {
      paused = true; updateSoundControls()
    } else if (metrics.state === 'error') {
      const expected = gen
      void checkJioPlayback(expected).then(playing => {
        if (playing || expected !== gen || disposed || errorShown) return
        clearTimeout(jioFailureTimer)
        if (!retryJioDash(ch) && !retryJioHls(ch) && !fallbackToFree(ch)) showError('Channel unavailable', 'We couldn’t connect to this channel. Try again or choose another channel.')
      })
    }
  })

  engine.onFirstFrame = () => {
    if (disposed || errorShown) return
    paused = false; updateSoundControls(); labels()
    updatePiPButton()
    loading.textContent = ''; video.style.opacity = '1'; Catalog.clearBad(channels[index].id); retries = 0; freeBackupStarting = false
    clearTimeout(freeFailureTimer)
    announceFallback()
  }
  engine.onTracks = () => labels()
  engine.onError = (msg) => {
    if (disposed || errorShown) return
    clearTimeout(freeFailureTimer)
    if (activeFreeBackup) {
      activeFreeBackup = false; freeBackupStarting = false
      showError('Channel unavailable', 'The backup stream is unavailable. Try again or choose another channel.')
      return
    }
    ready.delete(channels[index].id)
    if (retries++ < 2) { setMeta('Reconnecting…'); reveal(true); tune(index) }
    else {
      const ch = channels[index], g = gen
      void tryAvailableFallback(ch, g).then((switched) => {
        if (!switched && g === gen) { Catalog.markBad(ch.id); showError('Playback interrupted', 'This stream stopped playing. Try again or choose another channel.') }
      })
    }
  }

  // ---- hud
  const hudOn = () => !hud.classList.contains('hide')
  const HUD_IDLE_MS = document.documentElement.classList.contains('desktop-ui') ? 3_000 : 5_000
  function reveal(sticky: boolean) {
    clearTimeout(hideTimer); hud.classList.remove('hide')
    clearInterval(tickTimer); tickTimer = window.setInterval(progress, 15000)
    if (!sticky) hideTimer = window.setTimeout(hideHud, HUD_IDLE_MS)
  }
  function hideHud() {
    if (channelControls.matches(':hover') || channelControls.querySelector(':focus-visible')) {
      hideTimer = window.setTimeout(hideHud, HUD_IDLE_MS)
      return
    }
    if (!errorShown && !panelOpen) {
      hud.classList.add('hide')
      if (focused() && hud.contains(focused())) setFocus(null)
    }
  }
  function bump() { if (hudOn()) { clearTimeout(hideTimer); hideTimer = window.setTimeout(hideHud, HUD_IDLE_MS) } }
  function progress() {
    const pr = program
    if (pr) (bar.firstChild as HTMLElement).style.width = Math.max(0, Math.min(1, (Date.now() - pr.start) / Math.max(1, pr.end - pr.start))) * 100 + '%'
    if (!pr || Date.now() > pr.end) refreshGuide()
  }
  function setMeta(s: string) { pmeta.textContent = s }
  function labels() {
    previousChannelControl.setDisabled(index === 0)
    nextChannelControl.setDisabled(index === channels.length - 1)
    const ch = channels[index]
    const fav = Catalog.isFav(ch.id)
    favControl.setLabel(fav ? 'Favourited' : 'Favourite')
    favControl.setIcon(fav ? 'star' : 'starO')
    star.style.display = fav ? '' : 'none'
    if (errorShown) audControl.setDisabled(true)
    else if (!embeddedPlayer) audControl.setDisabled(engine.audios().length === 0)
    aspControl.setLabel(ASPECTS[aspect][1])
    ;(guideB as HTMLElement).style.display = ''
  }
  function showLoading() {
    const ch = channels[index]
    embeddedPlayer = !ch.url
    jioFrame.classList.add('hide')
    jioFrame.src = 'about:blank'
    video.style.display = ch.url ? '' : 'none'
    video.style.opacity = '0'
    jioPlaying = false; updatePiPButton()
    jioMediaDetailsKey = ''
    clear(logoSlot); logoSlot.appendChild(logoBox(ch, 64)); chName.textContent = Catalog.label(ch); chNum.textContent = String(Catalog.numberOf(ch))
    ptitle.textContent = Catalog.label(ch); setMeta('Loading…'); tStart.textContent = tEnd.textContent = ''; (bar.firstChild as HTMLElement).style.width = '0%'
    labels(); reveal(true); loading.textContent = 'Loading…'
    updateNativeMediaSession()
  }
  function showInfo(focusControls = false) {
    const ch = channels[index]
    clear(logoSlot); logoSlot.appendChild(logoBox(ch, 64)); chName.textContent = Catalog.label(ch); chNum.textContent = String(Catalog.numberOf(ch))
    ptitle.textContent = program ? program.title : Catalog.label(ch)
    setMeta([langName(ch.lang), ch.hd ? 'HD' : '', program ? 'Until ' + fmtTime(program.end) : '', upcoming ? 'Next: ' + upcoming.title : ''].filter(Boolean).join('  ·  '))
    tStart.textContent = program ? fmtTime(program.start) : ''; tEnd.textContent = program ? fmtTime(program.end) : ''
    timeRow.style.display = program ? '' : 'none'; progress(); labels(); reveal(false)
    if (focusControls) setFocus(playB)
  }

  // ---- panel (quality / audio)
  function openPanel(title: string, items: Array<{ label: string; sub: string; checked: boolean }>, pick: (i: number) => void) {
    optionMenu = title === 'Audio' ? 'Audio' : 'Quality'
    clearTimeout(hideTimer); panelOpen = true; el.classList.add('panel-open')
    reveal(true)
    ;(title === 'Audio' ? audControl : qualControl).show(items, pick)
  }
  function closePanel() {
    const returnTo = optionMenu === 'Audio' ? audB : qualB
    qualControl.close(); audControl.close()
    panelOpen = false; el.classList.remove('panel-open')
    if (!disposed) { reveal(false); setFocus(returnTo) }
  }
  async function openQuality() {
    if (errorShown || disposed) return
    if (embeddedPlayer) {
      const id = channels[index].id
      try {
        const state = await window.goTvDesktop.getJioPlayerState(id)
        if (disposed || errorShown || channels[index].id !== id) return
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
    const items = [{ label: 'Auto', sub: 'Adapts to your connection', checked: auto }].concat(lv.map((l) => ({ label: l.height ? l.height + 'p' : (l.bitrate / 1e6).toFixed(1) + ' Mbps', sub: l.height ? (l.bitrate / 1e6).toFixed(1) + ' Mbps' : '', checked: !auto && engine.fixedLevel === l.index })))
    openPanel('Quality', items, (i) => { engine.setLevel(i === 0 ? -1 : lv[i - 1].index); closePanel(); labels() })
  }
  async function openAudio() {
    if (errorShown || disposed) return
    if (embeddedPlayer) {
      const id = channels[index].id
      try {
        const state = await window.goTvDesktop.getJioPlayerState(id)
        if (disposed || errorShown || channels[index].id !== id) return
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

  function setSubscriptionRequired(required: boolean) {
    el.classList.toggle('subscription-required', required)
    el.classList.toggle('player-unavailable', errorShown)
    subscriptionNotice.classList.toggle('hide', !required)
    for (const control of [playControl, muteControl, qualControl, aspControl, pipControl]) control.setDisabled(errorShown)
    volumeSlider.setDisabled(errorShown)
    audControl.setDisabled(true)
  }
  function stopForNotice() {
    errorShown = true
    reportPlayback(false)
    qualControl.close(); audControl.close(); audControl.setDisabled(true)
    notifications.dismiss(); pendingFallbackNotice = ''
    clearTimeout(jioFailureTimer); clearInterval(jioStateTimer); clearTimeout(freeFailureTimer); clearTimeout(hideTimer)
    engine.stop(); jioPlaying = false; paused = true
    jioFrame.src = 'about:blank'; jioFrame.classList.add('hide')
    loading.textContent = ''
    panelOpen = false; el.classList.remove('panel-open')
    updateSoundControls()
    if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'none'
  }
  function showSubscriptionRequired() {
    stopForNotice()
    setSubscriptionRequired(true)
    errCard.classList.add('hide')
    reveal(true)
    setFocus(browseChannels.button)
  }
  function showError(t: string, m: string) {
    stopForNotice()
    setSubscriptionRequired(false)
    errTitle.textContent = t; errMsg.textContent = m; errCard.classList.remove('hide')
    reveal(true)
    setFocus(retryB)
  }
  function hideError() {
    if (errorShown && focused() && el.contains(focused())) setFocus(null)
    errorShown = false; errCard.classList.add('hide')
    setSubscriptionRequired(false)
  }

  // ---- playback
  async function tune(i: number) {
    if (i < 0 || i >= channels.length) return
    notifications.dismiss()
    qualControl.close(); audControl.close(); panelOpen = false; el.classList.remove('panel-open')
    audControl.setDisabled(true)
    jioHealth.reset()
    const tuningGeneration = ++gen
    await exitPiP()
    if (tuningGeneration !== gen || disposed) return
    if (frameLoadHandler) { jioFrame.removeEventListener('load', frameLoadHandler); frameLoadHandler = null }
    index = i
    reportPlayback(false)
    const ch = channels[index]; const g = gen
    clearTimeout(jioFailureTimer); clearInterval(jioStateTimer); jioPlaying = false
    clearTimeout(freeFailureTimer)
    if (ch.id !== lastId) { retries = 0; activeFreeBackup = false; freeBackupStarting = false; pendingFallbackNotice = ''; aspect = aspect } // new channel: fresh retry budget
    hideError(); lastId = ch.id; program = null; upcoming = null; lastGuideCheck = 0
    showLoading()
    let accessDenied = false
    try {
      if (!ch.url && ch.premium) {
        // The provider still enforces access; check the UI status alongside playback.
        void checkJioPremiumEntitlement(ch).catch(() => 'unknown' as const).then(entitlement => {
          if (g !== gen || disposed) return
          if (entitlement === 'not-entitled') {
            accessDenied = true
            clearTimeout(jioFailureTimer)
            engine.stop()
            jioFrame.src = 'about:blank'
            if (!fallbackToFree(ch, 'Not included in your Jio plan')) showSubscriptionRequired()
          }
        })
      }
      const cached = ready.get(ch.id); ready.delete(ch.id)
      const r = cached && Date.now() - cached.at < 90_000 ? cached : await resolve(ch)
      if (g !== gen || accessDenied || disposed) return
      program = r.cur; upcoming = r.nxt; Catalog.pushRecent(selectedChannelIds[index], ch.id)
      updateNativeMediaSession()
      refreshGuide()
      if (r.embedded) {
        engine.stop()
        video.style.display = 'none'
        embeddedPlayer = true
        jioFrame.classList.remove('hide')
        loading.textContent = 'Opening channel…'
        frameLoadHandler = () => {
          if (g !== gen || accessDenied || disposed) return
          try { if (jioFrame.contentWindow?.location.href === 'about:blank') return } catch { /* cross-origin player */ }
          void (async () => {
            for (let attempt = 0; attempt < 16 && g === gen; attempt++) {
              try {
                const state = await window.goTvDesktop.getJioPlayerState(ch.id)
                if (g !== gen || accessDenied || disposed) return
                if (state.ready) {
                  await controlJio('volume', volume)
                  await controlJio('mute', muted)
                  await controlJio('aspect', ASPECTS[aspect][0])
                  await controlJio('play')
                  updateNativeMediaSession(true)
                  return
                }
              } catch { /* the player frame is not ready yet */ }
              await new Promise((resolve) => window.setTimeout(resolve, 250))
            }
          })()
        }
        jioFrame.addEventListener('load', frameLoadHandler)
        const playerUrl = await window.goTvDesktop.getPlayerUrl(ch.id, preferredJioAudioLanguages(ch), attemptedJioHls.has(ch.id) ? 'hls' : 'dash')
        if (g !== gen || accessDenied || disposed) return
        jioFrame.src = playerUrl
        jioStateTimer = window.setInterval(() => {
          if (jioStatePending || g !== gen) return
          jioStatePending = true
          void checkJioPlayback(g).finally(() => { jioStatePending = false })
        }, 2000)
        jioFailureTimer = window.setTimeout(async () => {
          if (g !== gen || !embeddedPlayer || jioPlaying) return
          // Recheck the media element before interrupting a stream: metrics can be missed.
          if (await checkJioPlayback(g) || g !== gen || disposed || errorShown || jioPlaying) return
          if (!retryJioHls(ch) && !fallbackToFree(ch)) showError('Channel unavailable', 'We couldn’t connect to this channel. Try again in a moment.')
        }, 30_000)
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
              if (!switched && g === gen && !activeFreeBackup) showError('Channel unavailable', 'We couldn’t connect to this channel. Try again in a moment.')
            })
          }, 25_000)
        }
      }
      showInfo()
      prefetch(index + 1); prefetch(index - 1)
    } catch (e) {
      if (g !== gen || accessDenied || disposed) return
      if (await tryAvailableFallback(ch, g)) return
      const msg = String((e as Error).message || '')
      showError(msg.includes('419') && !ch.url ? 'Sign in again' : 'Channel unavailable',
        msg.includes('419') && !ch.url
          ? 'Your Jio session has expired. Sign in again from the account menu.'
          : 'This channel can’t be played right now. Try again or choose another channel.')
    }
  }
  /** Warms the next/previous Jio channel so a channel change doesn't wait on two round trips. */
  function prefetch(i: number) {
    if (i < 0 || i >= channels.length) return
    const ch = channels[i]
    const hit = ready.get(ch.id)
    if (ch.url || (hit && Date.now() - hit.at < 60_000)) return
    ready.forEach((v, k) => { if (Date.now() - v.at > 90_000) ready.delete(k) })
    resolve(ch).then((r) => ready.set(ch.id, r)).catch(() => {})
  }

  tune(index)
  updatePiPButton()

  return {
    el,
    mount() { applyAspect() },
    beforeLeave: async (next) => { if (pipStopping) return; if (next === 'player') await exitPiP(); else await enterPiP(true) },
    keepAlive: () => pipActive,
    unmount() { disposed = true; gen++; if ('mediaSession' in navigator) { navigator.mediaSession.metadata = null; navigator.mediaSession.playbackState = 'none' } if (pipActive) void exitPiP(); window.removeEventListener('message', onJioPiPMessage); removePiPClosedListener(); removePiPReturnListener(); removePiPHoverListener(); window.removeEventListener('blur', onWindowBlur); removeWindowBlurListener(); document.removeEventListener('visibilitychange', onVisibilityChange); window.removeEventListener('pointerleave', onMiniPointerLeave); window.removeEventListener('pointerenter', revealMiniControls); window.removeEventListener('pointermove', revealMiniControls); window.removeEventListener('pointerdown', revealMiniControls); window.removeEventListener('keydown', revealMiniControls); miniControls.removeEventListener('focusin', revealMiniControls); miniControls.removeEventListener('focusout', onMiniFocusOut); if (aspectFullscreen) { aspectFullscreen = false; ++fullscreenGeneration; fullscreenUpdate = fullscreenUpdate.then(() => window.goTvDesktop.setFullscreen(false)).catch(() => {}) } if (frameLoadHandler) jioFrame.removeEventListener('load', frameLoadHandler); engine.stop(); jioFrame.src = 'about:blank'; clear(hud); clearTimeout(hideTimer); clearTimeout(jioFailureTimer); clearInterval(jioStateTimer); clearTimeout(freeFailureTimer); notifications.dispose(); removePlayerMetricsListener(); clearInterval(tickTimer) },
    onBack() {
      if (panelOpen) { closePanel(); return true }
      if (errorShown) { leave(); return true }
      if (hudOn()) { clearTimeout(hideTimer); hideHud(); return true }
      leave(); return true
    },
    onKey(a) {
      if (errorShown) {
        if (a.type === 'chUp' || a.type === 'chDown' || (a.type === 'dir' && (a.dir === 'up' || a.dir === 'down'))) {
          void tune(index + (a.type === 'chUp' || (a.type === 'dir' && a.dir === 'up') ? -1 : 1))
          return true
        }
        return false // keep the error buttons available for other keys
      }
      if (panelOpen) return false // let the sheet handle focus
      if (focused() === volumeRange && a.type === 'dir' && (a.dir === 'left' || a.dir === 'right')) {
        changeVolume(Math.max(0, Math.min(100, volume * 100 + (a.dir === 'right' ? 5 : -5))))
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
