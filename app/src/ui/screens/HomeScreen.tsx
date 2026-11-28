import { getLesson } from '@runeazy/learn-content/lessons'
import { courseTopic } from '../../lib/course'
import { reviewOf } from '../../lib/home'
import { useAppStore } from '../../store/useAppStore'
import { useIsPhone } from '@runeazy/learn-engine/stage/useIsPhone'
import { CalmHome } from '../home/CalmHome'
import { understand } from '../home/doors'
import { goContinue, watchResume } from '../home/resume'
import { useHome } from '../home/useHome'
import { YouColumn } from '../home/YouColumn'
import type { NextSpec, Screen } from './types'

// Continue says where in an experiment's loop the visitor was, also after a reload: remember it as they go.
watchResume()

/** Home on the desk: one next step, your road, then the topics (CalmHome). On a phone, "you" draws the one column. */
function Contents() {
  return useIsPhone() ? null : <CalmHome />
}

/**
 * The title block of home (DESIGN.md 3): Last and the position; Review n (the questions missed last time, opening the
 * first of them); Next: Continue, and Then what follows it. First visit: Start the road's first topic, Then the next.
 */
function useNext(): NextSpec {
  const home = useHome()
  const { cont, first, start, road } = home
  if (cont) {
    const lesson = getLesson(cont.id)!
    const missed = reviewOf(lesson, home.progress[cont.id])
    return {
      position: ['Last', ...cont.position],
      // Review is always in the corner (DESIGN.md 3: never given way), so the corner keeps one shape; with nothing
      // missed it is Review 0, not pressable, and says when something comes to it.
      back: missed.length
        ? {
            label: `Review ${missed.length}`,
            icon: 'review',
            // A review attempt starts at the first question missed and counts nothing (it is marked scored).
            onClick: () => useAppStore.getState().reviewQuiz(cont.id, missed[0]),
          }
        : { label: 'Review 0', name: 'Nothing to review yet: a quiz question you miss comes back here', icon: 'review', onClick: () => {}, disabled: true },
      next: { small: 'Next: Continue', large: cont.large, onClick: () => goContinue(cont) },
      then: cont.then,
    }
  }
  const go = (first ? start : home.next) ?? courseTopic(road.ids[0])!
  const after = courseTopic(road.ids[road.ids.indexOf(go.id) + 1])
  return {
    position: [`${road.name} road`, `Topic ${Math.max(1, road.ids.indexOf(go.id) + 1)} of ${road.total}`],
    // Road words only: the position above says "Topic 8 of 16", so the course's own topic number would contradict it.
    next: { small: 'Next: Start', large: go.title, onClick: () => understand(go.id) },
    then: after ? { lead: 'On your road:', rest: after.title } : undefined,
  }
}

const HomeScreen: Screen = {
  kind: 'plain',
  Contents,
  Margin: YouColumn,
  Strip: () => null,
  useNext,
  labels: { margin: 'You' },
}
export default HomeScreen
