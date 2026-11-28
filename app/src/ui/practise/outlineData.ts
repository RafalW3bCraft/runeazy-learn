import type { Lesson, Walkthrough } from '@runeazy/learn-engine/types'
import { ideasOf, learnWalks } from '@runeazy/learn-content/lessons/ideas'
import { minutes, type Outline } from '../../lib/outline'
import { tryList } from '../../lib/markdown'
import type { PathStep } from '../../lib/path'

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** An example's kind as the outline's chip says it, and the chip's colour. */
export const KIND_CHIP: Record<NonNullable<Walkthrough['kind']>, { label: string; kind: 'failed' | 'slow' | 'plain' }> = {
  failure: { label: 'Failure', kind: 'failed' },
  tradeoff: { label: 'Trade-off', kind: 'slow' },
  normal: { label: 'Normal', kind: 'plain' },
}

/** What a step of the topic holds, in a few words, for its row of the outline (13): "6 ideas, 11 scenes". */
export function stepHolds(lesson: Lesson, step: PathStep, o: Outline): string {
  switch (step) {
    case 'learn': {
      const scenes = learnWalks(lesson).reduce((n, w) => n + w.steps.length, 0)
      return `${plural(o.ideas.count, 'idea')}${scenes ? `, ${plural(scenes, 'scene')}` : ''}`
    }
    case 'watch': {
      const n = (k: string) => lesson.walkthroughs.filter((w) => (w.kind ?? 'normal') === k).length
      const parts = [n('failure') && plural(n('failure'), 'failure'), n('tradeoff') && plural(n('tradeoff'), 'trade-off'), n('normal') && `${n('normal')} normal`].filter(Boolean)
      return `${plural(lesson.walkthroughs.length, 'example')}${parts.length ? `: ${parts.join(', ')}` : ''}`
    }
    case 'try':
      return lesson.missions.length ? `${plural(lesson.missions.length, 'challenge')} and the Sandbox` : `${plural(tryList(lesson.content).length, 'experiment')} and the Sandbox`
    case 'quiz':
      return plural(lesson.quiz.length, 'question')
    case 'real':
      return lesson.real ? `${lesson.real.company}, ${lesson.real.system} (${lesson.real.asOf})${lesson.real.walk ? `: ${plural(lesson.real.walk.steps.length, 'step')}` : ''}` : ''
    case 'inside': {
      const views = lesson.inside ?? []
      const build = views.filter((v) => v.id.startsWith('build')).length
      return `${plural(views.length, 'view')}, ${plural(views.reduce((n, v) => n + v.steps.length, 0), 'step')}${build ? `, ${build} to build` : ''}`
    }
  }
}

/** The step's "about" minutes on the outline. */
export function stepMinutes(step: PathStep, o: Outline): number {
  const g = { learn: o.ideas, watch: o.examples, try: o.experiments, quiz: o.quiz, real: o.real, inside: o.views }[step]
  return minutes(g.seconds)
}

/** "You will be able to explain": the topic's ideas after the overview, as the outline names them. */
export function explainable(lesson: Lesson): string[] {
  return ideasOf(lesson)
    .filter((i) => i.id !== 'overview')
    .map((i) => i.term)
}
