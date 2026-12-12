import { glassAction, glassTextInput } from './glass'
import { h, icon } from '../dom'
import { focusFirst } from '../nav/focus'
import { Store } from '../store'
import { App, type Name, type Screen } from './app'
import { artBg } from './widgets'
import { Catalog } from '../catalog'
import { loginErrorMessage } from './login-error'

/** GO TV OTP flow. The local service processes sign-in and retains credentials. */
export function loginScreen(params?: { returnTo?: Name; modal?: boolean; onCancel?: () => void; onDone?: () => void }): Screen {
  let busy = false
  let disposed = false
  const destination = params?.returnTo || 'home'
  const destinationLabel = ({ home: 'Home', freetv: 'Free TV', hd: 'HD', guide: 'Guide', favs: 'Favourites', search: 'Search', settings: 'Settings' } as Partial<Record<Name, string>>)[destination] || 'Home'
  const goBack = () => params?.onCancel ? params.onCancel() : App.go(destination)
  const phoneField = glassTextInput({ type: 'tel', inputMode: 'numeric', autoComplete: 'tel-national', maxLength: 10, start: '+91', placeholder: 'Mobile number', 'aria-label': '10-digit Jio mobile number', inputClassName: 'desktop-login-input' })
  const otpField = glassTextInput({ type: 'text', inputMode: 'numeric', autoComplete: 'one-time-code', maxLength: 8, placeholder: 'SMS code', 'aria-label': 'One-time code', inputClassName: 'desktop-login-input' })
  const phone = phoneField.input, otp = otpField.input
  const error = h('div', { class: 'desktop-login-error', role: 'alert' })
  const sendAction = glassAction('Send code', () => { void requestCode() }, { primary: true })
  const resendAction = glassAction('Resend code', () => { void requestCode() })
  const send = sendAction.button, resend = resendAction.button
  const otpSection = h('div', { class: 'desktop-otp-section hide' },
    h('div', { class: 'desktop-otp-row' }, otpField.el, resendAction.el))
  async function requestCode() {
    if (busy) return
    const number = phone.value.replace(/\D/g, '')
    if (!/^\d{10}$/.test(number)) { error.textContent = 'Enter a valid 10-digit mobile number.'; phone.focus(); return }
    busy = true; sendAction.setDisabled(true); resendAction.setDisabled(true)
    const inOtpStep = !otpSection.classList.contains('hide')
    if (inOtpStep) resendAction.setLabel('Sending…'); else sendAction.setLabel('Sending code…')
    error.textContent = ''
    try {
      const sent = await window.goTvDesktop.sendLoginOtp(number)
      if (disposed) return
      if (!sent) throw new Error('The code could not be sent. Check the number and try again.')
      otpSection.classList.remove('hide'); sendAction.el.classList.add('hide'); verifyAction.el.classList.remove('hide')
      otpField.setValue(''); verifyAction.setDisabled(false); otp.focus()
    } catch (reason) {
      if (disposed) return
      error.textContent = loginErrorMessage(reason, 'send')
    } finally {
      busy = false; if (disposed) return
      sendAction.setDisabled(false); resendAction.setDisabled(false)
      sendAction.setLabel('Send code'); resendAction.setLabel('Resend code')
    }
  }
  const verifyAction = glassAction('Sign in', async () => {
    if (busy) return
    const number = phone.value.replace(/\D/g, ''), code = otp.value.replace(/\D/g, '')
    if (!/^\d{10}$/.test(number)) { error.textContent = 'Enter a valid 10-digit mobile number.'; phone.focus(); return }
    if (!/^\d{4,8}$/.test(code)) { error.textContent = 'Enter your SMS code.'; otp.focus(); return }
    busy = true; verifyAction.setDisabled(true); verifyAction.setLabel('Verifying…'); error.textContent = ''
    try {
      const result = await window.goTvDesktop.verifyLoginOtp(number, code)
      if (disposed) return
      if (!result.ok) throw new Error(result.message || 'Could not verify the code.')
      Store.put('desktopJioConnected', '1'); Store.remove('jioGuestMode')
      Store.putJson('jioProfile', result.profile || { phone: number })
      Store.freeOnly = false; Catalog.reset(); if (params?.onDone) params.onDone(); else App.home()
    } catch (reason) {
      if (disposed) return
      error.textContent = loginErrorMessage(reason, 'verify')
      verifyAction.setLabel('Sign in'); verifyAction.setDisabled(false)
    } finally { busy = false }
  }, { primary: true })
  verifyAction.el.classList.add('hide')
  verifyAction.setDisabled(true)
  const verify = verifyAction.button
  phone.addEventListener('input', () => { error.textContent = '' })
  otp.addEventListener('input', () => { error.textContent = '' })
  phone.addEventListener('keydown', (event) => { if (event.key === 'Enter') { event.preventDefault(); send.click() } })
  otp.addEventListener('keydown', (event) => { if (event.key === 'Enter' && !verify.hasAttribute('disabled')) { event.preventDefault(); verify.click() } })
  const back = params?.modal ? null : glassAction(destinationLabel, goBack, { icon: 'left' }).el
  const panel = h('div', { class: 'desktop-login-panel' },
    h('div', { class: 'desktop-login-title' }, 'Connect your Jio TV account'),
    params?.modal ? null : h('label', { class: 'desktop-login-label' }, 'Mobile number'), phoneField.el, otpSection, error,
    h('div', { class: 'desktop-login-actions' }, back, sendAction.el, verifyAction.el))
  const el = params?.modal ? h('div', { class: 'modal-login' }, panel) : h('div', { class: 'screen' },
    h('div', { class: 'bg-art', style: { background: artBg('login') } }),
    h('div', { class: 'bg-shade' }),
    h('div', { class: 'lleft desktop-login-intro no-step' }, h('h1', null, 'Sign in to Jio TV'), h('div', { class: 'lead' }, 'Use your Jio mobile number.')),
    panel)
  return {
    el,
    mount() { if (!Store.jioAvailable) { goBack(); return }; focusFirst('.desktop-login-input') },
    unmount() { disposed = true },
    onBack() { goBack(); return true },
  }
}
