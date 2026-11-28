import { BUILD_CLOUD } from './buildCloud'
import { SUBJECTS } from './explore'
import { PRODUCT_IDS } from './products'
import type { SearchPlace } from './search'
import { SOFTWARE } from './software'

/** The places a topic belongs to, by where they live in the bar. */
export type HomeKind = 'Learn' | 'Tools' | 'Internals' | 'Build a cloud'

export interface TopicHome {
  kind: HomeKind
  name: string
  to: SearchPlace
}

/**
 * Every map a topic sits on (2026-11-18): a topic is not "number n of a course" but part of several maps at once, such
 * as System design and Distributed computing on Learn, Kafka in Tools, and How a cloud is built. In bar order.
 */
export function homesOf(id: string): TopicHome[] {
  const has = (levels: { items: unknown[] }[]) => levels.some((l) => l.items.includes(id))
  const out: TopicHome[] = []
  for (const s of SUBJECTS) if (!PRODUCT_IDS.has(s.id) && has(s.levels)) out.push({ kind: 'Learn', name: s.name, to: { subject: s.id } })
  const PLACE = [
    ['use', 'Tools', 'tools'],
    ['inside', 'Internals', 'internals'],
    ['cloud', 'Build a cloud', 'cloud'],
  ] as const
  for (const [track, kind, place] of PLACE)
    for (const sw of SOFTWARE) if (has(sw.page.levels.filter((l) => l.track === track))) out.push({ kind, name: sw.name, to: { place, item: sw.id } })
  if (has(BUILD_CLOUD.levels)) out.push({ kind: 'Build a cloud', name: BUILD_CLOUD.name, to: { place: 'cloud', item: 'how-a-cloud-is-built' } })
  return out
}
