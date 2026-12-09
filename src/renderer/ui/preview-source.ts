import { Catalog } from '../catalog'
import type { Channel } from '../types'

/** Public stream used by the channel browser and muted artwork previews. */
export function publicPreviewSource(ch: Channel): Channel | null {
  if (ch.url) return ch
  // The protected Jio player belongs in the full player, not a muted preview.
  return Catalog.freeTwinOf(ch.id)
}
