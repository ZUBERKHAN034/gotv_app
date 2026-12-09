import { checkJioPremiumEntitlement } from './providers/jiotv-go'
import type { Channel } from './types'

export type PremiumEntitlement = 'entitled' | 'not-entitled' | 'unknown'

const TTL = 10 * 60_000
const MAX_CHECKS = 3
const cache = new Map<string, { value: PremiumEntitlement; at: number }>()
const pending = new Map<string, Promise<PremiumEntitlement>>()
const queue: Array<{ channel: Channel; generation: number; resolve: (value: PremiumEntitlement) => void }> = []
let running = 0
let generation = 0

function pump() {
  while (running < MAX_CHECKS && queue.length) {
    const task = queue.shift()!
    if (task.generation !== generation) { task.resolve('unknown'); continue }
    running++
    void checkJioPremiumEntitlement(task.channel).catch(() => 'unknown' as const).then((value) => {
      if (task.generation === generation) {
        cache.set(task.channel.id, { value, at: Date.now() })
        pending.delete(task.channel.id)
      }
      task.resolve(task.generation === generation ? value : 'unknown')
    }).finally(() => { running--; pump() })
  }
}

export const PremiumAccess = {
  cached(id: string): PremiumEntitlement | null {
    const hit = cache.get(id)
    return hit && Date.now() - hit.at < TTL ? hit.value : null
  },
  check(channel: Channel): Promise<PremiumEntitlement> {
    const hit = this.cached(channel.id)
    if (hit) return Promise.resolve(hit)
    const existing = pending.get(channel.id)
    if (existing) return existing
    let resolve!: (value: PremiumEntitlement) => void
    const promise = new Promise<PremiumEntitlement>((done) => { resolve = done })
    pending.set(channel.id, promise)
    queue.push({ channel, generation, resolve })
    pump()
    return promise
  },
  reset() {
    generation++
    cache.clear()
    pending.clear()
    queue.splice(0).forEach((task) => task.resolve('unknown'))
  },
}
