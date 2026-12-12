import Hls from 'hls.js'
import * as Api from './api'
import { Epg } from './catalog'
import { Platform } from './platform'
import { Store } from './store'
import { LANG_CODES, type Channel, type Play, type Program } from './types'

/** Stream lookup and playback (port of Streams.kt + the player/preview wiring). Jio HLS goes through hls.js; free streams use the TV's own player. */

export interface Resolved { cur: Program | null; nxt: Program | null; play: Play; at: number; embedded?: boolean }

/** Looks up the guide and stream URL for [ch]. Free channels play their own URL. */
export async function resolve(ch: Channel): Promise<Resolved> {
  if (ch.url) return { cur: null, nxt: null, play: { url: ch.url, dash: ch.url.split('?')[0].slice(-4) === '.mpd', license: '' }, at: Date.now() }
  // Programme metadata must never delay opening a live stream.
  const epg = Epg.cached(ch.id) || []
  const cur = Epg.now(epg)
  const play = await Api.streamUrl(ch, cur)
  return { cur, nxt: Epg.next(epg), play, at: Date.now(), embedded: true }
}

/** Jio puts a token in the master playlist URL and wants it on every later request; browsers can't replay the CDN cookie, but the raw token works as a query. */
export const tokenOf = (url: string) => { const m = /[?&]__hdnea__=([^&]+)/.exec(url); return m ? m[1] : '' }
export const withToken = (u: string, tok: string) => (tok && u.indexOf('__hdnea__') < 0 ? u + (u.indexOf('?') < 0 ? '?' : '&') + '__hdnea__=' + tok : u)

function hlsErrorSummary(data: { details: string; error?: Error; response?: { code?: number } }): string {
  // hls.js cannot demux HEVC carried in MPEG-TS; its generic internalException
  // hides the useful reason. Do not include raw URLs or response bodies here.
  if (/Unsupported HEVC in M2TS/i.test(data.error?.message || '')) return 'unsupported HEVC in MPEG-TS'
  return data.details + (data.response?.code ? ' ' + data.response.code : '')
}

function b64ToBuf(b64: string): ArrayBuffer {
  const bin = atob(b64); const u = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i)
  return u.buffer
}

export interface Level { index: number; height: number; bitrate: number }
export interface AudioOpt { index: number; name: string; key: string; selected: boolean }

export class Engine {
  hls: Hls | null = null
  gen = 0
  ch: Channel | null = null
  onFirstFrame: (() => void) | null = null
  onError: ((msg: string) => void) | null = null
  onTracks: (() => void) | null = null
  private audioApplied = ''

  constructor(public video: HTMLVideoElement, private preview = false) {
    video.addEventListener('playing', () => { if (this.onFirstFrame) this.onFirstFrame() })
    video.addEventListener('error', () => { if (this.ch && this.ch.url && this.onError) this.onError('media error ' + (video.error ? video.error.code : '')) })
  }

