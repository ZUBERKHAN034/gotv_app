import { glassAction, glassSegments, glassStartupMenu } from './glass'
import { Catalog } from '../catalog'
import { Free } from '../free'
import { clear, h, icon, brandMark } from '../dom'
import { focusFirst, setFocus } from '../nav/focus'
import { DEFAULT_PLAYLIST, Store } from '../store'
import { VERSION } from '../version'
import { App, navTabs, startTab, dialog, type Screen } from './app'
import { presetOf } from '../playlist-sources'

/** Settings: Library, Account, About. Every row does something real. Port of SettingsActivity. */
/** [selected] is set only for the rows of a one-of-many choice: it shows a tick on the chosen row instead of an arrow. */
interface Row { label: string; desc?: string; value?: string; kind?: 'action' | 'info' | 'select'; actionIcon?: string; busy?: boolean; destructive?: boolean; options?: Array<[string, string]>; act?: () => void }
interface Cat { label: string; icon: string; intro: string; rows: () => Row[] }

export function settingsScreen(p?: { cat?: number; modal?: boolean; onClose?: () => void }): Screen {
  let current = p?.cat ?? 0
  let disposed = false

  const playlistName = () => {
    const u = Free.loadedUrl || Store.playlistUrl
    if (u === 'https://raw.githubusercontent.com/Free-TV/IPTV/master/playlists/playlist_india.m3u8') return 'India · Free-TV'
    const preset = presetOf(u)
    const source = preset?.source === 'validated' ? 'Validated' : preset?.source === 'iptv-org' ? 'IPTV-org' : ''
    if (source) {
      if (u.endsWith('/playlist.m3u') || u.endsWith('/index.m3u')) return `All countries · ${source}`
      const code = /\/countries\/([a-z]{2})\.m3u$/.exec(u)?.[1]
      if (code) return `${code === 'in' ? 'India' : code.toUpperCase()} · ${source}${u === DEFAULT_PLAYLIST ? ' (default)' : ''}`
    }
    return 'Custom · ' + (u.replace(/^https?:\/\//, '').split('/').pop() || u).slice(0, 22)
  }

  const cats: Cat[] = [
    { label: 'General', icon: 'settings', intro: 'Choose your startup page and manage your library.', rows: () => [
      { label: 'Open on startup', desc: 'Choose the page shown when the app opens.', value: startTab(), kind: 'select', options: navTabs().map(([label, name]) => [label, name]) },
      { label: 'Delete recently watched', desc: 'Delete history and remembered audio choices.', actionIcon: 'delete', destructive: true, act: () => dialog('Delete recently watched?', 'Delete your watch history and remembered audio choices? This cannot be undone.', 'Cancel', 'Delete', () => { Catalog.clearRecents(); Store.clearAudioPrefs(); render() }, true) },
    ] },
    { label: 'Free TV', icon: 'list', intro: 'Public playlists and programme guides. No account needed.', rows: () => [
      { label: 'Playlist source', desc: 'Choose a playlist provider or use a custom M3U link.', value: playlistName(), act: () => App.go('playlist', { sourceOnly: true }) },
      { label: 'Programme guides', desc: 'Add XMLTV guide data for Free TV channels.', act: () => App.go('freeguide') },
    ] },
    { label: 'About', icon: 'info', intro: '', rows: () => [
      { label: 'App version', value: VERSION, kind: 'info' },
      { label: 'Disclaimer', desc: 'About GO TV and content sources', act: () => App.go('disclaimer', { view: true }) },
      { label: 'Playback diagnostics', desc: 'Runtime, media and playback details.', act: () => App.go('diagnostics') },
    ] as Row[] },
  ]

  const nav = h('nav', { class: 'set-nav', 'aria-label': 'Settings sections' })
  const overview = h('div', { class: 'settings-overview' }), rowsBox = h('div', { class: 'settings-rows' })
  const el = h('div', { class: p?.modal ? 'modal-settings' : 'screen desktop-settings-screen' },
    h('div', { class: 'set-side' }),
    p?.modal ? null : glassAction('Back', () => App.go('home'), { icon: 'left', className: 'settings-back' }).el,
    nav, h('main', { class: 'set-main' }, overview, rowsBox))

  function render(focusNav = false) {
    if (disposed) return
    // Keep the lens mounted so it can travel from the previous selection.
    if (!nav.firstChild) nav.appendChild(glassSegments('Settings sections', String(current), cats.map((c, i) => [c.label, String(i), c.icon]), value => {
      current = Number(value); if (p) p.cat = current; render(true)
    }))
    const c = cats[current] || cats[0]
    clear(overview)
    overview.appendChild(current === 2
      ? h('div', { class: 'about-identity' }, brandMark(64), h('div', null, h('h2', null, 'GO TV'), h('p', null, 'Live television, made for your desktop.')))
      : h('div', { class: 'settings-overview-copy' }, h('h1', null, c.label), h('p', null, c.intro)))
    clear(rowsBox)
    let group: HTMLElement = rowsBox
    c.rows().forEach((r, index) => {
      const heading = current === 0 ? ({ 0: 'Startup', 1: 'Library' } as Record<number, string>)[index]
        : current === 1 ? ({ 0: 'Sources', 1: 'Guides' } as Record<number, string>)[index] : index === 0 ? 'Application' : ''
      if (heading) {
        group = h('div', { class: 'settings-group' })
        rowsBox.append(h('h2', { class: 'settings-group-title' }, heading), group)
      }
      const details = h('span', { class: 'l' }, h('span', { class: 'lb p' }, r.label), r.desc ? h('span', { class: 'ds s' }, r.desc) : null)
      if (r.kind === 'select') {
        const select = glassStartupMenu(r.value || '', r.options || [], value => {
          Store.startTab = value as ReturnType<typeof startTab>
        })
        group.appendChild(h('div', { class: 'srow settings-select-row' }, details, select))
        return
      }
      const info = r.kind === 'info'
      const tag = info ? 'div' : 'button'
      group.appendChild(h(tag, { class: 'srow' + (r.destructive ? ' bad' : ''),
        type: info ? undefined : 'button', f: !info, onclick: r.act },
        details,
        r.value ? h('span', { class: 'v s' + (info ? ' mono' : '') }, r.value) : null,
        info ? null : h('span', { class: 'chev m' + (r.busy ? ' spin' : '') }, icon(r.actionIcon || 'right', 18))))
    })
    if (focusNav) setFocus(nav.querySelector('[aria-checked="true"]') as HTMLElement)
  }
  render()
  return {
    el,
    mount() {
      focusFirst('.set-nav [role=radio]')

    },
    unmount() { disposed = true },
    onBack() { if (p?.onClose) p.onClose(); else App.go('home'); return true },

  }
}

export { dialog, Free }
