import { h, brandMark, icon } from '../dom'
import { focusFirst } from '../nav/focus'
import { Store } from '../store'
import { App, type Name, type Screen } from './app'
import { artBg } from './widgets'
import { Catalog } from '../catalog'

/** GO TV OTP flow. The local service processes sign-in and retains credentials. */
export function loginScreen(params?: { returnTo?: Name }): Screen {
  let busy = false
  const destination = params?.returnTo || 'home'
  const destinationLabel = ({ home: 'Home', freetv: 'Free TV', hd: 'HD', guide: 'Guide', favs: 'Favourites', search: 'Search', settings: 'Settings' } as Partial<Record<Name, string>>)[destination] || 'Home'
  const goBack = () => App.go(destination, destination === 'settings' ? { cat: 2 } : undefined)
  const phone = h('input', { class: 'desktop-login-input', f: true, type: 'tel', inputmode: 'numeric', autocomplete: 'tel-national', maxlength: '10', placeholder: '10-digit mobile number', 'aria-label': 'Mobile number' }) as HTMLInputElement
  const otp = h('input', { class: 'desktop-login-input', f: true, type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: '8', placeholder: 'Code from SMS', 'aria-label': 'One-time code' }) as HTMLInputElement
  const message = h('div', { class: 'desktop-login-message' }, 'A verification code will be sent to your mobile number.')
  const error = h('div', { class: 'desktop-login-error' })
  const send = h('button', { class: 'bigbtn go dbtn', type: 'button', f: true, onclick: () => { void requestCode() } }, 'Send verification code')
  const resend = h('button', { class: 'btn desktop-login-resend', type: 'button', f: true, onclick: () => { void requestCode() } }, 'Send code again')
  const otpSection = h('div', { class: 'desktop-otp-section hide' },
    h('label', { class: 'desktop-login-label' }, 'One-time code'),
    h('div', { class: 'desktop-otp-row' }, otp, resend))
  async function requestCode() {
    if (busy) return
    const number = phone.value.replace(/\D/g, '')
    if (!/^\d{10}$/.test(number)) { error.textContent = 'Enter a valid 10-digit mobile number.'; phone.focus(); return }
    busy = true; send.setAttribute('disabled', ''); resend.setAttribute('disabled', '')
    const inOtpStep = !otpSection.classList.contains('hide')
    if (inOtpStep) resend.textContent = 'Sending…'; else send.textContent = 'Sending code…'
    error.textContent = ''
    try {
      const sent = await window.goTvDesktop.sendLoginOtp(number)
      if (!sent) throw new Error('The code could not be sent. Check the number and try again.')
      otpSection.classList.remove('hide'); send.classList.add('hide'); verify.classList.remove('hide')
      message.textContent = 'Enter the code sent to your mobile number.'
      otp.value = ''; verify.removeAttribute('disabled'); otp.focus()
    } catch (reason) {
      error.textContent = reason instanceof Error ? reason.message : 'Could not send the code. Try again.'
    } finally {
      busy = false; send.removeAttribute('disabled'); resend.removeAttribute('disabled')
      send.textContent = 'Send verification code'; resend.textContent = 'Send code again'
    }
  }
  const verify = h('button', { class: 'bigbtn go dbtn hide', type: 'button', f: true, disabled: true, onclick: async () => {
    if (busy) return
    const number = phone.value.replace(/\D/g, ''), code = otp.value.replace(/\D/g, '')
    if (!/^\d{10}$/.test(number)) { error.textContent = 'Enter a valid 10-digit mobile number.'; phone.focus(); return }
    if (!/^\d{4,8}$/.test(code)) { error.textContent = 'Enter the code from your SMS.'; otp.focus(); return }
    busy = true; verify.setAttribute('disabled', ''); verify.textContent = 'Verifying…'; error.textContent = ''
    try {
      const result = await window.goTvDesktop.verifyLoginOtp(number, code)
      if (!result.ok) throw new Error(result.message || 'Could not verify the code.')
      Store.put('desktopJioConnected', '1'); Store.freeOnly = false; Catalog.reset(); App.home()
    } catch (reason) {
      error.textContent = reason instanceof Error ? reason.message : 'Could not verify the code. Try again.'
      verify.textContent = 'Verify and continue'; verify.removeAttribute('disabled')
    } finally { busy = false }
  } }, 'Verify and continue')
  phone.addEventListener('keydown', (event) => { if (event.key === 'Enter') { event.preventDefault(); send.click() } })
  otp.addEventListener('keydown', (event) => { if (event.key === 'Enter' && !verify.hasAttribute('disabled')) { event.preventDefault(); verify.click() } })
  const back = h('button', { class: 'btn desktop-login-back', type: 'button', f: true, onclick: goBack }, icon('left', 20), destinationLabel)
  const panel = h('div', { class: 'desktop-login-panel' },
    h('div', { class: 'desktop-login-title' }, 'Connect your Jio TV account'),
    h('div', { class: 'desktop-login-copy' }, 'Use your mobile number to add live channels to GO TV.'),
    h('label', { class: 'desktop-login-label' }, 'Mobile number'), phone, message, otpSection, error,
    h('div', { class: 'desktop-login-actions' }, back, send, verify),
    h('div', { class: 'desktop-login-privacy' }, 'Your sign-in details are processed by the local streaming service and are not shown in GO TV.'))
  const el = h('div', { class: 'screen' },
    h('div', { class: 'bg-art', style: { background: artBg('login') } }),
    h('div', { class: 'bg-shade' }),
    h('div', { class: 'lbrand' }, brandMark(40), 'GO TV', h('span', { class: 'brand-divider', 'aria-hidden': 'true' }, '|'), h('span', { class: 'brand-section' }, 'ACCOUNT')),
    h('div', { class: 'lleft desktop-login-intro no-step' }, h('h1', null, 'Your channels, all in one place.'), h('div', { class: 'lead' }, 'Connect your account to browse your available live channels and watch them here.')),
    panel)
  return {
    el,
    mount() { focusFirst('.desktop-login-input') },
    onBack() { goBack(); return true },
  }
}
