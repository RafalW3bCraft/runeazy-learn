import type { Lesson } from '@runeazy/learn-engine/types'
import { guidedTaskWords } from '@runeazy/learn-engine/lib/loop'
import { ideasOf, learnWalks } from '@runeazy/learn-content/lessons/ideas'
import { splitTask, tryList } from './markdown'
import { exampleSeconds, examplesInOrder, minutes, outline, type Outline } from './outline'
import { LANE, PATH, stepOrder, type PathStep } from './path'
import type { LessonProgress } from './progress'

/*
 * A topic's home page: everything the topic holds, counted, before the learner starts. Each idea with its scenes,
 * each example with its steps, each experiment, the quiz, the real system and the looks inside, with what is done
 * and the one place to go on from. Pure: the page draws it, the tests read it.
 */

/** Where an item opens. */
export type Open =
  | { to: 'idea'; id: string }
  | { to: 'example'; id: string }
  | { to: 'experiment'; index: number }
  | { to: 'mission'; id: string }
  | { to: 'step'; step: PathStep }
  | { to: 'inside'; id: string }

export interface Item {
  title: string
  /** "3 scenes, 12 messages", "6 steps, failure". */
  meta: string
  /** The small marks under an idea or an example: one per scene or step. */
  pips: number
  done: boolean
  /** About this many minutes. */
  minutes: number
  open: Open
  /** A failure or a pitfall, for its tag. */
  tag?: 'Failure' | 'Pitfall'
}

export interface Section {
  step: PathStep
  label: string
  about: string
  /** "7 ideas, 21 scenes". */
  holds: string
  minutes: number
  items: Item[]
  done: number
  /** One of the steps that make the topic done (Idea, Try it, Quiz). */
  core: boolean
}

