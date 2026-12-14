import { GENRES, type Channel } from './types'
import { freeMatches } from './homerows'

/** Shared identity for Jio genres and public-playlist aliases. */
export function channelGenre(channel: Channel, freeCategory = ''): string {
  if (!channel.url) return (GENRES.find(([id]) => id === channel.cat)?.[1] || 'More channels').toLowerCase()
  const raw = freeCategory.trim()
  const known = GENRES.find(([id]) => freeMatches(id, raw))
  if (known) return known[1].toLowerCase()
  return !raw || /^(unknowns?|undefined|null|none|uncategori[sz]ed|no categor(?:y|ies)|other|free|n\/a|more channels)$/i.test(raw) ? 'more channels' : raw.toLowerCase()
}

export function matchesGenre(channel: Channel, selected: string[] = [], freeCategory = ''): boolean {
  return !selected.length || selected.includes(channelGenre(channel, freeCategory))
}
