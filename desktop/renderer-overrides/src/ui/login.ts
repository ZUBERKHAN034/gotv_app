import { h, brandMark } from '../dom'
import { focusFirst } from '../nav/focus'
import { Store } from '../store'
import { App, type Screen } from './app'
import { artBg } from './widgets'
import { Catalog } from '../catalog'

/** JioTV Go keeps the account and OTP flow. Vistaar only checks its sanitized local catalogue. */
export function loginScreen(params?: { add?: boolean }): Screen {
  let message = 'Sign in with your Jio account in the local JioTV Go page. Your account credentials stay with JioTV Go.'
  let checking = false
  const left = h('div', { class: 'lleft' },
    h('div', { class: 'step' }, 'JioTV Go account'),
    h('h1', null, 'Connect Jio TV'),
    h('div', { class: 'desktop-login-note' }, message))
  const frame = h('iframe', { class: 'desktop-login-frame', title: 'JioTV Go sign-in', allow: 'encrypted-media' }) as HTMLIFrameElement
  const error = h('div', { class: 'desktop-login-error' })
  const check = h('div', { class: 'bigbtn go dbtn', f: true, onclick: async () => {
    if (checking) return
    checking = true; check.textContent = 'Checking local channel catalogue…'; error.textContent = ''
    try {
      const channels = await window.vistaarDesktop.getChannels()
      if (!channels.length) throw new Error('JioTV Go returned no channels. Finish sign-in there, then check again.')
      Store.put('desktopJioConnected', '1'); Store.freeOnly = false; Catalog.reset(); App.home()
    } catch (e) {
      error.textContent = e instanceof Error ? e.message : 'Could not read the JioTV Go catalogue.'
      checking = false; check.textContent = 'Check connection and continue'
    }
  } }, 'Check connection and continue')
  const back = h('div', { class: 'bigbtn sec dbtn', f: true, onclick: () => params?.add ? App.go('settings') : App.go('home') }, 'Back')
  const el = h('div', { class: 'screen' },
    h('div', { class: 'bg-art', style: { background: artBg('login') } }),
    h('div', { class: 'bg-shade' }),
    h('div', { class: 'lbrand' }, brandMark(40), 'Vistaar'),
    left, frame, h('div', { class: 'desktop-login-actions' }, check, back), error)
  return {
    el,
    async mount() {
      try { frame.src = await window.vistaarDesktop.getLoginUrl() }
      catch { error.textContent = 'JioTV Go is not available. Check its service status and try again.' }
      focusFirst('.dbtn')
    },
    unmount() { frame.src = 'about:blank' },
    onBack() { params?.add ? App.go('settings') : App.go('home'); return true },
  }
}
