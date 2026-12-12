import { focusFirst } from '../nav/focus'
import { h, icon } from '../dom'
import { Store } from '../store'
import { Platform } from '../platform'
import { App, DISCLAIMER_TEXT, DISCLAIMER_VERSION, type Screen } from './app'
import { glassAction, glassTextInput } from './glass'

/** First-run consent and the same content notice accessible from About. */
export function disclaimerScreen(params?: { view?: boolean; modal?: boolean; settingsBack?: boolean; onCancel?: () => void; onContinue?: () => void }): Screen {
  const view = !!params?.view
  const about = () => params?.onCancel ? params.onCancel() : App.go('settings', { cat: 2 })
  const sentences = DISCLAIMER_TEXT.split(/(?<=\.) /)
  const sections = [
    ['play', 'Your content, your choice', sentences.slice(0, 2).join(' ')],
    ['info', 'An independent player', sentences[2]],
    ['check', 'Watch responsibly', sentences.slice(3).join(' ')],
  ]
  const title = h('h1', null, view ? 'About your content' : Store.displayName ? `Welcome, ${Store.displayName}` : 'Welcome')
  let nameField: ReturnType<typeof glassTextInput> | null = null
  const primary = glassAction(view ? 'Done' : 'Agree and continue', () => {
    if (view) about()
    else {
      const name = nameField?.input.value.trim() || ''
      if (!name) { nameField?.input.focus(); return }
      Store.displayName = name
      Store.disclaimerV = DISCLAIMER_VERSION
      if (params?.onContinue) params.onContinue(); else App.home()
    }
  }, { primary: true, className: 'disclaimer-accept' })
  if (!view) {
    nameField = glassTextInput({ id: 'onboarding-name', name: 'name', autoComplete: 'given-name',
      placeholder: 'Your name', defaultValue: Store.displayName, maxLength: 40, required: true,
      'aria-label': 'What should we call you?', clearLabel: 'Clear name' }, value => {
      const name = value.replace(/\s+/g, ' ').trim()
      title.textContent = name ? `Welcome, ${name}` : 'Welcome'
      primary.setDisabled(!name)
    })
    primary.setDisabled(!Store.displayName)
    nameField.input.addEventListener('keydown', event => {
      if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); primary.button.click() }
    })
  }
  const el = h('div', { class: params?.modal ? 'modal-notice' : 'screen disclaimer-screen' },
    h('main', { class: 'card2 disclaimer-card' },
      title,
      nameField ? h('div', { class: 'disclaimer-name' }, h('label', { for: 'onboarding-name' }, 'What should we call you?'), nameField.el) : null,
      h('p', { class: 'disclaimer-intro' }, 'A few things to know before you start watching.'),
      h('div', { class: 'disclaimer-sections' }, sections.map(([glyph, title, text]) =>
        h('section', null, h('span', { class: 'disclaimer-symbol' }, icon(glyph, 22)),
          h('div', null, h('h2', null, title), h('p', null, text))))),
      view && params?.settingsBack ? null : h('div', { class: 'disclaimer-actions' },
        view ? null : glassAction('Quit', () => Platform.exit()).el, primary.el)))
  return { el, mount() {
    if (nameField) window.requestAnimationFrame(() => { if (nameField?.input.isConnected) nameField.input.focus({ preventScroll: true }) })
    else focusFirst('.disclaimer-accept')
  }, onBack() { if (view) about(); else Platform.exit(); return true } }
}
