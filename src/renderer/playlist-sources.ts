export type PlaylistSource = 'validated' | 'iptv-org'

const VALIDATED = 'https://raw.githubusercontent.com/ZUBERKHAN034/iptv_validated_list/main/'
const OLD_VALIDATED = 'https://raw.githubusercontent.com/AdeelWajid/iptv_validated_list/main/'
const IPTV_ORG = 'https://iptv-org.github.io/iptv/'

/** Keep existing viewers on the validated source after moving it to our fork. */
export function migrateValidatedUrl(url: string): string {
  return url.startsWith(OLD_VALIDATED) ? VALIDATED + url.slice(OLD_VALIDATED.length) : url
}

// The playlist providers use "uk" for the United Kingdom, while some country indexes use "gb".
export const playlistCountryCode = (code: string): string => code.toLowerCase() === 'gb' ? 'uk' : code.toLowerCase()

export function presetUrl(source: PlaylistSource, code: string): string {
  const country = playlistCountryCode(code)
  return source === 'validated'
    ? VALIDATED + (country === 'all' ? 'playlist.m3u' : 'playlists/countries/' + country + '.m3u')
    : IPTV_ORG + (country === 'all' ? 'index.m3u' : 'countries/' + country + '.m3u')
}

export function presetOf(url: string): { source: PlaylistSource; code: string } | null {
  url = migrateValidatedUrl(url)
  const source: PlaylistSource | null = url.startsWith(VALIDATED) ? 'validated' : url.startsWith(IPTV_ORG) ? 'iptv-org' : null
  if (!source) return null
  if (url === presetUrl(source, 'all')) return { source, code: 'all' }
  const match = /\/countries\/([a-z]{2})\.m3u$/.exec(url)
  return match ? { source, code: playlistCountryCode(match[1]) } : null
}
