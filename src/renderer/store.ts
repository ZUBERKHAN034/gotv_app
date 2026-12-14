/** Everything persisted on the TV: session, favourites, choices. localStorage, with an in-memory fallback if it is unavailable. */
import { migrateValidatedUrl, presetUrl } from './playlist-sources'

const mem: Record<string, string> = {}
let ls: Storage | null = null
try { ls = window.localStorage; ls.setItem('__t', '1'); ls.removeItem('__t') } catch { ls = null }

const get = (k: string): string => (ls ? ls.getItem(k) : mem[k]) || ''
const set = (k: string, v: string) => { if (ls) ls.setItem(k, v); else mem[k] = v }
const del = (k: string) => { if (ls) ls.removeItem(k); else delete mem[k] }

export const DEFAULT_PLAYLIST = presetUrl('validated', 'in')

function randomId(): string {
  const a = new Uint8Array(8)
  ;(window.crypto || (window as any).msCrypto).getRandomValues(a)
  return Array.from(a, (b) => ('0' + b.toString(16)).slice(-2)).join('')
}

export const Store = {
  get deviceId(): string { let d = get('deviceId'); if (!d) { d = randomId(); set('deviceId', d) } return d },
  get sso() { return get('sso') }, get auth() { return get('auth') }, get lb() { return get('lb') }, get refresh() { return get('refresh') },
  get uniqueId() { return get('uniqueId') }, get subscriberId() { return get('subscriberId') }, get uid() { return get('uid') },
  setAuth(a: string) { set('auth', a) },
  get jioConnected() { return this.sso !== '' || get('desktopJioConnected') === '1' },
  get loggedIn() { return this.jioConnected && get('jioGuestMode') !== '1' },
  get freeOnly() { return get('freeOnly') === '1' },
  set freeOnly(v: boolean) { if (v) set('freeOnly', '1'); else del('freeOnly') },
  /** Version of the disclaimer the user accepted (0 = never). */
  get disclaimerV() { return Number(get('disclaimerV') || 0) },
  set disclaimerV(v: number) { set('disclaimerV', String(v)) },
  get hasAccess() { return this.loggedIn || this.freeOnly },
  /** Local display identity, shared across Guest and Jio modes. */
  get displayName() { return get('displayName') },
  set displayName(value: string) { set('displayName', value.replace(/\s+/g, ' ').trim().slice(0, 40)) },
  get countryDone() { return get('countryDone') === '1' },
  get countryCode() { return get('countryCode') || 'in' },
  get jioAvailable() { return this.countryCode === 'in' },
  setCountry(code: string) { set('countryCode', code); set('countryDone', '1') },
  save(s: { sso: string; auth: string; refresh: string; lb: string; uniqueId: string; subscriberId: string; uid: string }) {
    for (const k of Object.keys(s) as Array<keyof typeof s>) set(k, s[k])
  },
  clear() { del('sso'); del('auth'); del('refresh'); del('desktopJioConnected'); del('jioGuestMode'); del('jioProfile') },

  /** Chosen Jio language ids. `langsDone` with an empty list means "all languages". */
  get langs(): number[] { return get('langs').split(',').map(Number).filter((n) => n > 0) },
  get langsDone() { return get('langsDone') === '1' },
  setLangs(l: number[]) { set('langs', l.join(',')); set('langsDone', '1') },
  /** GO TV language choices belong to the selected country, independent of Jio preferences. */
  get freeLangs(): string[] { return this.json<string[]>('freeLangs.' + this.countryCode, []) },
  setFreeLangs(l: string[]) { this.putJson('freeLangs.' + this.countryCode, l) },

  /** Header tab the app opens on (Settings, Startup). */
  get startTab(): string { return get('startTab') || 'home' },
  set startTab(v: string) { set('startTab', v) },

  /** Browsing filter, independent of Home ordering and scoped to the country. Empty means all. */
  get genreFilter(): string[] { return this.json<string[]>('genreFilter.' + this.countryCode, []) },
  setGenreFilter(genres: string[]) { this.putJson('genreFilter.' + this.countryCode, genres) },

  /** Favourite categories (Jio genre ids), most wanted first: Home lists its rows in this order. */
  get genres(): number[] { return get('genres').split(',').map(Number).filter((n) => n > 0) },
  setGenres(g: number[]) { set('genres', g.join(',')) },

  get playlistUrl() {
    const saved = get('playlist')
    if (!saved) return DEFAULT_PLAYLIST
    const migrated = migrateValidatedUrl(saved)
    if (migrated !== saved) set('playlist', migrated)
    return migrated
  },
  set playlistUrl(v: string) { set('playlist', v) },

  audioPref(id: string) { return get('aud.' + id) },
  setAudioPref(id: string, v: string) { set('aud.' + id, v) },
  clearAudioPrefs() { if (ls) Object.keys(ls).filter((k) => k.startsWith('aud.')).forEach((k) => ls!.removeItem(k)); else Object.keys(mem).filter((k) => k.startsWith('aud.')).forEach((k) => delete mem[k]) },

  // generic string/JSON helpers for the catalogue (favourites, recents, scan cache, "may not play")
  str: get, put: set, remove: del,
  json<T>(k: string, fallback: T): T { try { const v = get(k); return v ? (JSON.parse(v) as T) : fallback } catch { return fallback } },
  putJson(k: string, v: unknown) { set(k, JSON.stringify(v)) },
}
