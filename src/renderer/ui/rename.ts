import { Catalog } from '../catalog'
import { h } from '../dom'
import { App, type Screen } from './app'
import { glassAction, glassTextInput } from './glass'
import { logoBox } from './widgets'

/** Rename stays a draft until Save, including restoring the original name. */
const MAX = 40

export function renameScreen(params?: { id?: string; modal?: boolean; onDone?: () => void; onCancel?: () => void }): Screen {
  const id = params?.id || ''
  const ch = Catalog.favourites().find(c => c.id === id)
  let restored = false
  const field = glassTextInput({ id: 'rename-channel-name', type: 'text', maxLength: MAX,
    autoComplete: 'off', spellCheck: false, defaultValue: ch ? Catalog.label(ch) : '',
    'aria-label': 'Channel name', 'aria-describedby': 'rename-channel-hint' }, () => { restored = false })
  const cancel = () => params?.onCancel ? params.onCancel() : App.go('favs', { focus: id })
  const save = () => {
    if (ch) Catalog.rename(ch, restored ? '' : field.input.value.trim().slice(0, MAX))
    if (params?.onDone) params.onDone(); else App.go('favs', { focus: id })
  }
  const restore = h('button', { type: 'button', class: 'rename-restore', f: true, onclick: () => {
    if (ch) { field.setValue(ch.name.slice(0, MAX)); restored = true }
    field.input.focus()
  } }, 'Use original name')
  const saveAction = glassAction('Save', save, { primary: true })
  saveAction.setDisabled(!ch)
  field.input.disabled = !ch
  ;(restore as HTMLButtonElement).disabled = !ch
  field.input.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); save() }
  })
  const el = h('div', { class: params?.modal ? 'modal-rename' : 'screen rename-page' },
    params?.modal ? null : h('h1', null, 'Rename channel'),
    ch ? h('div', { class: 'rename-channel' }, logoBox(ch, 48), h('span', null, ch.name)) : null,
    h('label', { class: 'rename-label', for: 'rename-channel-name' }, 'Channel name'), field.el,
    h('p', { id: 'rename-channel-hint', class: 'rename-hint' }, ch ? 'Only the name in your favourites will change.' : 'This channel is no longer in your favourites.'),
    restore,
    h('div', { class: 'rename-actions' }, glassAction('Cancel', cancel).el, saveAction.el))
  return { el, mount() { field.input.focus(); field.input.select() }, onBack() { cancel(); return true } }
}
