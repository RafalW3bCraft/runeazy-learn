import type { Lesson } from '@runeazy/learn-engine/types'
import { getLab } from '@runeazy/learn-content/lessons/labs'
import { courseTopic } from '../../lib/course'
import { settle, taskText } from '@runeazy/learn-engine/lib/loop'
import { tryList } from '../../lib/markdown'
import { goOn, nextReleasedTopic, openTopic } from '../../lib/next'
import { PATH, stepOrder, type PathStep } from '../../lib/path'
import { useAppStore } from '../../store/useAppStore'
import type { NextSpec } from '../screens/types'
import { missionOn } from '../Challenges'
import { askWhy, openSandbox, setUp } from './actions'
import { nextExperiment, showExperiment, useTry } from './useTry'

const NONE: string[] = []

/** What a step is called on Next and Then (DESIGN.md 3): "Quiz: 4 questions", "Real system: Facebook, Memcache". */
export function stepWords(lesson: Lesson, step: PathStep): { small: string; large: string; lead: string; rest?: string } {
  if (step === 'quiz') return { small: 'Next: Quiz', large: `${lesson.quiz.length} questions`, lead: 'Quiz:', rest: `${lesson.quiz.length} questions` }
  if (step === 'real' && lesson.real) return { small: 'Next: Real system', large: `${lesson.real.company}, ${lesson.real.system}`, lead: 'Real system:', rest: `${lesson.real.company}, ${lesson.real.system}` }
  if (step === 'try') {
    const n = lesson.missions.length || tryList(lesson.content).length
    const first = lesson.missions[0]?.title ?? (lesson.experiments?.[0] ? taskText(lesson.experiments[0].do, lesson.scene.sim?.controls ?? []) : '')
    const kind = lesson.missions.length ? 'Challenge' : 'Experiment'
    return { small: 'Next: Try it', large: `${kind} 1 of ${n}`, lead: 'Try it:', rest: `${kind.toLowerCase()} 1 of ${n}${first ? `, ${first}` : ''}` }
  }
  return { small: 'Next', large: PATH[step].label, lead: PATH[step].label }
}

/** Next and Then from Try it to the step after it (the quiz, mostly), or the next topic. */
function leave(lesson: Lesson): Pick<NextSpec, 'next' | 'then'> {
  const order = stepOrder(lesson)
  const i = order.indexOf('try')
  const after = order[i + 1]
  const later = order[i + 2]
  const topic = nextReleasedTopic(lesson.meta.id)
  if (!after)
    return topic
      ? { next: { small: 'Next topic', large: topic.title, onClick: () => openTopic(topic.id) } }
      : { next: { small: 'The last topic', large: 'All topics', onClick: () => useAppStore.getState().navigate({}) } }
  const w = stepWords(lesson, after)
  const then = later ? stepWords(lesson, later) : topic ? { lead: topic.title, rest: undefined } : undefined
  return { next: { small: w.small, large: w.large, onClick: () => goOn(lesson, 'try') }, then: then && { lead: then.lead, rest: then.rest } }
}

/**
 * The title block on Try it (DESIGN.md 3, the Next and Then table): Predict waits for a guess ("Next: Do · Pick a guess
 * first"), Do offers to do it, Watch counts down to Why, Why goes on to the next experiment, the last one and the
 * Sandbox to the quiz. Challenges go one by one, then to the Sandbox; the code lab back to them.
 */
