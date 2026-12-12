const assert = require('node:assert/strict')
const { test } = require('node:test')
const vm = require('node:vm')
const esbuild = require('esbuild')

const code = esbuild.buildSync({ entryPoints: ['src/renderer/ui/login-error.ts'], bundle: true, platform: 'node', format: 'cjs', write: false }).outputFiles[0].text
const mod = { exports: {} }
vm.runInNewContext(code, { module: mod, exports: mod.exports })
const { loginErrorMessage } = mod.exports

test('IPC-wrapped send errors produce only the actionable message', () => {
  const error = new Error("Error invoking remote method 'desktop:jio-send-otp': Error: Could not send the sign-in code. Check the number and try again.")
  assert.equal(loginErrorMessage(error, 'send'), 'Could not send code. Check your number and try again.')
})

test('verification distinguishes rejected codes from unknown failures', () => {
  assert.equal(loginErrorMessage('That code is invalid or expired. Try again.', 'verify'), 'Invalid or expired code. Try again or resend.')
  assert.equal(loginErrorMessage(new Error('Internal error: token=private-value'), 'verify'), 'Could not verify code. Try again.')
  assert.equal(loginErrorMessage(null, 'send'), 'Could not send code. Check your number and try again.')
})

test('known validation and transport failures use consistent short copy', () => {
  assert.equal(loginErrorMessage('Enter a valid 10-digit Jio mobile number.', 'send'), 'Enter a valid 10-digit mobile number.')
  assert.equal(loginErrorMessage('TimeoutError: The operation timed out', 'send'), 'Request timed out. Try again.')
  assert.equal(loginErrorMessage('TypeError: fetch failed', 'verify'), 'Unable to connect. Try again.')
  assert.equal(loginErrorMessage('HTTP 429 Too many requests', 'send'), 'Too many attempts. Try again later.')
})
