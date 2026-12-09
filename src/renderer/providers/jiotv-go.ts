import type { Channel, Play, Program } from '../types'
import type { TVProvider } from './provider'

/** Account entitlement is checked by JioTV Go; the renderer receives only a three-state result. */
export function checkJioPremiumEntitlement(channel: Channel): Promise<'entitled' | 'not-entitled' | 'unknown'> {
  return window.goTvDesktop.checkPremiumEntitlement(channel.id)
}

/** Adapter from the sanitized desktop bridge to the shared channel model. */
export const JioTVGoProvider: TVProvider = {
  async getChannels(): Promise<Channel[]> {
    const rows = await window.goTvDesktop.getChannels()
    return rows.map((row): Channel => ({
      id: row.id,
      name: row.name,
      order: row.order,
      lang: row.languageId,
      hd: row.hd,
      logo: row.logo,
      url: '',
      ua: '',
      ref: '',
      cat: row.genreId,
      premium: row.premium,
    }))
  },
  async getEPG(channelId: string, offset = 0): Promise<Program[]> {
    try { return await window.goTvDesktop.getEPG(channelId, offset) }
    catch { return [] }
  },
  async getPlaybackSource(channel: Channel): Promise<Play> {
    return { url: 'jiotv-go-player:' + channel.id, dash: false, license: '' }
  },
  getEmbeddedPlayerUrl(channel: Channel, preferredAudioLanguages: string[] = []): Promise<string> {
    return window.goTvDesktop.getPlayerUrl(channel.id, preferredAudioLanguages)
  },
}