  load(ch: Channel, r: Resolved) {
    this.stop(); this.ch = ch; this.audioApplied = ''
    const g = this.gen
    const v = this.video
    v.muted = this.preview
    if (r.play.dash) { if (this.onError) this.onError('This channel uses DRM playback, which is not supported on this TV yet.'); return }
    if (ch.url) { // third-party streams use hls.js for HLS because Chromium on macOS has no reliable native HLS path.
      if (/\.m3u8(?:$|[?#])/i.test(r.play.url) && Hls.isSupported()) {
        const hls = new Hls({ enableWorker: true, startFragPrefetch: !this.preview, maxBufferLength: this.preview ? 8 : 30, backBufferLength: this.preview ? 0 : 10 })
        this.hls = hls
        if (this.preview) hls.on(Hls.Events.MANIFEST_PARSED, (_event, data) => {
          let cap = -1
          data.levels.forEach((level, index) => { if (level.height && level.height <= 480 && (cap < 0 || level.height >= data.levels[cap].height)) cap = index })
          if (cap >= 0) hls.autoLevelCapping = cap
        })
        hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, () => { this.applyAudio(); if (this.onTracks) this.onTracks() })
        hls.on(Hls.Events.LEVEL_SWITCHED, () => { if (this.onTracks) this.onTracks() })
        hls.on(Hls.Events.ERROR, (_e, d) => { if (d.fatal && g === this.gen && this.onError) this.onError(hlsErrorSummary(d)) })
        hls.loadSource(r.play.url); hls.attachMedia(v); v.play().catch(() => {})
      } else { v.src = r.play.url; v.play().catch(() => {}) }
      return
    }
    const tok = tokenOf(r.play.url)
    const Base = (Hls as any).DefaultConfig.loader
    const chId = ch.id
    class KeyLoader extends Base {
      load(context: any, config: any, callbacks: any) {
        if (!Platform.hasService || String(context.url).indexOf('.pkey') < 0) return super.load(context, config, callbacks)
        const t0 = performance.now()
        Platform.luna('fetchBytes', { url: context.url, headers: Api.authHeaders(chId, 0) }).then((res) => {
          if (!res.returnValue || res.status !== 200 || !res.base64) throw new Error('key HTTP ' + (res.status || res.errorText))
          const data = b64ToBuf(res.base64); const t1 = performance.now()
          callbacks.onSuccess({ url: context.url, data }, { aborted: false, loaded: data.byteLength, retry: 0, total: data.byteLength, chunkCount: 1, bwEstimate: 0, loading: { start: t0, first: t1, end: t1 }, parsing: { start: t1, end: t1 }, buffering: { start: 0, first: 0, end: 0 } }, context, null)
        }).catch((e) => callbacks.onError({ code: 0, text: String(e && e.message) }, context, null, {}))
      }
    }
    const hls = new Hls({
      loader: KeyLoader as any, enableWorker: true, startFragPrefetch: true,
      maxBufferLength: this.preview ? 8 : 30, backBufferLength: 10,
      xhrSetup: (xhr: XMLHttpRequest, u: string) => {
        if (u.indexOf('.pkey') >= 0) { // the stream key: webOS fetches it through the helper service; Tizen has none, so send the headers from the page (best effort, see docs/tizen-install.md)
          if (Platform.isTizen) { const hd = Api.authHeaders(chId, 0); Object.keys(hd).forEach((k) => { try { xhr.setRequestHeader(k, String(hd[k])) } catch { /* forbidden header: the TV sets its own */ } }) }
          return
        }
        if (tok && u.indexOf('__hdnea__') < 0) xhr.open('GET', withToken(u, tok), true)
      },
    })
    this.hls = hls
    hls.on(Hls.Events.MANIFEST_PARSED, (_e, d) => {
      if (!this.preview) return
      let cap = -1
      d.levels.forEach((l, i) => { if (l.height && l.height <= 480 && (cap < 0 || l.height >= d.levels[cap].height)) cap = i })
      if (cap >= 0) hls.autoLevelCapping = cap
    })
    hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, () => { this.applyAudio(); if (this.onTracks) this.onTracks() })
    hls.on(Hls.Events.LEVEL_SWITCHED, () => { if (this.onTracks) this.onTracks() })
    hls.on(Hls.Events.ERROR, (_e, d) => { if (d.fatal && g === this.gen && this.onError) this.onError(hlsErrorSummary(d)) })
    hls.loadSource(r.play.url); hls.attachMedia(v)
    v.play().catch(() => {})
  }

  stop() {
    this.gen++
    this.ch = null
    if (this.hls) { try { this.hls.destroy() } catch { /* ignore */ } this.hls = null }
    const v = this.video
    v.pause(); v.removeAttribute('src'); try { v.load() } catch { /* ignore */ }
  }

  // ---- quality
  levels(): Level[] {
    if (!this.hls) return []
    const seen: { [h: string]: boolean } = {}; const out: Level[] = []
    this.hls.levels.forEach((l, i) => { const k = String(l.height || l.bitrate); if (!seen[k]) { seen[k] = true; out.push({ index: i, height: l.height || 0, bitrate: l.bitrate || 0 }) } })
    return out.sort((a, b) => b.height - a.height || b.bitrate - a.bitrate)
  }
  /** -1 = Auto. */
  get fixedLevel(): number { return this.hls ? this.hls.currentLevel === this.hls.loadLevel && !(this.hls as any).autoLevelEnabled ? this.hls.currentLevel : -1 : -1 }
  setLevel(i: number) { if (this.hls) this.hls.currentLevel = i }
  get autoLevel(): boolean { return this.hls ? !!(this.hls as any).autoLevelEnabled : true }
  get levelHeight(): number { return this.hls && this.hls.currentLevel >= 0 && this.hls.levels[this.hls.currentLevel] ? this.hls.levels[this.hls.currentLevel].height : 0 }

