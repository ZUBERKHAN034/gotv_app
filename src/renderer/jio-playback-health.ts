import type { JioPlayerState } from '../../shared/contracts'

/** Detect a stuck live player without treating a deliberate pause as a failure. */
export class JioPlaybackHealth {
  private started = false
  private lastTime = -1
  private progressAt = 0

  reset() { this.started = false; this.lastTime = -1; this.progressAt = 0 }

  stalled(state: JioPlayerState | null, now: number): boolean {
    if (state?.playing && (!this.started || state.currentTime !== this.lastTime)) {
      this.started = true
      this.lastTime = state.currentTime
      this.progressAt = now
    } else if (state?.ready && state.paused && !state.ended && !state.mediaError) {
      this.progressAt = now
    }
    return this.started && now - this.progressAt >= 30_000
  }
}
