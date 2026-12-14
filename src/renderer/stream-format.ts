export type StreamFormat = 'hls' | 'dash' | 'native'

export function formatFromUrl(url: string): StreamFormat | null {
  try {
    const path = new URL(url).pathname
    if (/\.m3u8$/i.test(path)) return 'hls'
    if (/\.mpd$/i.test(path)) return 'dash'
    if (/\.(mp4|webm|mp3|aac|ogg|wav)$/i.test(path)) return 'native'
  } catch { /* The media element reports invalid URLs. */ }
  return null
}

export function formatFromResponse(mime: string, prefix: string): StreamFormat | null {
  if (/application\/dash\+xml/i.test(mime) || /<MPD(?:\s|>)/i.test(prefix)) return 'dash'
  if (/(?:application|audio)\/(?:vnd\.apple\.mpegurl|x-mpegurl|mpegurl)/i.test(mime) || /^\s*#EXTM3U/.test(prefix)) return 'hls'
  return null
}

const detected = new Map<string, StreamFormat>()

/** Probe only ambiguous URLs; never download a complete video to identify it. */
export async function detectStreamFormat(url: string, signal: AbortSignal): Promise<StreamFormat> {
  const known = formatFromUrl(url) || detected.get(url)
  if (known) return known
  try {
    const response = await fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]) })
    const reader = response.body?.getReader()
    let format = formatFromResponse(response.headers.get('content-type') || '', '')
    try {
      if (response.ok && !format && reader) {
        const decoder = new TextDecoder(); let prefix = ''
        while (prefix.length < 16384) {
          const chunk = await reader.read()
          if (chunk.done) break
          prefix += decoder.decode(chunk.value.subarray(0, 16384 - prefix.length), { stream: true })
          format = formatFromResponse('', prefix)
          if (format) break
        }
      }
    } finally { await reader?.cancel().catch(() => {}) }
    if (response.ok && format) {
      if (detected.size >= 128) detected.delete(detected.keys().next().value!)
      detected.set(url, format)
      return format
    }
  } catch { /* Native playback can still work when a server disallows CORS probes. */ }
  if (signal.aborted) throw new DOMException('Playback cancelled', 'AbortError')
  return 'native'
}
