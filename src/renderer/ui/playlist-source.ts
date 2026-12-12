import { glassAction, glassSegments, glassTextInput } from './glass'
import { h } from '../dom'
import { Store } from '../store'
import { Free } from '../free'
import { Catalog } from '../catalog'
import { countryName } from '../countries'
import { presetOf, presetUrl, type PlaylistSource } from '../playlist-sources'
import { App, type Screen } from './app'

/** Source preferences are separate from the country picker. Save only after loading succeeds. */
export function playlistSourceScreen(params?: { modal?: boolean; onCancel?: () => void; onDone?: () => void }): Screen {
  let disposed = false
  const back = () => params?.onCancel ? params.onCancel() : App.go('settings', { cat: 1 })
  const preset = presetOf(Store.playlistUrl)
  let selected: PlaylistSource | 'custom' = preset?.source || 'custom'
  let busy = false
  const field = glassTextInput({ type: 'url', inputMode: 'url', spellCheck: false,
    'aria-label': 'Custom M3U playlist URL', placeholder: 'https://example.com/playlist.m3u', defaultValue: preset ? '' : Store.playlistUrl })
  const custom = h('div', { class: 'source-custom' }, h('label', null, 'M3U playlist URL'), field.el)
  custom.hidden = selected !== 'custom'
  const status = h('p', { class: 'source-status', role: 'status', 'aria-live': 'polite' })
  const descriptions = {
    validated: 'Streams checked regularly. If this list is unavailable, IPTV-org is used instead.',
    'iptv-org': 'Browse public channels from the IPTV-org playlist for your selected country.',
    custom: '',
  }
  const explanation = h('p', { class: 'source-explanation' }, descriptions[selected])
  const sources = glassSegments('Playlist source', selected,
    [['Validated list', 'validated'], ['IPTV-org', 'iptv-org'], ['Custom link', 'custom']], value => {
      if (busy) return
      selected = value as typeof selected; custom.hidden = selected !== 'custom'; status.textContent = ''; explanation.textContent = descriptions[selected]
    })
  const save = glassAction('Save', () => { void apply() }, { primary: true })
  const actions = params?.modal
    ? h('div', { class: 'source-actions' }, save.el)
    : h('div', { class: 'language-actions' }, glassAction('', back, { icon: 'left' }).el, save.el)
  async function apply() {
    if (busy) return
    const source = selected
    const link = source === 'custom' ? field.input.value.trim() : presetUrl(source, Store.countryCode)
    if (!/^https?:\/\//i.test(link)) { status.textContent = 'Enter a link starting with https:// or http://.'; field.input.focus(); return }
    busy = true; save.setDisabled(true); save.setLabel('Loading…'); status.textContent = 'Loading playlist…'
    sources.inert = true; field.input.disabled = true
    try {
      let error = await Free.switchTo(link)
      if (error && source === 'validated') error = await Free.switchTo(presetUrl('iptv-org', Store.countryCode))
      if (error) { status.textContent = error + '. Your previous playlist is still in use.'; return }
      const active = presetOf(Store.playlistUrl)
      if (active) Store.setCountry(active.code)
      Free.langKey = ''; Catalog.start(false); if (!disposed) { if (params?.onDone) params.onDone(); else back() }
    } catch { status.textContent = 'Could not load this playlist. Please try again.' }
    finally { busy = false; if (!disposed) { sources.inert = false; field.input.disabled = false; save.setDisabled(false); save.setLabel('Save') } }
  }
  field.input.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); void apply() } })
  const intro = `Choose a source for ${countryName(Store.countryCode)}, or use your own playlist.`
  const el = params?.modal ? h('div', { class: 'modal-source' },
    h('p', { class: 'source-intro' }, intro),
    h('section', { class: 'source-options', 'aria-label': 'Playlist source options' }, sources, explanation, custom),
    status,
    actions) : h('div', { class: 'screen source-settings-screen' },
    h('div', { class: 'lleft' }, h('h1', null, 'Playlist source'),
      h('div', { class: 'lead' }, intro)),
    h('main', { class: 'card2 source-settings-panel' }, sources,
      explanation,
      custom, status,
      actions))
  return { el, unmount() { disposed = true }, onBack() { if (!busy) back(); return true } }
}
