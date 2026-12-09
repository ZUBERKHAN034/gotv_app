/** Desktop platform adapter. TV-specific services remain only in the upstream checkout. */
export const Platform = {
  get isWebOS(): boolean { return false },
  get isTizen(): boolean { return false },
  get name(): string { return 'Electron Desktop' },
  get chromium(): number { return parseInt((/Chrome\/(\d+)/.exec(navigator.userAgent) || [])[1] || '0', 10) },
  get hasService(): boolean { return false },
  luna(_method: string, _params: unknown, _timeoutMs = 20000): Promise<any> {
    return Promise.reject(new Error('TV service is unavailable on desktop'))
  },
  init(): void {
    if (/Macintosh|Mac OS X/.test(navigator.userAgent)) document.documentElement.classList.add('mac-titlebar')
  },
  exit(): void { window.close() },
}
