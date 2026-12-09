import { Free } from './free'
import { DEFAULT_PLAYLIST, Store } from './store'
import type { Program } from './types'

const INDIA_GUIDE = 'https://iptv-epg.org/files/epg-in.xml.gz'
const INDIA_BACKUP_GUIDE = 'https://www.open-epg.com/files/india.xml.gz'
let seedPromise: Promise<void> | null = null

async function seedIndiaGuide(): Promise<void> {
  if (Store.playlistUrl !== DEFAULT_PLAYLIST || Store.str('freeGuideDefaultDecision')) return
  if (!seedPromise) seedPromise = (async () => {
    const status = await window.goTvDesktop.getFreeGuideStatus()
    if (!status.sources.length) {
      await window.goTvDesktop.addFreeGuideUrl(INDIA_GUIDE)
      await window.goTvDesktop.addFreeGuideUrl(INDIA_BACKUP_GUIDE)
    }
    Store.put('freeGuideDefaultDecision', '1')
  })().catch(() => { seedPromise = null })
  await seedPromise
}

/** Free TV guide data never comes from Jio or from a guessed same-name channel. */
export const FreeGuide = {
  async programmes(channelId: string, offset = 0): Promise<Program[]> {
    const channel = Free.channels.find((item) => item.id === channelId)
    if (!channel?.tvgId) return []
    const ids = Free.channels.map((item) => item.tvgId).filter((id): id is string => !!id)
    try {
      await seedIndiaGuide()
      return await window.goTvDesktop.getFreeEPG(channel.tvgId, ids, offset)
    }
    catch { return [] }
  },
}
