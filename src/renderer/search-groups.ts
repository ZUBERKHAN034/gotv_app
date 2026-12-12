import { GENRES, type Channel } from './types'
import { freeMatches } from './homerows'

/** Keep unclassified channels together, after all named categories. */
export function searchGroups(jio: Channel[], free: Channel[], categoryOf: (channel: Channel) => string | undefined) {
  const rows = GENRES.map(([id, name]) => ({ name, list: jio.filter(c => c.cat === id)
    .concat(free.filter(c => freeMatches(id, categoryOf(c)?.trim() || ''))) })).filter(row => row.list.length)
  const seen = new Set(rows.flatMap(row => row.list.map(c => c.id)))
  const freeChannels = new Set(free)
  const more: Channel[] = []
  for (const c of jio.concat(free)) {
    if (seen.has(c.id)) continue
    seen.add(c.id)
    const raw = freeChannels.has(c) ? categoryOf(c)?.trim() || '' : ''
    if (!raw || /^(unknowns?|undefined|null|none|uncategori[sz]ed|no categor(?:y|ies)|other|free|n\/a|more channels)$/i.test(raw)) {
      more.push(c)
      continue
    }
    let row = rows.find(row => row.name.toLowerCase() === raw.toLowerCase())
    if (!row) rows.push(row = { name: raw, list: [] })
    row.list.push(c)
  }
  if (more.length) rows.push({ name: 'More channels', list: more })
  return rows
}