  // ---- audio
  audios(): AudioOpt[] {
    if (!this.hls) return []
    const sel = this.hls.audioTrack
    return this.hls.audioTracks.map((t: any, i: number) => ({ index: i, name: knownLanguageName(t.name) || knownLanguageName(t.lang) || t.name || t.lang || 'Track ' + (i + 1), key: t.lang || t.name || '', selected: i === sel }))
  }
  setAudio(i: number) { if (this.hls) this.hls.audioTrack = i }

  /** Re-selects the audio language the user last chose on this channel; with no choice, prefers the channel's own language, then the chosen ones. */
  private applyAudio() {
    const ch = this.ch; if (!ch || !this.hls || this.audioApplied === ch.id) return
    const opts = this.audios(); if (!opts.length) return
    this.audioApplied = ch.id
    const saved = Store.audioPref(ch.id)
    let pick = saved ? opts.find((o) => o.key.toLowerCase() === saved.toLowerCase()) : undefined
    if (!pick) {
      for (const code of preferredAudioLanguages(ch)) {
        pick = opts.find((o) => matchesLanguage(o.key, code) || matchesLanguage(o.name, code))
        if (pick) break
      }
    }
    if (pick && !pick.selected) this.setAudio(pick.index)
  }
}

const AUDIO_ALIASES: Record<string, string[]> = {
  hi: ['hi', 'hin', 'hindi'], en: ['en', 'eng', 'english'], mr: ['mr', 'mar', 'marathi'],
  pa: ['pa', 'pan', 'pun', 'punjabi'], ur: ['ur', 'urd', 'urdu'], bn: ['bn', 'ben', 'bengali'],
  ml: ['ml', 'mal', 'malayalam'], ta: ['ta', 'tam', 'tamil'], te: ['te', 'tel', 'telugu'],
  gu: ['gu', 'guj', 'gujarati'], or: ['or', 'ori', 'odia', 'oriya'], bho: ['bho', 'bhojpuri'],
  kn: ['kn', 'kan', 'kannada'], as: ['as', 'asm', 'assamese'], ne: ['ne', 'nep', 'nepali'], fr: ['fr', 'fra', 'fre', 'french'],
}

function normalizedLanguage(value: string): string { return value.toLowerCase().split(/[-_]/)[0].replace(/[^a-z]/g, '') }

function matchesLanguage(value: string, code: string): boolean {
  const normalized = normalizedLanguage(value)
  const aliases = AUDIO_ALIASES[code] || [code]
  return aliases.some((alias) => normalized === alias || normalized.startsWith(alias))
}

/** Preferred audio order: saved per-channel choice, explicit channel label, Jio channel language, known Hindi feeds, then system locale. */
export function preferredAudioLanguages(ch: Channel): string[] {
  const saved = Store.audioPref(ch.id)
  const fromName = /\bhindi\b/i.test(ch.name) ? 'hi' : /\benglish\b/i.test(ch.name) ? 'en' : ''
  // These Jio feeds expose Hindi alongside English even when the catalogue row
  // labels the channel as English. Prefer the Indian-language broadcast by default.
  const knownHindiFeed = /\bhistory\s*tv18?\b/i.test(ch.name) ? 'hi' : ''
  const system = (navigator.languages?.length ? navigator.languages : [navigator.language])
    .map((language) => normalizedLanguage(language)).filter(Boolean)
  return Array.from(new Set([
    ...(saved ? [normalizedLanguage(saved)] : []),
    ...(fromName ? [fromName] : []),
    ...(knownHindiFeed ? [knownHindiFeed] : []),
    ...(ch.lang > 0 && LANG_CODES[ch.lang] ? [LANG_CODES[ch.lang]] : []),
    ...system,
  ]))
}

export function hasTravelxpJioAudioQuirk(ch: Channel): boolean {
  return ch.id === '164' || ch.id === '562'
}

