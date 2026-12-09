import { parseM3u } from './free'
import { text as fetchText } from './api'
import { Store } from './store'
import { presetOf, presetUrl } from './playlist-sources'
import type { Channel } from './types'

const DAY = 24 * 60 * 60_000

/** Preloaded alternatives for exact tvg-id matches. No stream probing occurs on the playback failure path. */
export const FreeFallback = {
  alternatives: new Map<string, Channel>(),
  loading: null as Promise<void> | null,
  signature: '',

  async load(primary: Channel[], source: string): Promise<void> {
    const selected = presetOf(Store.playlistUrl)
    if (source !== 'validated' || selected?.source !== 'validated' || selected.code === 'all' || !primary.length) {
      this.alternatives.clear(); this.signature = ''; return
    }
    const code = selected.code
    const cacheKey = 'free-fallback:iptv-org:' + code
    const cacheAt = cacheKey + ':at'
    const signature = code + '|' + primary.map((c) => `${(c.tvgId || '').trim().toLowerCase()}:${c.url || ''}`).sort().join('|')
    if (signature === this.signature) return
    if (this.loading) { await this.loading; if (signature !== this.signature) await this.load(primary, source); return }
    this.signature = signature
    this.loading = (async () => {
      let body = Store.str(cacheKey)
      const cachedAt = Number(Store.str(cacheAt) || 0)
      if (!body || Date.now() - cachedAt >= DAY) {
        try {
          const fresh = await fetchText(presetUrl('iptv-org', code))
          if (fresh.trim().startsWith('#EXTM3U')) {
            body = fresh
            try { Store.put(cacheKey, fresh); Store.put(cacheAt, String(Date.now())) } catch { /* in-memory catalogue still works */ }
          }
        } catch { /* last known-good backup catalogue remains usable */ }
      }
      if (!body || signature !== this.signature) return
      const parsed = parseM3u(body)
      if (!parsed) return
      const wanted = new Map<string, Channel>()
      for (const channel of primary) {
        const id = (channel.tvgId || '').trim().toLowerCase()
        if (id) wanted.set(id, channel)
      }
      const alternatives = new Map<string, Channel>()
      for (const backup of parsed.channels) {
        const id = (backup.tvgId || '').trim().toLowerCase()
        const original = wanted.get(id)
        if (!id || !original || backup.url === original.url) continue
        // This renderer's HTML media element cannot apply VLC per-stream headers.
        // Retain them in parsing, but only choose backups this player can request faithfully.
        if (backup.ua || backup.ref) continue
        alternatives.set(original.id, { ...backup, id: original.id, tvgId: original.tvgId })
      }
      if (signature === this.signature) this.alternatives = alternatives
    })().finally(() => { this.loading = null })
    return this.loading
  },

  async forChannel(channel: Channel): Promise<Channel | null> {
    if (this.loading) {
      const ready = await Promise.race([
        this.loading.then(() => true),
        new Promise<boolean>((resolve) => window.setTimeout(() => resolve(false), 5_000)),
      ])
      if (!ready) return null
    }
    return this.alternatives.get(channel.id) || null
  },
}
