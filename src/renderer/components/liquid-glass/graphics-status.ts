/** Local diagnostics only; no graphics or account data is uploaded. */
const status = { engine: 'Not initialised', sweep: 'Not started', renderer: 'Not reported' }
export function reportGraphics(key: keyof typeof status, value: string) {
  status[key] = value
  window.dispatchEvent(new Event('go-tv:graphics-status'))
}
export function graphicsStatus() { return { ...status } }
