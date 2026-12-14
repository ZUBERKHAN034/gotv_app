import { freeMatches } from './homerows'
import { GENRES, LANGUAGES, type Channel } from './types'

/** Counts come from the active country's catalogue, before preference filtering. */
export function selectionOptions(free: Channel[], jio: Channel[], languages: Array<[string, number]>, freeCategory: (c: Channel) => string, freeMode: boolean) {
  const counts = new Map(languages)
  const languageCounts = new Map<string, { jio: number; go: number }>()
  for (const channel of jio) {
    const name = LANGUAGES[channel.lang]
    if (name) counts.set(name, (counts.get(name) || 0) + 1)
  }
  const languageOptions: Array<[string, string, number]> = freeMode
    ? Array.from(counts, ([name, count]) => [name, name, count])
    : Object.entries(LANGUAGES).map(([id, name]) => [id, name, counts.get(name) || 0])
  for (const [key, name] of languageOptions) languageCounts.set(key, { jio: jio.filter(c => LANGUAGES[c.lang] === name).length, go: new Map(languages).get(name) || 0 })
  const categoryCounts = new Map<string, { jio: number; go: number }>()
  const categories: Array<[string, string, number]> = GENRES.map(([id, name]) => {
    const go = free.filter(c => freeMatches(id, freeCategory(c))).length
    const jioCount = jio.filter(c => c.cat === id).length
    categoryCounts.set(String(id), { jio: jioCount, go })
    return [String(id), name, go + jioCount]
  })
  return { languages: languageOptions.filter(([, , count]) => count > 0), categories: categories.filter(([, , count]) => count > 0), categoryCounts, languageCounts, providerCounts: { jio: jio.length, go: free.length }, total: free.length + jio.length }
}
