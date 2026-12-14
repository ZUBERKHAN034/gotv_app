interface XmlNode {
  tagName: string
  attributes: Record<string, string>
  children: (XmlNode | string)[]
}
const children = (node: XmlNode, tag: string): XmlNode[] => node.children.filter((child): child is XmlNode => typeof child !== 'string' && child.tagName === tag)

function timelineRange(representation: XmlNode): [number, number] | null {
  const template = children(representation, 'SegmentTemplate')[0]
  const timeline = template && children(template, 'SegmentTimeline')[0]
  if (!timeline) return null
  const scale = Number(template.attributes.timescale || 1), offset = Number(template.attributes.presentationTimeOffset || 0)
  if (!(scale > 0) || !Number.isFinite(scale) || !Number.isFinite(offset)) return null
  let start = NaN, end = NaN
  for (const segment of children(timeline, 'S')) {
    const time = segment.attributes.t === undefined ? end : Number(segment.attributes.t)
    const duration = Number(segment.attributes.d), repeat = Number(segment.attributes.r || 0)
    // Open-ended repeats and inherited templates are left to the DASH parser.
    if (!Number.isFinite(time) || !(duration > 0) || !Number.isFinite(duration) || !Number.isSafeInteger(repeat) || repeat < 0) return null
    if (!Number.isFinite(start)) start = time
    end = time + duration * (repeat + 1)
  }
  return Number.isFinite(start) && Number.isFinite(end) && end > start ? [(start - offset) / scale, (end - offset) / scale] : null
}

/** Exclude isolated, non-overlapping timelines from otherwise aligned live variants.
 * A strict majority of at least three explicit timelines is required. Never rewrite
 * timestamps, static manifests, separate periods, or ambiguous/tied groups.
 */
export function filterMisalignedDashVariants(mpd: XmlNode) {
  if (mpd.tagName !== 'MPD' || mpd.attributes.type !== 'dynamic') return
  for (const period of children(mpd, 'Period')) for (const set of children(period, 'AdaptationSet')) {
    if (!['true', '1'].includes(set.attributes.segmentAlignment)) continue
    const representations = children(set, 'Representation')
    if (representations.length < 3) continue
    const ranges = representations.map(timelineRange)
    if (ranges.some(range => !range)) continue
    const overlap = (a: number, b: number) => ranges[a]![0] < ranges[b]![1] && ranges[b]![0] < ranges[a]![1]
    const groups = ranges.map((_, i) => ranges.map((_, j) => j).filter(j => overlap(i, j)))
    const majority = groups.reduce((best, group) => group.length > best.length ? group : best, [] as number[])
    if (majority.length <= representations.length / 2) continue
    const excluded = new Set(representations.filter((_, i) => !majority.some(j => overlap(i, j))))
    if (excluded.size) set.children = set.children.filter(child => typeof child === 'string' || !excluded.has(child))
  }
}
