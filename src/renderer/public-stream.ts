import Hls from 'hls.js'
import type shaka from 'shaka-player/dist/shaka-player.dash'
import { detectStreamFormat } from './stream-format'
import { filterMisalignedDashVariants } from './dash-manifest'

let dashRuntime: Promise<typeof shaka> | null = null
function loadDash(): Promise<typeof shaka> {
  if (!dashRuntime) dashRuntime = new Promise<typeof shaka>((resolve, reject) => {
    const script = document.createElement('script')
    script.src = new URL('shaka-player.dash.js', document.baseURI).href
    script.onload = () => {
      const runtime = (window as unknown as { shaka: typeof shaka }).shaka
      if (!runtime?.Player) { script.remove(); reject(new Error('DASH player unavailable')); return }
      runtime.polyfill.installAll()
      resolve(runtime)
    }
    script.onerror = () => { script.remove(); reject(new Error('DASH player unavailable')) }
    document.head.append(script)
  }).catch(error => { dashRuntime = null; throw error })
  return dashRuntime
}

/** Public streams share one engine across the full player, hover previews and PiP. */
export class PublicStream {
  hls: Hls | null = null
  dash: shaka.Player | null = null
  onError: (message: string) => void = () => {}
  onTracks: () => void = () => {}
  private generation = 0
  private request: AbortController | null = null
  private teardown: Promise<unknown> = Promise.resolve()
  private failed = false
  private active = false
  private manualHeight = -1

  constructor(private video: HTMLVideoElement, private preview = false, private worker = true) {
    video.addEventListener('error', () => {
      if (this.active && video.error && !this.hls && !this.dash) this.fail('media error ' + video.error.code)
    })
  }

  private fail(message: string) {
    if (!this.active || this.failed) return
    this.failed = true
    this.onError(message)
  }

  async load(url: string) {
    this.stop()
    const generation = this.generation
    this.active = true; this.failed = false; this.manualHeight = -1
    const request = this.request = new AbortController()
    const current = () => generation === this.generation && !request.signal.aborted
    try {
      const [format] = await Promise.all([detectStreamFormat(url, request.signal), this.teardown])
      if (!current()) return
      if (format === 'dash') {
        const runtime = await loadDash()
        if (!current()) return
        const player = this.dash = new runtime.Player()
        player.configure({
          manifest: { dash: { manifestPreprocessorTXml: filterMisalignedDashVariants } },
          streaming: { bufferingGoal: this.preview ? 8 : 20, bufferBehind: this.preview ? 0 : 10, rebufferingGoal: 2 },
          ...(this.preview ? { abr: { restrictions: { maxHeight: 480 } } } : {}),
        })
        player.addEventListener('error', event => {
          const detail = (event as unknown as { detail: { severity: number; code: number } }).detail
          if (current() && detail?.severity === 2) this.fail('DASH playback error ' + detail.code)
        })
        for (const event of ['trackschanged', 'adaptation', 'variantchanged']) {
          player.addEventListener(event, () => { if (current()) this.onTracks() })
        }
        await player.attach(this.video)
        if (!current()) return
        await player.load(url, undefined, 'application/dash+xml')
        if (!current()) return
        this.onTracks()
      } else if (format === 'hls' && Hls.isSupported()) {
        const hls = this.hls = new Hls({ enableWorker: this.worker, startFragPrefetch: !this.preview, maxBufferLength: this.preview ? 8 : 30, backBufferLength: this.preview ? 0 : 10 })
        hls.on(Hls.Events.MANIFEST_PARSED, (_event, data) => {
          if (!current()) return
          if (this.preview) {
            let cap = -1
            data.levels.forEach((level, index) => { if (level.height && level.height <= 480 && (cap < 0 || level.height >= data.levels[cap].height)) cap = index })
            if (cap >= 0) hls.autoLevelCapping = cap
          }
          this.onTracks()
          void this.video.play().catch(() => {})
        })
        for (const event of [Hls.Events.AUDIO_TRACKS_UPDATED, Hls.Events.AUDIO_TRACK_SWITCHED, Hls.Events.LEVEL_SWITCHED]) {
          hls.on(event, () => { if (current()) this.onTracks() })
        }
        hls.on(Hls.Events.ERROR, (_event, data) => {
          if (!current() || !data.fatal) return
          this.fail(/Unsupported HEVC in M2TS/i.test(data.error?.message || '') ? 'unsupported HEVC in MPEG-TS' : data.details)
        })
        hls.loadSource(url); hls.attachMedia(this.video)
      } else this.video.src = url
      if (current()) void this.video.play().catch(() => {})
    } catch (error) {
      if (current()) this.fail('Could not open this stream')
    }
  }

  stop() {
    this.generation++; this.active = false
    this.request?.abort(); this.request = null
    this.hls?.destroy(); this.hls = null
    const dash = this.dash; this.dash = null
    // A retiring DASH player must finish detaching before another load attaches.
    if (dash) this.teardown = Promise.all([this.teardown, dash.destroy().catch(() => {})])
    this.video.pause(); this.video.removeAttribute('src'); this.video.load()
  }

  levels() {
    const seen = new Set<number>()
    if (this.hls) return this.hls.levels.map((level, index) => ({ index, height: level.height, bitrate: level.bitrate })).filter(level => {
      const key = level.height || level.bitrate
      if (seen.has(key)) return false
      seen.add(key); return true
    })
    return (this.dash?.getVariantTracks() || []).filter(track => {
      if (!track.height || seen.has(track.height)) return false
      seen.add(track.height); return true
    }).map(track => ({ index: track.height!, height: track.height!, bitrate: track.bandwidth || 0 }))
  }
  get autoLevel() { return this.hls ? this.hls.autoLevelEnabled : this.manualHeight < 0 }
  get fixedLevel() { return this.hls ? this.hls.currentLevel : this.manualHeight }
  get levelHeight() {
    return this.hls ? this.hls.levels[this.hls.currentLevel]?.height || 0 : this.dash?.getVariantTracks().find(track => track.active)?.height || 0
  }
  setLevel(index: number) {
    if (this.hls) this.hls.currentLevel = index
    else if (this.dash) {
      this.manualHeight = index
      this.dash.configure({ abr: { enabled: index < 0 } })
      if (index >= 0) {
        const tracks = this.dash.getVariantTracks(), active = tracks.find(track => track.active)
        const track = tracks.find(track => track.height === index && track.language === active?.language) || tracks.find(track => track.height === index)
        if (track) this.dash.selectVariantTrack(track, true)
      }
    }
    this.onTracks()
  }
  audios() {
    if (this.hls) return this.hls.audioTracks.map((track, index) => ({ index, name: track.name || track.lang || '', key: track.lang || track.name || '', selected: index === this.hls!.audioTrack }))
    return (this.dash?.getAudioTracks() || []).map((track, index) => ({ index, name: track.label || track.language || '', key: track.language || track.label || '', selected: track.active }))
  }
  setAudio(index: number) {
    if (this.hls) this.hls.audioTrack = index
    else {
      const track = this.dash?.getAudioTracks()[index]
      if (track) this.dash?.selectAudioTrack(track)
      if (this.manualHeight >= 0) this.setLevel(this.manualHeight)
    }
  }
}
