import { playlistCountryCode } from './playlist-sources'
import { h } from './dom'

export type CountryOption = [name: string, code: string]

export const FALLBACK_COUNTRIES: CountryOption[] = [
  ['India', 'in'], ['United States', 'us'], ['United Kingdom', 'uk'], ['Pakistan', 'pk'],
  ['Bangladesh', 'bd'], ['Nepal', 'np'], ['Sri Lanka', 'lk'], ['United Arab Emirates', 'ae'],
  ['Singapore', 'sg'], ['Malaysia', 'my'], ['Canada', 'ca'], ['Australia', 'au'],
]

const regionNames = new Intl.DisplayNames(['en'], { type: 'region' })
export function countryName(code: string): string {
  if (code === 'all') return 'All countries'
  const region = code === 'uk' ? 'GB' : code.toUpperCase()
  return regionNames.of(region) || code.toUpperCase()
}

export function countryFlag(code: string): HTMLElement {
  if (code === 'all') return h('span', { class: 'country-flag country-flag-globe', 'aria-hidden': 'true' },
    h('img', { src: 'earth.png', alt: '', loading: 'lazy' }))
  const flagCode = code === 'uk' ? 'gb' : code
  if (!/^[a-z]{2}$/.test(flagCode)) return h('span', { class: 'country-flag country-flag-empty', 'aria-hidden': 'true' })
  return h('span', { class: 'country-flag', 'aria-hidden': 'true' },
    h('img', { src: `flags/${flagCode}.svg`, alt: '', loading: 'lazy' }))
}

export async function loadCountries(): Promise<CountryOption[]> {
  try {
    const response = await fetch('https://iptv-org.github.io/api/countries.json', { signal: AbortSignal.timeout(8000) })
    if (!response.ok) throw new Error('Country list unavailable')
    const data: unknown = await response.json()
    if (!Array.isArray(data)) throw new Error('Invalid country list')
    const list = data.filter((row): row is { name: string; code: string } =>
      !!row && typeof row.name === 'string' && typeof row.code === 'string' && /^[A-Z]{2}$/.test(row.code))
      .map((row): CountryOption => [row.name, playlistCountryCode(row.code)])
    if (list.length <= 50) throw new Error('Incomplete country list')
    return Array.from(new Map(list.map(([name, code]) => [code, [name, code] as CountryOption])).values())
  } catch { return FALLBACK_COUNTRIES }
}
