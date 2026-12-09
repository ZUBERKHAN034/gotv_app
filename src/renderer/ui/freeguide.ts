import { Free } from '../free'
import { Epg } from '../catalog'
import { clear, h, icon } from '../dom'
import { focusFirst } from '../nav/focus'
import { App, dialog, type Screen } from './app'
import type { FreeGuideStatus } from '../../../shared/contracts'

/** Desktop-only XMLTV source manager. Feed URLs and local file paths stay in Electron main. */
export function freeGuideScreen(): Screen {
  let status: FreeGuideStatus | null = null
  let message = ''
  let busy = false
  const input = h('input', { class: 'free-guide-url',
    type: 'url', placeholder: 'https://example.org/guide.xml.gz', autocomplete: 'off', spellcheck: 'false', f: true,
    'aria-label': 'XMLTV guide URL',
  }) as HTMLInputElement
  const info = h('div', { class: 'free-guide-status' })
  const sourceCount = h('span', { class: 'free-guide-source-count' })
  const coverageValue = h('strong', { class: 'free-guide-coverage-value' })
  const coverageDetail = h('span', { class: 'free-guide-coverage-detail' })
  const coverageFill = h('span', { class: 'free-guide-coverage-fill' })
  const sidebarSources = h('strong', null)
  const sidebarUpdated = h('strong', null)
  const checking = h('span', { class: 'free-guide-checking', role: 'status', 'aria-live': 'polite' }, 'Checking guide…')
  checking.hidden = true
  const list = h('div', { class: 'free-guide-sources' })
  const add = h('button', { class: 'btn small free-guide-action', type: 'button' }, icon('plus', 18), 'Add URL')
  const file = h('button', { class: 'btn small free-guide-action', type: 'button' }, icon('file', 18), 'Choose file')
  const refresh = h('button', { class: 'btn small free-guide-action free-guide-check', type: 'button' }, icon('refresh', 18), 'Refresh guides')
  const el = h('div', { class: 'screen free-guide-screen' },
    h('div', { class: 'free-guide-side' }),
    h('button', { class: 'backp free-guide-back', type: 'button', f: true, onclick: () => App.go('settings', { cat: 1 }) }, icon('left', 20), 'Settings'),
    h('div', { class: 'free-guide-side-copy' },
      h('h1', null, 'Free TV guide'),
      h('p', null, 'Manage programme information for Free TV channels. Live TV still works when no guide matches.')),
    h('section', { class: 'free-guide-side-summary', 'aria-label': 'Guide status' },
      h('div', { class: 'free-guide-side-summary-head' }, h('h2', null, 'Guide status'), checking),
      h('div', { class: 'free-guide-coverage' }, coverageValue, coverageDetail),
      h('div', { class: 'free-guide-coverage-track' }, coverageFill),
      h('div', { class: 'free-guide-summary-row' }, h('span', null, 'Sources'), sidebarSources),
      h('div', { class: 'free-guide-summary-row' }, h('span', null, 'Last updated'), sidebarUpdated)),
    h('main', { class: 'free-guide-content' },
      h('h1', { class: 'free-guide-heading' }, 'Programme guides'),
      h('p', { class: 'free-guide-description' }, 'Add XMLTV data and check which Free TV channels have listings.'),
      h('section', { class: 'free-guide-add-panel' },
        h('div', { class: 'free-guide-add-copy' }, h('h2', null, 'Add a guide'),
          h('p', null, 'Enter an XMLTV URL or select a file on this computer.')),
        h('label', { class: 'free-guide-label' }, 'XMLTV guide URL'), input,
        h('div', { class: 'free-guide-actions' }, add, file)),
      h('section', { class: 'free-guide-library-panel' },
        h('div', { class: 'free-guide-library-head' }, h('div', null, h('h2', null, 'Guide sources'), sourceCount), refresh),
        info, list)))

  async function paint() {
    try { status = await window.goTvDesktop.getFreeGuideStatus() }
    catch (error) { message = error instanceof Error ? error.message : 'Guide status is unavailable' }
    const sources = status?.sources || []
    const total = status?.catalogChannels || 0
    const matched = status?.matchedChannels || 0
    const lastUpdated = Math.max(0, ...sources.map((source) => source.fetchedAt))
    coverageValue.textContent = total ? `${matched} of ${total}` : 'Not checked yet'
    coverageDetail.textContent = total ? 'Free TV channels matched' : 'Refresh guides to check channel matches'
    coverageFill.style.width = total ? `${Math.min(100, Math.round(matched / total * 100))}%` : '0%'
    sidebarSources.textContent = String(sources.length)
    sidebarUpdated.textContent = lastUpdated ? new Date(lastUpdated).toLocaleString() : 'Never'
    checking.hidden = !busy
    info.textContent = busy ? '' : message || (!sources.length
      ? 'No Free TV guide added. You can still watch channels without one.'
      : status?.availableThrough && status.availableThrough < Date.now() ? 'Guide listings are out of date. Refresh guides to update them.' : '')
    sourceCount.textContent = `${sources.length} ${sources.length === 1 ? 'source' : 'sources'}`
    refresh.classList.toggle('spin', busy)
    clear(list)
    for (const source of sources) {
      const details = source.error || (source.fetchedAt ? `Updated ${new Date(source.fetchedAt).toLocaleString()}` : 'Not checked yet')
      const remove = () => dialog('Remove guide?', `Remove ${source.label} from Free TV guides?`, 'Cancel', 'Remove', () => {
        void window.goTvDesktop.removeFreeGuideSource(source.id)
          .then(() => { Epg.invalidate(); message = ''; return paint() })
          .catch((error) => { message = error instanceof Error ? error.message : 'Could not remove guide'; return paint() })
      })
      list.appendChild(h('button', { class: 'srow free-guide-source', type: 'button', f: true, onclick: remove },
        h('span', { class: 'l free-guide-source-copy' }, h('span', { class: 'lb free-guide-source-title' }, source.label), h('span', { class: 'ds free-guide-source-detail' }, details)),
        h('span', { class: 'free-guide-source-action' }, 'Remove', icon('delete', 18))))
    }
  }
  async function check() {
    if (busy) return
    const ids = Free.channels.map((channel) => channel.tvgId).filter((id): id is string => !!id)
    busy = true; message = ''; await paint()
    try { await window.goTvDesktop.refreshFreeGuides(ids); Epg.invalidate() }
    catch (error) { message = error instanceof Error ? error.message : 'Guide check failed' }
    busy = false; await paint()
  }
  add.addEventListener('click', async () => {
    if (busy || !input.value.trim()) return
    busy = true; message = ''; await paint()
    try { await window.goTvDesktop.addFreeGuideUrl(input.value.trim()); input.value = ''; busy = false; await check() }
    catch (error) { busy = false; message = error instanceof Error ? error.message : 'Could not add guide'; await paint() }
  })
  file.addEventListener('click', async () => {
    if (busy) return
    try { const result = await window.goTvDesktop.chooseFreeGuideFile(); if (result) await check() }
    catch (error) { message = error instanceof Error ? error.message : 'Could not open guide'; await paint() }
  })
  refresh.addEventListener('click', () => { void check() })
  input.addEventListener('keydown', (event) => { if (event.key === 'Enter') { event.preventDefault(); add.click() } })
  return { el, mount() { void paint(); focusFirst('input') }, onBack() { App.go('settings', { cat: 1 }); return true } }
}
