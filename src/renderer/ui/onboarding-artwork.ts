import { h } from '../dom'

// Bundled channel identities stay available before a playlist or network is ready.
const channels: Record<string, [string, string]> = {
  colors: ['Colors', 'Entertainment'], sony: ['Sony Entertainment', 'Entertainment'],
  history: ['History TV18', 'Documentary'], ndtv: ['NDTV 24×7', 'News'],
  '9xm': ['9XM', 'Music'], b4u: ['B4U Movies', 'Movies'],
  sports: ['DD Sports', 'Sports'], national: ['DD National', 'Entertainment'],
  vijay: ['Star Vijay', 'Entertainment'], gujarati: ['Colors Gujarati', 'Entertainment'],
  news18: ['News18 India', 'News'], shemaroo: ['Shemaroo TV', 'Entertainment'],
  khel: ['Star Sports Khel', 'Sports'], abp: ['ABP News', 'News'],
  marathi: ['Colors Marathi', 'Entertainment'], bangla: ['Zee Bangla', 'Entertainment'],
}
const rows = [
  ['colors', 'history', 'sports', 'sony', '9xm', 'ndtv'],
  ['vijay', 'b4u', 'news18', 'gujarati', 'national', 'shemaroo'],
  ['khel', 'marathi', 'abp', 'bangla', 'history', '9xm'],
  ['sony', 'national', 'ndtv', 'colors', 'b4u', 'sports'],
]
const startedAt = performance.now()

export function onboardingArtwork() {
  const elapsed = (performance.now() - startedAt) / 1000
  const wall = h('div', { class: 'onboarding-poster-wall' }, rows.map((posters, row) => {
    const duration = 170 + row * 23
    const group = () => h('div', { class: 'onboarding-poster-group' }, posters.map(name =>
      h('div', { class: 'onboarding-poster' },
        h('div', { class: 'onboarding-channel-logo' }, h('img', {
          src: `./onboarding-channels/${name}.png`, alt: '', draggable: 'false', decoding: 'async',
        })),
        h('div', { class: 'onboarding-channel-name' }, channels[name][0]),
        h('div', { class: 'onboarding-channel-category' }, channels[name][1]))))
    return h('div', { class: 'onboarding-poster-row' + (row % 2 ? ' reverse' : ''),
      style: { animationDuration: `${duration}s`, animationDelay: `${-(duration * (.12 + row * .13) + elapsed)}s` } }, group(), group(), group())
  }))
  const el = h('div', { class: 'onboarding-artwork', 'aria-hidden': 'true', inert: true }, wall,
    h('div', { class: 'onboarding-artwork-shade' }))
  const updateMotion = () => el.classList.toggle('paused', document.hidden || !document.hasFocus())
  document.addEventListener('visibilitychange', updateMotion)
  window.addEventListener('blur', updateMotion)
  window.addEventListener('focus', updateMotion)
  updateMotion()
  return { el, dispose() {
    document.removeEventListener('visibilitychange', updateMotion)
    window.removeEventListener('blur', updateMotion)
    window.removeEventListener('focus', updateMotion)
  } }
}
