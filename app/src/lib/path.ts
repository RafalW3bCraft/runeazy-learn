import type { Lesson } from '@runeazy/learn-engine/types'
import { learnWalks } from '@runeazy/learn-content/lessons/ideas'

/**
 * A topic is not a list of steps to get through: it is something to zoom into. From far to near there are
 * five depths: the world (every topic), a real company's system, the idea (a small model of it that runs),
 * the inside of one of its parts, and the code. At the depth of the idea there are four ways to look: read
 * it idea by idea, watch whole examples, play with the live system, and check what stuck.
 *
 * `PathStep` names the six things a topic has on screen (the four ways to look, plus Real world and Inside).
 * They are suggested in this order: the idea first, then see it work, then the real world, then inside.
 */
export type PathStep = 'watch' | 'learn' | 'inside' | 'try' | 'quiz' | 'real'

export const PATH: Record<PathStep, { label: string; title: string; about: string }> = {
  learn: { label: 'Idea', title: 'Idea', about: 'Read one idea at a time and step through the visual at your own pace.' },
  watch: { label: 'Examples', title: 'Examples', about: 'Whole examples, step by step: how it runs, how it fails, what it costs.' },
  real: { label: 'Real system', title: 'Real system', about: 'A real company, and how it does this.' },
  inside: { label: 'Inside', title: 'Inside', about: 'Inside a part: its data structures, and the code behind them.' },
  try: { label: 'Try it', title: 'Try it', about: 'The live system: change the controls, break parts, watch the numbers.' },
  quiz: { label: 'Quiz', title: 'Quiz', about: 'Pick the best answer. One Think again before the answer is shown.' },
}

/** The lane's three groups of steps, in order (DESIGN.md 3): what the brackets over the step tabs say. */
export const LANE: { group: 'Understand' | 'Practise' | 'Go deeper'; steps: PathStep[] }[] = [
  { group: 'Understand', steps: ['learn', 'watch'] },
  { group: 'Practise', steps: ['try', 'quiz'] },
  { group: 'Go deeper', steps: ['real', 'inside'] },
]

/** The core steps: a topic is done when these are (DESIGN.md 3, "Core steps are underlined"). */
export const CORE_STEPS: readonly PathStep[] = ['learn', 'try', 'quiz']

/**
 * The order Next goes through a topic's steps from Idea through Inside, including the activities the topic has.
 */
export function stepOrder(lesson: Pick<Lesson, 'walkthroughs' | 'inside'>): PathStep[] {
  const has = pathSteps(lesson)
  const order: PathStep[] = ['learn', 'watch', 'try', 'quiz', 'real', 'inside']
  return order.filter((step) => has.includes(step))
}

/** What a topic has, in the order it is suggested. A topic with no examples, or nothing to look inside, has no such step. */
export function pathSteps(lesson: Pick<Lesson, 'walkthroughs' | 'inside'>): PathStep[] {
  const steps: PathStep[] = ['learn', 'watch', 'real', 'inside', 'try', 'quiz']
  return steps.filter((s) => (s !== 'watch' || lesson.walkthroughs.length > 0) && (s !== 'inside' || (lesson.inside?.length ?? 0) > 0))
}

/** Which step is on screen, from how the stage (`mode`) and the side panel (`step`) are set. */
export function pathOf(mode: 'walkthrough' | 'playground', step: 'learn' | 'idea' | 'inside' | 'real' | 'explore' | 'build' | 'quiz', hasWatch: boolean): PathStep {
  if (step === 'real') return 'real'
  if (step === 'idea') return 'learn'
  if (step === 'inside') return 'inside'
  if (mode === 'walkthrough' && hasWatch) return 'watch'
  if (step === 'learn') return 'learn'
  if (step === 'quiz') return 'quiz'
  return 'try'
}

const staged = new WeakMap<Lesson, Lesson>()
const ideaStages = new WeakMap<Lesson, Lesson>()

/**
 * What the 3D stage plays. In the Real world step that is the real system (its own parts and its one example,
 * from realworld.json), in the Learn step the topic's ideas, each a short scene (learn.json), and everywhere else the topic's classroom scene and examples. The result has the same
 * shape as a lesson, so the stage, the controls, the log and the step panel need not know the difference.
 */
export function stageLesson(lesson: Lesson, step: string): Lesson {
  if (step === 'idea') {
    let ideas = ideaStages.get(lesson)
    if (!ideas) {
      ideas = { ...lesson, walkthroughs: learnWalks(lesson) }
      ideaStages.set(lesson, ideas)
    }
    return ideas
  }
  const real = lesson.real
  if (step !== 'real' || !real?.scene || !real.walk) return lesson
  let stage = staged.get(lesson)
  if (!stage) {
    stage = { ...lesson, scene: real.scene, walkthroughs: [real.walk] }
    staged.set(lesson, stage)
  }
  return stage
}