export function useTryNext(): NextSpec {
  const t = useTry()
  const playing = useAppStore(s => s.playing)
  const active = useAppStore((s) => s.activeMission)
  const missionsDone = useAppStore((s) => (s.lessonId ? (s.progress[s.lessonId]?.missions ?? NONE) : NONE))
  const s = useAppStore.getState
  if (!t) return { position: ['Topics'], next: { small: 'Next', large: 'Topics', onClick: () => s().navigate({}) } }
  const { lesson } = t
  const title = courseTopic(lesson.meta.id)?.title ?? lesson.meta.title
  const order = stepOrder(lesson)
  const before = order[order.indexOf('try') - 1]
  const back: NextSpec['back'] = before ? { label: 'Back', onClick: () => s().goPath(before) } : { label: 'Back', name: 'Back to all topics', onClick: () => s().navigate({}) }
  const out = leave(lesson)
  const controls = lesson.scene.sim?.controls ?? []
  const task = (i: number) => (lesson.experiments?.[i] ? taskText(lesson.experiments[i].do, controls) : undefined)

  if (t.mode === 'lab') {
    const lab = getLab(lesson.meta.id)
    return { position: [title, 'Try it', 'Code lab'], back: { label: 'Back', onClick: () => s().setStep('explore') }, ...out, then: out.then ?? (lab ? { lead: lab.title } : undefined) }
  }
  if (t.mode === 'sandbox') return { position: [title, 'Try it', 'Sandbox'], back, ...out }
  if (t.mode === 'challenges') {
    const m = missionOn(lesson, t.challenge, active, missionsDone)
    const at = m ? lesson.missions.indexOf(m) : 0
    const n = lesson.missions.length
    const nm = lesson.missions[at + 1]
    const position = [title, 'Try it', `Challenge ${at + 1} of ${n}`]
    if (nm) return { position, back, next: { small: `Next: Challenge ${at + 2} of ${n}`, large: nm.title, onClick: () => s().navigate({ lessonId: lesson.meta.id, path: 'try', practice: { kind: 'challenge', id: nm.id } }) }, then: lesson.missions[at + 2] ? { lead: `Challenge ${at + 3} of ${n}:`, rest: lesson.missions[at + 2].title } : { lead: 'Sandbox:', rest: 'every control, no task' } }
    return { position, back, next: { small: 'Next: Sandbox', large: 'Every control, no task', onClick: openSandbox }, then: out.next.small.startsWith('Next: ') ? { lead: `${out.next.small.slice(6)}:`, rest: out.next.large } : undefined }
  }

  const phase = { predict: 'Make a prediction', do: 'Set up the experiment', watch: 'Observe the readings', why: 'Review the result' }[t.phase]
  const position = [title, 'Try it', `Experiment ${t.index + 1} of ${t.count}`, phase]
  const n = nextExperiment(t.count, t.index, t.doneList)
  const following = n >= 0 ? { lead: `Experiment ${n + 1} of ${t.count}:`, rest: task(n) } : out.next.small.startsWith('Next: ') ? { lead: `${out.next.small.slice(6)}:`, rest: out.next.large } : undefined
  if (t.phase === 'predict') return { position, back, next: { small: 'Next: Do', large: 'Pick a guess first', waiting: true }, then: { lead: 'Do:', rest: task(t.index) } }
  if (t.phase === 'do')
    return { position, back, next: { small: 'Next: Watch', large: 'Run the experiment', onClick: () => setUp(t.index) }, then: { lead: 'Watch:', rest: t.experiment?.watch.join(' and ') } }
  if (t.phase === 'watch') {
    const left = settle(t.held, t.wait).left
    return {
      position,
      back,
      next: t.resultReady
        ? { small: 'Next: Why', large: 'Read the result', onClick: () => askWhy(t.key) }
        : !playing
          ? { small: 'Watch', large: 'Run the simulation', onClick: () => s().setPlaying(true) }
          : { small: 'Watch', large: `Collecting readings · ${left} s`, waiting: true },
      then: following,
    }
  }
  if (n >= 0) {
    const m = nextExperiment(t.count, n, [...t.doneList, n])
    const then = m >= 0 && m !== t.index ? { lead: `Experiment ${m + 1} of ${t.count}` } : out.next.small.startsWith('Next: ') ? { lead: `${out.next.small.slice(6)}:`, rest: out.next.large } : undefined
    return { position, back, next: { small: 'Next', large: `Experiment ${n + 1} of ${t.count}`, onClick: () => showExperiment(n) }, then }
  }
  return { position, back, ...out }
}
