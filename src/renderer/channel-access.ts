import type { Channel } from './types'
import type { PremiumEntitlement } from './premium-access'

/** Access route, not a claim that a remote live stream is currently online. */
export function channelAccess(channel: Channel, entitlement: PremiumEntitlement | null, freeMatch: boolean, catalogueReady = true) {
  const premium = !channel.url && channel.premium
  if (!premium) return { premium, state: 'direct', icon: 'play', via: '', detail: `Play via ${channel.url ? 'Go TV' : 'Jio TV'}.` }
  if (entitlement === 'entitled') return { premium, state: 'included', icon: 'play', via: '', detail: 'Premium channel. Play via your Jio TV subscription.' }
  if (freeMatch) return { premium, state: 'go-tv', icon: 'play', via: 'Go TV', detail: 'Premium Jio TV channel. A matching Go TV stream is available as an alternative; live stream availability can vary.' }
  if (entitlement === 'not-entitled' && catalogueReady) return { premium, state: 'locked', icon: 'lock', via: '', detail: 'Premium channel. Jio TV subscription required; no matching Go TV stream was found.' }
  return { premium, state: 'unknown', icon: 'info', via: '', detail: 'Premium channel. Playback access has not been confirmed yet.' }
}
