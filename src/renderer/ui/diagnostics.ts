import { graphicsStatus } from '../components/liquid-glass/graphics-status'
import { h } from '../dom'
import { Platform } from '../platform'
import { App, type Screen } from './app'

/** Read-only playback details, opened from About. */
export function diagnosticsScreen(p?: { onCancel?: () => void }): Screen {
  let disposed = false
  let serviceReady = 'Checking…', desktopRuntime = 'Checking…', widevineState = 'Checking…', licenseState = 'No request observed', playerState = 'No player metrics observed'
  let removeServiceListener: (() => void) | null = null
  let removeLicenseListener: (() => void) | null = null
  let removePlayerMetricsListener: (() => void) | null = null

  let gpu = 'Checking…'
  const motion = matchMedia('(prefers-reduced-motion: reduce)')
  const values = new Map<string, HTMLElement>()
  const labels = ['Device', 'Electron / Chromium', 'Widevine / EME', 'Last license request', 'Channel player media', 'Graphics acceleration', 'Glass engine', 'Graphics renderer', 'Last sweep', 'Motion preference']
  const el = h('div', { class: 'modal-diagnostics' },
    h('p', { class: 'diagnostics-intro' }, 'Runtime and playback information for troubleshooting.'),
    h('dl', { class: 'diagnostics-details' }, labels.map(label => {
      const value = h('dd'); values.set(label, value)
      return h('div', { class: 'diagnostics-row' }, h('dt', null, label), value)
    })))
  function refreshDiagnostics() {
    if (disposed) return
    const graphics = graphicsStatus()
    const data = [Platform.name + ' · Chromium ' + Platform.chromium, desktopRuntime, widevineState, licenseState, playerState, gpu, graphics.engine, graphics.renderer, graphics.sweep, motion.matches ? 'Reduced motion' : 'Animations enabled']
    labels.forEach((label, i) => { values.get(label)!.textContent = data[i] })
  }
  refreshDiagnostics()
  return {
    el,
    mount() {
      window.addEventListener('go-tv:graphics-status', refreshDiagnostics)
      motion.addEventListener('change', refreshDiagnostics)
      void window.goTvDesktop.getRuntime().then(async (runtime) => {
        gpu = Object.entries(runtime.graphics || {}).map(([key, value]) => `${key}: ${value}`).join('; ') || 'Not reported'
        serviceReady = runtime.service.running ? 'ready' : 'stopped'
        desktopRuntime = `${runtime.electron} / ${runtime.chromium} · ${runtime.platform} ${runtime.architecture}; Local service ${serviceReady}`
        const component = runtime.cdm.status ? JSON.stringify(runtime.cdm.status) : runtime.cdm.error || 'not reported'
        widevineState = `Component ${component}; checking EME…`
        refreshDiagnostics()
        if (typeof navigator.requestMediaKeySystemAccess !== 'function') { widevineState = 'EME API unavailable'; refreshDiagnostics(); return }
        try {
          const access = await navigator.requestMediaKeySystemAccess('com.widevine.alpha', [{
            initDataTypes: ['cenc'], distinctiveIdentifier: 'optional', persistentState: 'optional', sessionTypes: ['temporary'],
            videoCapabilities: [{ contentType: 'video/mp4; codecs="avc1.640028"', robustness: '' }],
            audioCapabilities: [{ contentType: 'audio/mp4; codecs="mp4a.40.2"', robustness: '' }],
          }])
          await access.createMediaKeys()
          widevineState = `EME exposed; MediaKeys created; ${component}`
        } catch (error) { widevineState = `EME/CDM failed: ${error instanceof Error ? error.message : String(error)}` }
        refreshDiagnostics()
      }).catch((error) => { desktopRuntime = error instanceof Error ? error.message : 'Runtime query failed'; refreshDiagnostics() })
      removeServiceListener = window.goTvDesktop.onServiceState((state) => {
        serviceReady = state.running ? 'ready' : 'stopped'
        desktopRuntime = `${desktopRuntime.split('; Local service')[0]}; Local service ${serviceReady}`
        refreshDiagnostics()
      })
      removeLicenseListener = window.goTvDesktop.onLicenseResult((result) => { licenseState = result.error || result.result; refreshDiagnostics() })
      removePlayerMetricsListener = window.goTvDesktop.onPlayerMetrics((metrics) => {
        const frames = metrics.decodedFrames === null ? 'frames n/a' : `frames ${metrics.decodedFrames}`
        const audio = metrics.decodedAudioBytes === null ? 'audio bytes n/a' : `audio bytes ${metrics.decodedAudioBytes}`
        const dimensions = metrics.width && metrics.height ? `${metrics.width}×${metrics.height}` : 'no video dimensions'
        playerState = `#${metrics.channelId}: ${metrics.state}, ${dimensions}, ${frames}, ${audio}${metrics.mediaError === null ? '' : `, media error ${metrics.mediaError}`}`
        refreshDiagnostics()
      })
    },
    unmount() { disposed = true; window.removeEventListener('go-tv:graphics-status', refreshDiagnostics); motion.removeEventListener('change', refreshDiagnostics); removeServiceListener?.(); removeLicenseListener?.(); removePlayerMetricsListener?.() },
    onBack() { if (p?.onCancel) p.onCancel(); else App.go('settings', { cat: 2 }); return true },
  }
}
