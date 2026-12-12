import { Free } from '../free'
import { Epg } from '../catalog'
import { clear, h, icon } from '../dom'
import { App, dialog, type Screen } from './app'
import type { FreeGuideStatus } from '../../../shared/contracts'
import { glassAction, glassTextInput } from './glass'

/** XMLTV source manager. Feed URLs and local file paths stay in Electron main. */
export function freeGuideScreen(params?: { modal?: boolean; onCancel?: () => void }): Screen {
  let status: FreeGuideStatus | null = null
  let message = ''
  let busy = false
  let disposed = false
  const field = glassTextInput({
    type: 'url', placeholder: 'XMLTV guide URL', autoComplete: 'off', spellCheck: false,
    optics: { tintColor: '#101012' }, 'aria-label': 'XMLTV guide URL',
  })
  const input = field.input
  const info = h('div', { class: 'guide-message', role: 'status', 'aria-live': 'polite' })
  const coverage = h('p', { class: 'guide-overview', role: 'status', 'aria-live': 'polite' }, 'Loading guides…')
  const list = h('div', { class: 'guide-source-list', role: 'list', 'aria-label': 'Guide sources' })
  const back = () => params?.onCancel ? params.onCancel() : App.go('settings', { cat: 1 })
  const addAction = glassAction('Add', () => { void addUrl() }, { primary: true })
  const fileAction = glassAction('Choose file…', () => { void chooseFile() }, { icon: 'file' })
  const el = h('div', { class: params?.modal ? 'modal-freeguide guide-manager' : 'screen guide-manager guide-manager-page' },
    params?.modal ? null : glassAction('Back', back, { icon: 'left', className: 'guide-manager-back' }).el,
    params?.modal ? null : h('h1', null, 'Programme guides'),
    coverage,
    h('section', { class: 'guide-add-section' },
      h('h2', null, 'Add a guide'),
      h('div', { class: 'guide-add-row' }, field.el, addAction.el),
      info,
      h('div', { class: 'guide-file-action' }, fileAction.el)),
    h('section', { class: 'guide-source-section' }, h('h2', null, 'Sources'), list))

  // Size the scroll area to three actual rows, including wrapped source names.
  const sizeSourceList = () => {
    if (disposed || !list.classList.contains('scrollable')) return
    const height = Array.from(list.children).slice(0, 3).reduce((sum, row) => sum + parseFloat(getComputedStyle(row).height), 0)
    if (height) list.style.setProperty('--guide-list-height', `${Math.ceil(height)}px`)
  }
  const sourceResize = new ResizeObserver(sizeSourceList)

  function updatedLabel(time: number): string {
    if (!time) return 'Waiting for listings'
    const date = new Date(time), today = new Date()
    return 'Updated ' + (date.toDateString() === today.toDateString()
      ? 'today at ' + date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
      : date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: date.getFullYear() !== today.getFullYear() ? 'numeric' : undefined }))
  }

  function render() {
    if (disposed) return
    const sources = status?.sources || []
    const total = status?.catalogChannels || 0
    const matched = status?.matchedChannels || 0
    coverage.textContent = busy ? 'Updating guides…' : total
      ? `${matched.toLocaleString()} of ${total.toLocaleString()} channels have listings.`
      : sources.length ? 'Listings appear when channels are matched.' : 'Programme information for Free TV.'
    addAction.setDisabled(busy); fileAction.setDisabled(busy); input.disabled = busy
    info.textContent = message || (!busy && status?.availableThrough && status.availableThrough < Date.now()
      ? 'No current listings. Your channels are still available to watch.' : '')
    info.classList.toggle('has-error', !!message)
    const scrollTop = list.scrollTop
    sourceResize.disconnect()
    clear(list)
    list.classList.toggle('scrollable', sources.length > 3)
    list.tabIndex = sources.length > 3 ? 0 : -1
    if (sources.length <= 3) list.style.removeProperty('--guide-list-height')
    if (!sources.length) {
      list.appendChild(h('div', { class: 'guide-empty', role: 'listitem' }, icon('guide', 24),
        h('span', null, status ? 'No guides added' : 'Loading sources…')))
    }
    for (const source of sources) {
      const remove = () => {
        if (busy || disposed) return
        dialog('Delete guide?', `Delete ${source.label} from Programme guides?`, 'Cancel', 'Delete', () => {
          void update(async () => { await window.goTvDesktop.removeFreeGuideSource(source.id) }, 'Couldn’t delete this guide. Try again.')
        }, true)
      }
      const removeButton = h('button', { type: 'button', class: 'free-guide-remove', f: true,
        'aria-label': `Delete ${source.label}`, title: 'Delete guide', onclick: remove }, icon('delete', 20)) as HTMLButtonElement
      removeButton.disabled = busy
      list.appendChild(h('div', { class: 'guide-source-row', role: 'listitem' },
        h('span', { class: 'guide-source-symbol', 'aria-hidden': 'true' }, icon('guide', 20)),
        h('div', { class: 'guide-source-copy' }, h('span', { class: 'guide-source-name' }, source.label),
          h('span', { class: 'guide-source-detail' + (source.error ? ' has-error' : '') },
            source.error ? 'Couldn’t update this guide.' : updatedLabel(source.fetchedAt))),
        removeButton))
    }
    if (sources.length > 3) {
      Array.from(list.children).slice(0, 3).forEach(row => sourceResize.observe(row))
      sizeSourceList()
      list.scrollTop = scrollTop
    }
  }

  async function loadStatus() {
    try { status = await window.goTvDesktop.getFreeGuideStatus() }
    catch { message = 'Couldn’t load your guides. Try opening this page again.' }
    render()
  }
  async function update(action: () => Promise<void | boolean>, failure: string, refresh = false) {
    if (busy || disposed) return
    busy = true; message = ''; render()
    try {
      const changed = await action()
      if (changed !== false) {
        if (refresh) {
          const ids = Free.channels.map(channel => channel.tvgId).filter((id): id is string => !!id)
          await window.goTvDesktop.refreshFreeGuides(ids)
        }
        Epg.invalidate()
      }
    } catch { message = failure }
    finally { busy = false; if (!disposed) await loadStatus() }
  }
  async function addUrl() {
    if (busy || disposed) return
    let link: URL
    try {
      link = new URL(input.value.trim())
      if (link.protocol !== 'https:' || link.username || link.password || link.hash || input.value.trim().length > 2048) throw new Error('Invalid guide link')
    } catch { message = 'Enter a valid HTTPS guide link.'; render(); input.focus(); return }
    await update(async () => {
      await window.goTvDesktop.addFreeGuideUrl(link.href)
      if (!disposed) field.setValue('')
    }, 'Couldn’t load this guide. Check the link and try again.', true)
  }
  async function chooseFile() {
    await update(async () => !!(await window.goTvDesktop.chooseFreeGuideFile()), 'Couldn’t open this guide. Choose an XMLTV file and try again.', true)
  }
  input.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); void addUrl() } })
  return { el, mount() { void loadStatus() }, unmount() { disposed = true; sourceResize.disconnect() }, onBack() { back(); return true } }
}
