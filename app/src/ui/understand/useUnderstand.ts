import { useSyncExternalStore } from 'react'
import type { Lesson, Walkthrough } from '@runeazy/learn-engine/types'
import { courseTopic } from '../../lib/course'
import { ideasOf, learnWalks, type After } from '@runeazy/learn-content/lessons/ideas'
import { narrationNow, subscribeNarration } from '@runeazy/learn-engine/lib/narration'
import { nextOf, openTopic, goOn } from '../../lib/next'
import { examplesInOrder } from '../../lib/outline'
import { PATH, stepOrder, type PathStep } from '../../lib/path'
import { plain } from '@runeazy/learn-engine/lib/text'
import { useAppStore } from '../../store/useAppStore'

/** What the stage says now (the narration card, folded or not): the same message the strip's in-flight cell shows. */
export const useNarration = () => useSyncExternalStore(subscribeNarration, narrationNow, narrationNow)

/** A part's name on the stage, without its markup: "App Server". */
export const partName = (lesson: Lesson, id: string) => plain(lesson.scene.nodes.find((n) => n.id === id)?.label ?? id)

/** "Users to App Server": where a message goes, first part to last. */
export const routeOf = (lesson: Lesson, path: string[]) => `${partName(lesson, path[0])} to ${partName(lesson, path[path.length - 1])}`

/** The topic's title as the course numbers it ("Caching"). */
export const topicTitle = (lesson: Lesson) => courseTopic(lesson.meta.id)?.title ?? lesson.meta.title

const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve']
/** A count in words up to twelve, else in figures: "The six ideas". */
export const inWords = (n: number) => WORDS[n] ?? String(n)

/** The idea scenes as Next needs them: each idea's name and its scenes' titles and message counts. */
export function ideaAts(lesson: Lesson) {
  return learnWalks(lesson).map((w, i) => ({ term: ideasOf(lesson)[i]?.term ?? w.title, scenes: w.steps.map((s) => ({ title: s.title, messages: s.packets?.length ?? 0 })) }))
}

/** The topic's examples in the order the defaults show them, and where the one on the stage sits in it. */
export function exampleOrder(lesson: Lesson, example: number) {
  const order = examplesInOrder(lesson)
  const k = Math.max(0, order.findIndex((o) => o.index === example))
  return { order, k }
}

/**
 * "Example 4 of 5, failures first" (Workbench), "Example 1 of 5" (Guided). The number is the example's own (its place
 * in walkthroughs.json, as the outline lists it): "failures first" is an order of the list, not a renumbering.
 */
export const exampleCount = (index: number, of: number) => `Example ${index + 1} of ${of}`

/** The word a kind of example is called by in the kicker and the chips: "failure", "pitfall"; nothing for the normal path. */
export const KIND_WORD: Record<NonNullable<Walkthrough['kind']>, string | undefined> = { normal: undefined, failure: 'Failure', tradeoff: 'Pitfall' }

/** How a step after this one is named on Next and Then: "Try it: experiment 1 of 5", "Quiz: 4 questions", "Examples". */
function stepWords(lesson: Lesson, step: PathStep): { large: string; next?: string } {
  if (step === 'try') {
    const what = lesson.missions.length > 0 ? 'challenge' : 'experiment'
    return { large: what === 'challenge' ? 'Challenges' : 'Experiments' }
  }
  if (step === 'quiz') return { large: `Quiz: ${lesson.quiz.length} questions` }
  if (step === 'real' && lesson.real) return { large: `Real system: ${lesson.real.company}, ${lesson.real.system}` }
  return { large: PATH[step].label }
}

/**
 * What follows the last idea (from 'learn') or the last example (from 'watch'), as Next and Then say it: the next
 * step of stepOrder for the defaults in force, or the next topic. Pressing it is goOn (one write).
 */
export function afterStep(lesson: Lesson, from: PathStep): After & { go: () => void } {
  const go = () => goOn(lesson, from)
  const to = nextOf(lesson, from)
  if (!to) return { small: 'The last topic', large: 'All topics', go: () => useAppStore.getState().navigate({}) }
  if (to.topic) {
    const t = courseTopic(to.topic.id)
    return { small: 'Next topic', large: t ? t.title : to.topic.title, go: () => openTopic(to.topic.id) }
  }
  const words = stepWords(lesson, to.step)
  const order = stepOrder(lesson)
  const later = order[order.indexOf(to.step) + 1]
  const then = words.next ? { lead: words.next } : later ? { lead: stepWords(lesson, later).large } : undefined
  return { small: 'Next', large: words.large, then, go }
}
