import { getLesson } from '@runeazy/learn-content/lessons'
import { plain } from '@runeazy/learn-engine/lib/text'
import { useAppStore } from '../../../store/useAppStore'

/**
 * The flag line's words for the live system now (DESIGN.md 8): "Live" or "Paused", how much traffic, and whether
 * anything is broken: "Live · 4 requests a second · Nothing is broken", or the parts that are down.
 */
export function useFlag(): { phrases: string[]; failure?: string; live: boolean } {
  const playing = useAppStore((s) => s.playing)
  const rps = useAppStore((s) => s.params.rps)
  const failed = useAppStore((s) => s.failedNodes)
  const lessonId = useAppStore((s) => s.lessonId)
  const modelFailure = useAppStore((s) => s.stats.flatMap((stat) => stat.failure ? [stat.failure] : []).join(' · '))
  const nodes = getLesson(lessonId)?.scene.nodes ?? []
  const phrases = [playing ? 'Live' : 'Paused']
  if (typeof rps === 'number') phrases.push(`${rps} ${rps === 1 ? 'request' : 'requests'} a second`)
  if (!failed.length && modelFailure) return { phrases, failure: modelFailure, live: playing }
  if (!failed.length) return { phrases: [...phrases, 'Nothing is broken'], live: playing }
  const names = failed.map((id) => plain(nodes.find((n) => n.id === id)?.label ?? id))
  const failure = names.length === 1 ? `${names[0]} is down` : names.length === 2 ? `${names[0]} and ${names[1]} are down` : `${names.length} parts are down`
  return { phrases, failure: [failure, modelFailure].filter(Boolean).join(' · '), live: playing }
}
