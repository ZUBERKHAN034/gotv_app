import { Catalog } from '../catalog'
import { h } from '../dom'
import { App, type Screen } from './app'

/** Rename a favourite with the desktop keyboard. */
const MAX = 40

export function renameScreen(params?: { id?: string }): Screen {
  const id = params?.id || ''
  const ch = Catalog.favourites().find((c) => c.id === id)
  const field = h('input', { class: 'rfield desktop-rename-input', type: 'text', maxlength: String(MAX),
    autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Channel name', value: ch ? Catalog.label(ch) : '' }) as HTMLInputElement
  const done = () => App.go('favs', { focus: id })
  field.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') { event.preventDefault(); if (ch) Catalog.rename(ch, field.value.trim()); done() }
  })
  const el = h('div', { class: 'screen' },
    h('div', { class: 'rbox' },
      h('h1', null, 'Rename channel'),
      h('div', { class: 'rorig' }, 'Original name: ' + (ch ? ch.name : '')),
      field,
      h('div', { class: 'rbtns' },
        h('button', { class: 'bigbtn go', type: 'button', f: true, onclick: () => { if (ch) Catalog.rename(ch, field.value.trim()); done() } }, 'Save name'),
        h('button', { class: 'bigbtn sec', type: 'button', f: true, onclick: () => { if (ch) Catalog.rename(ch, ''); done() } }, 'Use original name'))))
  return {
    el,
    mount() { field.focus(); field.select() },
    onBack() { done(); return true },
  }
}
