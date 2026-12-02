import type { Channel, Play, Program } from '../types'
import type { TVProvider } from './provider'

/** Adapter from the sanitized desktop bridge to Vistaar's existing channel model. */
export const JioTVGoProvider: TVProvider = {
  async getChannels(): Promise<Channel[]> {
    const rows = await window.vistaarDesktop.getChannels()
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
  async getEPG(_channelId: string, _offset = 0): Promise<Program[]> {
    // The pinned JioTV Go release's EPG endpoint/schema has not yet been verified.
    return []
  },
  async getPlaybackSource(channel: Channel): Promise<Play> {
    return { url: 'jiotv-go-player:' + channel.id, dash: false, license: '' }
  },
  getEmbeddedPlayerUrl(channel: Channel): Promise<string> {
    return window.vistaarDesktop.getPlayerUrl(channel.id)
  },
}
