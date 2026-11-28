import { messageNow } from '@runeazy/learn-content/lessons/ideas'
import { useAppStore, walkNow, walkthroughNow } from '../../store/useAppStore'
import type { NextSpec } from '../screens/types'

/** Use the lesson footer for both messages and steps as the learner advances. */
export function useLessonNext(spec: NextSpec, usesMessages: boolean): NextSpec {
  const walk = useAppStore(s => usesMessages ? walkNow(s) : null)
  const example = useAppStore(s => usesMessages ? walkthroughNow(s) : undefined)
  if (!walk || walk.overview) return spec
  const count = example?.steps[walk.step]?.packets?.length ?? 0
  const message = messageNow(walk)
  const position = message >= 0 && count > 0 && !spec.position.at(-1)?.startsWith('Message ')
    ? [...spec.position, `Message ${message + 1} of ${count}`]
    : spec.position
  if (!walk.moving && walk.sent >= count) return { ...spec, position }
  return {
    ...spec,
    position,
    next: walk.moving
      ? { small: 'Message on its way', large: `Message ${message + 1} of ${count}`, waiting: true }
      : { small: 'Next', large: `Message ${walk.sent + 1} of ${count}`, onClick: () => useAppStore.getState().walkNext() },
  }
}
