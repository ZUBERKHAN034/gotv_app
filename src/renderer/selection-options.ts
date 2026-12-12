import { freeMatches } from './homerows'
import { GENRES, LANGUAGES, type Channel } from './types'

/** Counts come from the active country's catalogue, before preference filtering. */
export function selectionOptions(free: Channel[], jio: Channel[], languages: Array<[string, number]>, freeCategory: (c: Channel) => string, freeMode: boolean) {
  const counts = new Map(languages)
  for (const channel of jio) {
    const name = LANGUAGES[channel.lang]
    if (name) counts.set(name, (counts.get(name) || 0) + 1)
  }
  const languageOptions: Array<[string, string, number]> = freeMode
    ? Array.from(counts, ([name, count]) => [name, name, count])
    : Object.entries(LANGUAGES).map(([id, name]) => [id, name, counts.get(name) || 0])
  const categories: Array<[string, string, number]> = GENRES.map(([id, name]) => [String(id), name,
    free.filter(c => freeMatches(id, freeCategory(c))).length + jio.filter(c => c.cat === id).length])
  return { languages: languageOptions.filter(([, , count]) => count > 0), categories: categories.filter(([, , count]) => count > 0), total: free.length + jio.length }
}