export interface TopicHome {
  /** The headline counts: "7 ideas", "21 scenes", "5 examples", … */
  counts: { n: number; word: string }[]
  minutes: number
  coreMinutes: number
  /** Share done of everything (0 to 1), and of the core. */
  done: number
  coreDone: number
  groups: { group: 'Understand' | 'Practise' | 'Go deeper'; sections: Section[] }[]
  /** Where Start or Continue goes, and what it says. */
  next: { started: boolean; label: string; section: string; open: Open } | null
  /** What the learner will be able to explain. */
  terms: string[]
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`
const text = (html: string) => html.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').trim()
const CORE: PathStep[] = ['learn', 'try', 'quiz']

function sections(lesson: Lesson, p: LessonProgress | undefined, o: Outline): Record<PathStep, Section | null> {
  const earlier = p?.earlier ?? {}
  const walks = learnWalks(lesson)
  const ideas: Item[] = ideasOf(lesson).map((idea, i) => {
    const scenes = walks[i]?.steps ?? []
    const messages = scenes.reduce((n, s) => n + (s.packets?.length ?? 0), 0)
    const seconds = scenes.reduce((n, s) => n + 6 + 4 * (s.packets?.length ?? 0), 0)
    return {
      title: idea.term,
      meta: [plural(scenes.length, 'scene'), messages ? plural(messages, 'message') : ''].filter(Boolean).join(', '),
      pips: scenes.length,
      done: Boolean(earlier.learn) || Boolean(p?.ideas.includes(idea.id)),
      minutes: minutes(seconds),
      open: { to: 'idea', id: idea.id },
    }
  })
  const examples: Item[] = examplesInOrder(lesson).map(({ example: w }) => ({
    title: w.title,
    meta: plural(w.steps.length, 'step'),
    pips: w.steps.length,
    done: Boolean(earlier.watch) || Boolean(p?.examples.includes(w.id)),
    minutes: minutes(exampleSeconds(w)),
    open: { to: 'example', id: w.id },
    tag: w.kind === 'failure' ? 'Failure' : w.kind === 'tradeoff' ? 'Pitfall' : undefined,
  }))
  const missions = lesson.missions.length > 0
  const tries: Item[] = missions
    ? lesson.missions.map((m) => ({ title: m.title, meta: 'Challenge', pips: 0, done: Boolean(p?.missions.includes(m.id)), minutes: 1, open: { to: 'mission', id: m.id } }))
    : tryList(lesson.content).map((html, i) => ({
        title: text(guidedTaskWords(splitTask(html)[0])),
        meta: lesson.guesses?.[i] ? 'Predict, then do' : 'Do it on the live system',
        pips: 0,
        done: Boolean(p?.experiments.includes(i)),
        minutes: 1,
        open: { to: 'experiment', index: i },
      }))
  const right = o.quiz.done
  const quiz: Item[] = lesson.quiz.length
    ? [{ title: plural(lesson.quiz.length, 'question'), meta: p?.quiz ? `Best: ${right} of ${lesson.quiz.length}` : 'One Think again before each answer', pips: lesson.quiz.length, done: o.quiz.done === o.quiz.count, minutes: minutes(o.quiz.seconds), open: { to: 'step', step: 'quiz' } }]
    : []
  const real: Item[] = lesson.real
    ? [{ title: `${lesson.real.company}: ${lesson.real.system}`, meta: lesson.real.walk ? plural(lesson.real.walk.steps.length, 'step') : 'Case study', pips: lesson.real.walk?.steps.length ?? 0, done: Boolean(p?.real), minutes: minutes(o.real.seconds), open: { to: 'step', step: 'real' } }]
    : []
  const inside: Item[] = (lesson.inside ?? []).map((v) => ({
    title: v.title,
    meta: plural(v.steps.length, 'step'),
    pips: v.steps.length,
    done: Boolean(earlier.inside) || Boolean(p?.views.includes(v.id)),
    minutes: minutes(12 * v.steps.length),
    open: { to: 'inside', id: v.id },
  }))
  const scenes = walks.reduce((n, w) => n + w.steps.length, 0)
  const make = (step: PathStep, items: Item[], holds: string, secs: number): Section | null =>
    items.length ? { step, label: PATH[step].label === 'Idea' ? 'Ideas' : PATH[step].label, about: PATH[step].about, holds, minutes: minutes(secs), items, done: items.filter((i) => i.done).length, core: CORE.includes(step) } : null
  return {
    learn: make('learn', ideas, `${plural(ideas.length, 'idea')}, ${plural(scenes, 'scene')}`, o.ideas.seconds),
    watch: make('watch', examples, plural(examples.length, 'example'), o.examples.seconds),
    try: make('try', tries, missions ? plural(tries.length, 'challenge') : plural(tries.length, 'experiment'), o.experiments.seconds),
    quiz: make('quiz', quiz, plural(lesson.quiz.length, 'question'), o.quiz.seconds),
    real: make('real', real, lesson.real ? `${lesson.real.company}` : '', o.real.seconds),
    inside: make('inside', inside, `${inside.length} ${inside.length === 1 ? 'look' : 'looks'} inside`, o.views.seconds),
  }
}

export function topicHome(lesson: Lesson, p: LessonProgress | undefined): TopicHome {
  const o = outline(lesson, p)
  const all = sections(lesson, p, o)
  const groups = LANE.map((g) => ({ group: g.group, sections: g.steps.map((s) => all[s]).filter((s): s is Section => Boolean(s)) })).filter((g) => g.sections.length)
  const scenes = learnWalks(lesson).reduce((n, w) => n + w.steps.length, 0)
  const counts = [
    { n: o.ideas.count, word: o.ideas.count === 1 ? 'idea' : 'ideas' },
    { n: scenes, word: scenes === 1 ? 'scene' : 'scenes' },
    { n: o.examples.count, word: o.examples.count === 1 ? 'example' : 'examples' },
    { n: o.experiments.count, word: lesson.missions.length ? (o.experiments.count === 1 ? 'challenge' : 'challenges') : o.experiments.count === 1 ? 'experiment' : 'experiments' },
    { n: o.quiz.count, word: 'quiz questions' },
  ].filter((c) => c.n > 0)
  const items = groups.flatMap((g) => g.sections.flatMap((s) => s.items))
  const core = CORE.flatMap((s) => all[s]?.items ?? [])
  const share = (list: Item[]) => (list.length ? list.filter((i) => i.done).length / list.length : 0)
  // Start or Continue: the first thing not done, in the order Next goes through the topic.
  let next: TopicHome['next'] = null
  for (const step of stepOrder(lesson)) {
    const section = all[step]
    const at = section ? section.items.findIndex((i) => !i.done) : -1
    if (section && at >= 0) {
      const n = section.items.length
      const unit = { learn: 'Idea', watch: 'Example', try: lesson.missions.length ? 'Challenge' : 'Experiment', inside: 'Inside' }[step as string]
      const where = unit ? `${unit} ${at + 1} of ${n}` : section.label
      next = { started: items.some((i) => i.done), label: section.items[at].title, section: where, open: section.items[at].open }
      break
    }
  }
  return {
    counts,
    minutes: o.core.minutes + o.depth.minutes,
    coreMinutes: o.core.minutes,
    done: share(items),
    coreDone: share(core),
    groups,
    next,
    terms: ideasOf(lesson)
      .filter((i) => i.id !== 'overview')
      .map((i) => i.term),
  }
}

export function activitySection(lesson: Lesson, progress: LessonProgress | undefined, path: PathStep): Section | null {
  return sections(lesson, progress, outline(lesson, progress))[path]
}
