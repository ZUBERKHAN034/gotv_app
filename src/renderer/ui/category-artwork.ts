/** Local category artwork stays stable when programmes and channel lists change. */
const themes: Record<string, [string, string, string]> = {
  entertainment: ['entertainment', '#f8b45e', '#6024c4'],
  movies: ['movies', '#f2c75c', '#9d2157'],
  news: ['news', '#6fdde0', '#163c7c'],
  music: ['music', '#f6b7df', '#6726b9'],
  kids: ['kids', '#fff0a2', '#bd2c71'],
  sports: ['sports', '#80f0df', '#1643b2'],
  devotional: ['devotional', '#ffda85', '#b55227'],
  education: ['education', '#bdeca7', '#236a77'],
  knowledge: ['knowledge', '#91d8eb', '#202f73'],
  lifestyle: ['lifestyle', '#ffc8c6', '#9c3158'],
  business: ['business', '#91d3d1', '#233b64'],
  shopping: ['shopping', '#f8deb0', '#a44c75'],
  classic: ['classic', '#ebd5a0', '#6c4333'],
  comedy: ['comedy', '#8beddf', '#3d7135'],
  cooking: ['cooking', '#ffdc7c', '#a13e28'],
  culture: ['culture', '#f9d285', '#9d3673'],
  general: ['general', '#84e5d1', '#165d76'],
  legislative: ['legislative', '#d1debd', '#4f555a'],
  travel: ['travel', '#87dfed', '#246379'],
  weather: ['weather', '#ffe299', '#4d78ae'],
  documentary: ['documentary', '#e0e892', '#326044'],
}
const aliases: Record<string, string> = {
  animation: 'kids', family: 'kids', 'kids & family': 'kids', children: 'kids',
  religious: 'devotional', religion: 'devotional', science: 'knowledge',
  shop: 'shopping', movie: 'movies', cinema: 'movies',
  undefined: 'general', other: 'general', free: 'general', relax: 'lifestyle', relaxation: 'lifestyle',
  outdoor: 'documentary', nature: 'documentary', series: 'entertainment',
  auto: 'travel', automotive: 'travel', cooking: 'cooking', food: 'cooking',
}
export function categoryArtwork(name: string) {
  const key = name.trim().toLowerCase()
  if (key === 'more channels') return { src: './category-posters/more-channels.svg', light: '#c9d5ed', dark: '#171e31' }
  const [poster, light, dark] = themes[aliases[key] || key] || themes.general
  return { src: `./category-posters/${poster}.jpg`, light, dark }
}
