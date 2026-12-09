import type { Channel, Play, Program } from '../types'

export interface TVProvider {
  getChannels(): Promise<Channel[]>
  getEPG(channelId: string, offset?: number): Promise<Program[]>
  getPlaybackSource(channel: Channel): Promise<Play>
  getEmbeddedPlayerUrl(channel: Channel, preferredAudioLanguages?: string[]): Promise<string>
}
