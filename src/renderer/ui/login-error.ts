/** Show approved sign-in copy only; IPC and service details stay out of the form. */
export function loginErrorMessage(reason: unknown, step: 'send' | 'verify'): string {
  const message = typeof reason === 'string' ? reason
    : reason && typeof reason === 'object' && 'message' in reason && typeof reason.message === 'string' ? reason.message : ''
  if (/valid 10-digit|invalid (?:mobile|phone) number/i.test(message)) return 'Enter a valid 10-digit mobile number.'
  if (/enter the code from your sms/i.test(message)) return 'Enter your SMS code.'
  if (/too many|rate limit|\b429\b/i.test(message)) return 'Too many attempts. Try again later.'
  if (/timed?\s*out|timeout/i.test(message)) return 'Request timed out. Try again.'
  if (/fetch failed|failed to fetch|network|ECONNREFUSED|ENOTFOUND|ERR_INTERNET_DISCONNECTED/i.test(message)) return 'Unable to connect. Try again.'
  if (step === 'verify' && /(?:code|otp).*(?:invalid|expired)|(?:invalid|expired).*(?:code|otp)/i.test(message)) {
    return 'Invalid or expired code. Try again or resend.'
  }
  return step === 'send' ? 'Could not send code. Check your number and try again.' : 'Could not verify code. Try again.'
}