/** The two Travelxp streams announce English and Hindi opposite to the audio they carry. */
export function travelxpAudioDisplay(ch: Channel, label: string, language: string): { label: string; sub: string } {
  const sub = language && language !== label ? language.toUpperCase() : ''
  if (!hasTravelxpJioAudioQuirk(ch)) return { label, sub }
  const source = matchesLanguage(label, 'hi') ? 'hi' : matchesLanguage(label, 'en') ? 'en'
    : matchesLanguage(language, 'hi') ? 'hi' : matchesLanguage(language, 'en') ? 'en' : ''
  return source ? { label: source === 'hi' ? 'English' : 'Hindi', sub: '' } : { label, sub }
}

/** Show readable language names in the shared audio menu while preserving source track ids. */
export function audioTrackDisplay(ch: Channel, label: string, language: string): { label: string; sub: string } {
  const corrected = travelxpAudioDisplay(ch, label, language)
  if (hasTravelxpJioAudioQuirk(ch) && corrected.label !== label) return corrected
  const fromLabel = knownLanguageName(label)
  if (fromLabel) return { label: fromLabel, sub: '' }
  const fromCode = knownLanguageName(language)
  const detail = label && !/^(?:audio|track|language)\s*\d+$/i.test(label) ? label : ''
  return { label: fromCode || label || language || 'Audio', sub: fromCode ? detail : '' }
}

/** Persist the source track identity even though its displayed language is corrected. */
export function travelxpSourceAudioCode(ch: Channel, label: string, language: string): string {
  if (!hasTravelxpJioAudioQuirk(ch)) return language
  return matchesLanguage(language, 'hi') ? 'hi' : matchesLanguage(language, 'en') ? 'en'
    : matchesLanguage(label, 'hi') ? 'hi' : matchesLanguage(label, 'en') ? 'en' : language
}

/** Save the source language code, then restore that exact track on the next visit. */
export function preferredJioAudioLanguages(ch: Channel): string[] {
  const preferences = preferredAudioLanguages(ch)
  if (!hasTravelxpJioAudioQuirk(ch)) return preferences
  const saved = Store.audioPref(ch.id)
  const selectedSource = matchesLanguage(saved, 'hi') ? 'hi' : matchesLanguage(saved, 'en') ? 'en' : ''
  const channelDefault = ch.id === '164' ? 'hi' : 'en'
  return Array.from(new Set([selectedSource, channelDefault].filter(Boolean)))
}

const LANG_NAMES: Record<string, string> = {
  hi: 'Hindi', hin: 'Hindi', en: 'English', eng: 'English', ta: 'Tamil', tam: 'Tamil',
  te: 'Telugu', tel: 'Telugu', ml: 'Malayalam', mal: 'Malayalam', kn: 'Kannada', kan: 'Kannada',
  mr: 'Marathi', mar: 'Marathi', bn: 'Bengali', ben: 'Bengali', gu: 'Gujarati', guj: 'Gujarati',
  pa: 'Punjabi', pan: 'Punjabi', ur: 'Urdu', urd: 'Urdu', or: 'Odia', ori: 'Odia',
  as: 'Assamese', asm: 'Assamese', ne: 'Nepali', nep: 'Nepali', fr: 'French', fra: 'French', fre: 'French',
  bho: 'Bhojpuri', es: 'Spanish', spa: 'Spanish', de: 'German', deu: 'German', ger: 'German',
  ar: 'Arabic', ara: 'Arabic', zh: 'Chinese', zho: 'Chinese', chi: 'Chinese', ja: 'Japanese', jpn: 'Japanese',
  ko: 'Korean', kor: 'Korean', ru: 'Russian', rus: 'Russian', pt: 'Portuguese', por: 'Portuguese',
}
const LANGUAGE_DISPLAY = new Intl.DisplayNames(['en'], { type: 'language' })
function knownLanguageName(value: string | undefined): string {
  if (!value) return ''
  const raw = value.trim()
  const code = raw.toLowerCase().split(/[-_]/)[0]
  if (LANG_NAMES[code]) return LANG_NAMES[code]
  const full = Object.values(LANG_NAMES).find((name) => name.toLowerCase() === code)
  if (full) return full
  if (/^[a-z]{2,3}$/.test(code)) {
    const name = LANGUAGE_DISPLAY.of(code)
    if (name && name.toLowerCase() !== code) return name
  }
  return ''
}
export function langName(code: string | undefined): string { return knownLanguageName(code) || (code && code.length <= 3 ? code.toUpperCase() : code || '') }
