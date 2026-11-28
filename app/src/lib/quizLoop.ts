import type { Lesson, Params, QuizQuestion, SolveStep } from '@runeazy/learn-engine/types'
import { trafficPresets } from './controls'
import { ideasOf } from '@runeazy/learn-content/lessons/ideas'
import { plain } from '@runeazy/learn-engine/lib/text'

/*
 * THE QUIZ LOOP (DESIGN.md 1, 4 and 11): every question is the same five stops as an experiment. See names the idea
 * it tests; Predict takes a first answer, then one Think again and a second answer, then the right one is shown;
 * Do sets the replay up on the stage; Watch reads the numbers that moved; Why is the explanation and the two ways
 * back. Only first answers count: a question whose first answer was wrong comes back after the last question, and
 * the quiz counts when every question has a right first answer (the first time, or when it came back). Pure: all of
 * it is worked out from the tries the store keeps (quizAttempt.tries) and the tries of the questions that came back.
 */

/** Where a question is in Predict: no answer yet, Think again (one wrong answer), right, or shown after two wrong answers. */
export type Phase = 'first' | 'think' | 'right' | 'revealed'

/** How one option of a question is drawn now. */
export interface OptionView {
  /** open: can be picked; wrong: a wrong answer given; right: the right answer, once settled; rest: never picked, settled. */
  state: 'open' | 'wrong' | 'right' | 'rest'
  /** The words beside it: "First answer", "After Think again", "Right". */
  mark?: 'First answer' | 'After Think again' | 'Right'
}

export interface QuestionLoop {
  phase: Phase
  /** Right, or shown: Predict is over and Do, Watch and Why follow. */
  settled: boolean
  /** The first answer was the right one: the only answer that counts. */
  rightFirst: boolean
  /** Shown after two wrong answers, and the store does not hold the right answer yet (it needs it to go on). */
  reveal: boolean
  options: OptionView[]
}

/** One question's loop from the options tried, in the order they were tried. Only the first two tries are answers. */
export function questionLoop(q: Pick<QuizQuestion, 'options' | 'answer'>, tries: readonly number[] = []): QuestionLoop {
  const [first, second] = tries
  const phase: Phase = first === undefined ? 'first' : first === q.answer ? 'right' : second === undefined ? 'think' : second === q.answer ? 'right' : 'revealed'
  const settled = phase === 'right' || phase === 'revealed'
  const options = q.options.map((_, j): OptionView => {
    if (j === first && j !== q.answer) return { state: 'wrong', mark: 'First answer' }
    if (j === second && j !== q.answer && phase !== 'right') return { state: 'wrong', mark: 'After Think again' }
    if (!settled) return { state: 'open' }
    return j === q.answer ? { state: 'right', mark: 'Right' } : { state: 'rest' }
  })
  return { phase, settled, rightFirst: first === q.answer, reveal: phase === 'revealed' && !tries.includes(q.answer), options }
}

/** Whether option `j` can be picked now: Predict is open and it was not given already. */
export const canPick = (loop: QuestionLoop, j: number) => !loop.settled && loop.options[j]?.state === 'open'

type Tries = Readonly<Record<number, readonly number[]>>

/** The questions answered (settled) whose first answer was wrong, in order: the ones that come back after the last. */
export function missedOf(quiz: readonly QuizQuestion[], tries: Tries): number[] {
  return quiz.flatMap((q, i) => {
    const loop = questionLoop(q, tries[i])
    return loop.settled && !loop.rightFirst ? [i] : []
  })
}

/** The order of the quiz as far as it is known: every question once, then the missed ones again (marked `again`). */
export interface Item {
  question: number
  again: boolean
}
export function quizOrder(quiz: readonly QuizQuestion[], tries: Tries): Item[] {
  return [...quiz.map((_, question) => ({ question, again: false })), ...missedOf(quiz, tries).map((question) => ({ question, again: true }))]
}

/** How a question stands in the count: right the first time, right when it came back, or not (yet). */
export function counted(quiz: readonly QuizQuestion[], tries: Tries, retry: Tries, i: number): 'first' | 'again' | false {
  if (questionLoop(quiz[i], tries[i]).rightFirst) return 'first'
  return questionLoop(quiz[i], retry[i]).rightFirst ? 'again' : false
}

/** The quiz counts when every question has a right first answer: the first time, or when it came back. Think again never counts. */
export const quizCounts = (quiz: readonly QuizQuestion[], tries: Tries, retry: Tries) => quiz.length > 0 && quiz.every((_, i) => counted(quiz, tries, retry, i) !== false)

const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten']
const inWords = (n: number) => WORDS[n] ?? String(n)
const listed = (ns: readonly (number | string)[]) => (ns.length === 1 ? `${ns[0]}` : `${ns.slice(0, -1).join(', ')} and ${ns[ns.length - 1]}`)

/**
 * The honest line under the loop, in two parts (the first bold): "1 right" and " first time, 1 to look at again.
 * Question 2 comes back after question 4; the quiz counts when all four are right."
 */
export function honestLine(quiz: readonly QuizQuestion[], tries: Tries, retry: Tries = {}): { bold: string; rest: string } {
  const n = quiz.length
  const all = `the quiz counts when all ${inWords(n)} are right.`
  const answered = quiz.filter((q, i) => questionLoop(q, tries[i]).settled).length
  if (!answered) {
    // A first answer given and missed is an answer: the line says so, not "nothing answered".
    if (quiz.some((_, i) => (tries[i]?.length ?? 0) > 0)) return { bold: 'First answer missed.', rest: ` One more try, then the right one is shown. The question comes back after question ${n}; ${all}` }
    return { bold: 'Nothing answered yet.', rest: ` Only first answers count. A question missed comes back after question ${n}; ${all}` }
  }
  const right = quiz.filter((q, i) => questionLoop(q, tries[i]).rightFirst).length
  const missed = missedOf(quiz, tries)
  const back = missed.filter((i) => !questionLoop(quiz[i], retry[i]).settled).map((i) => i + 1)
  const rightAgain = missed.filter((i) => questionLoop(quiz[i], retry[i]).rightFirst).map((i) => i + 1)
  const wrongAgain = missed.filter((i) => { const l = questionLoop(quiz[i], retry[i]); return l.settled && !l.rightFirst }).map((i) => i + 1)
  let rest = ` first time${missed.length ? `, ${missed.length} to look at again` : ''}.`
  if (rightAgain.length) rest += ` ${rightAgain.length === 1 ? 'Question' : 'Questions'} ${listed(rightAgain)} right when ${rightAgain.length === 1 ? 'it' : 'they'} came back.`
  if (wrongAgain.length) rest += ` ${wrongAgain.length === 1 ? 'Question' : 'Questions'} ${listed(wrongAgain)} missed again: take the quiz again to make it count.`
  if (back.length) rest += ` ${back.length === 1 ? 'Question' : 'Questions'} ${listed(back)} ${back.length === 1 ? 'comes' : 'come'} back after question ${n}; ${all}`
  else if (!wrongAgain.length) rest += quizCounts(quiz, tries, retry) ? ' The quiz counts.' : ` ${all.charAt(0).toUpperCase()}${all.slice(1)}`
  return { bold: `${right} right`, rest }
}

/** What a topic still needs to be complete, from lib/progress.ts lessonStatus: ideas and practice left. */
export interface Left {
  ideas: number
  practice: number
  /** The practice is challenges, not experiments. */
  challenges?: boolean
}

/**
 * The result at the end of the quiz (DESIGN.md 11: the quiz counts when every question is right, the first time or
 * when it came back). The same rule as the store's pass (quizCounts), the score of first answers, an earlier pass
 * that still stands, and what the topic still needs.
 */
export function quizResult(quiz: readonly QuizQuestion[], tries: Tries, retry: Tries, passedBefore: boolean, left?: Left): { heading: string; lines: string[]; passed: boolean } {
  const n = quiz.length
  const first = quiz.filter((q, i) => questionLoop(q, tries[i]).rightFirst).length
  const again = quiz.filter((_, i) => counted(quiz, tries, retry, i) === 'again').length
  const counts = quizCounts(quiz, tries, retry)
  const score = `${first} of ${n} right first time${again ? `, ${again} more right when ${again === 1 ? 'it' : 'they'} came back` : ''}.`
  const lines = [score]
  let heading: string
  if (counts) heading = again ? 'Quiz passed after review.' : 'Quiz passed: every question right.'
  else if (passedBefore) {
    heading = 'Not every question right this time.'
    lines.push('The quiz stays passed from an earlier attempt.')
  } else {
    heading = 'Not passed yet.'
    lines.push(`To pass, all ${inWords(n)} need a right first answer: the first time, or when a missed one comes back. A new attempt starts clean.`)
  }
  const passed = counts || passedBefore
  if (left) {
    const parts = [
      ...(passed ? [] : ['pass the quiz']),
      ...(left.ideas ? [`see ${left.ideas} more ${left.ideas === 1 ? 'idea' : 'ideas'}`] : []),
      ...(left.practice ? [`do ${left.practice} more ${left.challenges ? (left.practice === 1 ? 'challenge' : 'challenges') : left.practice === 1 ? 'experiment' : 'experiments'}`] : []),
    ]
    lines.push(parts.length ? `For the topic to be complete: ${listed(parts)}.` : 'The topic is complete.')
  }
  return { heading, lines, passed }
}

/** The idea a question tests, as the quiz names it: its place among the topic's ideas, its name, its scene's size. */
export interface IdeaRef {
  index: number
  id: string
  term: string
  scenes: number
  messages: number
}
export function ideaOf(lesson: Lesson, q: Pick<QuizQuestion, 'idea'> | undefined): IdeaRef | undefined {
  if (!q?.idea) return undefined
  const ideas = ideasOf(lesson)
  const index = ideas.findIndex((i) => i.term.toLowerCase() === q.idea!.toLowerCase())
  if (index < 0) return undefined
  const steps = ideas[index].scene?.steps ?? []
  return { index, id: ideas[index].id, term: ideas[index].term, scenes: steps.length, messages: steps.reduce((n, s) => n + (s.packets?.length ?? 0), 0) }
}

/** "About idea 4, LRU eviction", or the question's place when it names no idea. */
export const aboutIdea = (lesson: Lesson, q: QuizQuestion | undefined) => {
  const idea = ideaOf(lesson, q)
  return idea ? `About idea ${idea.index + 1}, ${idea.term}` : undefined
}

/** An item's name in the Next and Then lines: "Question 3 of 4", or "Question 2 again". */
export const itemName = (item: Item, of: number) => (item.again ? `Question ${item.question + 1} again` : `Question ${item.question + 1} of ${of}`)

/** What the title block says comes next from item `pos` of the order: Next's two lines and the Then line, or nothing after the last. */
export function nextWords(lesson: Lesson, order: Item[], pos: number): { small: string; large: string; then?: { lead: string; rest?: string } } | undefined {
  const of = lesson.quiz.length
  const next = order[pos + 1]
  if (!next) return undefined
  const about = aboutIdea(lesson, lesson.quiz[next.question])
  const after = order[pos + 2]
  const later = order[pos + 3]
  const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1)
  return {
    small: `Next: ${itemName(next, of)}`,
    large: about ?? itemName(next, of),
    // The title block puts a space between the lead and the rest: the comma goes with the lead.
    then: after ? (later ? { lead: `${itemName(after, of)},`, rest: `then ${lower(itemName(later, of))}` } : { lead: itemName(after, of) }) : undefined,
  }
}

// ───────────────────────────────────────────────────────────── the replay ──

export type Replay = NonNullable<QuizQuestion['replay']>

/** Only the moves the live system takes from a set-up: controls, parts failed and parts brought back. */
const moves = (steps: readonly SolveStep[] | null | undefined): SolveStep[] => (steps ?? []).filter((s) => 'set' in s || 'fail' in s || 'recover' in s)

/** The traffic preset a replay names ("Rush hour"), as the control and value it sets. */
export function trafficOf(lesson: Lesson, replay: Replay): { key: string; name: string; value: number } | undefined {
  if (!replay.traffic) return undefined
  const presets = trafficPresets(lesson.scene.sim)
  const level = presets?.levels.find((l) => l.name === replay.traffic)
  return presets && level ? { key: presets.control.key, name: level.name, value: level.value } : undefined
}

/**
 * The replay as one set-up of the live system (applied in one write): every part back up, then the experiment's
 * own set-up (tries.json), then the traffic preset, then the parts the replay fails.
 */
export function replaySetup(lesson: Lesson, replay: Replay): SolveStep[] {
  const traffic = trafficOf(lesson, replay)
  return [
    { recover: lesson.scene.nodes.map((n) => n.id) },
    ...moves(lesson.tries?.[replay.experiment]),
    ...(traffic ? [{ set: { [traffic.key]: traffic.value } }] : []),
    ...(replay.fail?.length ? [{ fail: [...replay.fail] }] : []),
  ]
}

/** The learner's own settings as they were before the replay, as one set-up that puts them back. */
export function restoreSetup(lesson: Lesson, saved: { params: Params; failed: readonly string[] }): SolveStep[] {
  return [{ recover: lesson.scene.nodes.map((n) => n.id) }, { set: { ...saved.params } }, ...(saved.failed.length ? [{ fail: [...saved.failed] }] : [])]
}

const partName = (lesson: Lesson, id: string) => plain(lesson.scene.nodes.find((n) => n.id === id)?.label ?? id)
const names = (lesson: Lesson, ids: readonly string[]) => listed(ids.map((id) => partName(lesson, id)))

/**
 * A part as a sentence names it in passing: without the product in brackets, and in lower case when it is an
 * ordinary word ("Cache (Redis)" is "cache", "Database" is "database"; "DNS Resolver" and "App Server" stay).
 */
export function shortName(lesson: Lesson, id: string): string {
  const name = partName(lesson, id).replace(/\s*\([^)]*\)\s*/g, ' ').trim()
  return /^[A-Z][a-z]+(?: [a-z]+)*$/.test(name) ? name.charAt(0).toLowerCase() + name.slice(1) : name
}

/** The Do stop of a replay: "Set up as in experiment 4, at Rush hour: Fail cache." */
export function replayDo(lesson: Lesson, replay: Replay): string {
  const traffic = trafficOf(lesson, replay)
  const fail = replay.fail?.length ? `: Fail ${listed(replay.fail.map((id) => shortName(lesson, id)))}` : ''
  return `Set up as in experiment ${replay.experiment + 1}${traffic ? `, at ${traffic.name}` : ''}${fail}.`
}

/** The flag line's phrases during a replay: "Replay of question 2", "Rush hour, 10 requests a second". */
export function replayFlag(lesson: Lesson, replay: Replay, question: number, rps: unknown): string[] {
  const traffic = trafficOf(lesson, replay)
  const rate = typeof rps === 'number' ? `${rps} ${rps === 1 ? 'request' : 'requests'} a second` : undefined
  return [`Replay of question ${question + 1}`, ...(traffic && rate ? [`${traffic.name}, ${rate}`] : rate ? [rate] : [])]
}

/** Markdown marks taken out of an experiment's words. */
const unmark = (s: string) => s.replace(/[*_`]/g, '').replace(/\s+/g, ' ').trim()

/**
 * Do it yourself: the experiment to open on Try it and what it asks, from the replay, or else the first experiment
 * about the same idea. "Fail Cache (Redis) on the live system", or the experiment's first action.
 */
export function doItYourself(lesson: Lesson, q: QuizQuestion): { experiment: number; say: string } | undefined {
  const experiments = lesson.experiments ?? []
  const at = q.replay ? q.replay.experiment : q.idea ? experiments.findIndex((e) => e.idea?.toLowerCase() === q.idea!.toLowerCase()) : -1
  const e = experiments[at]
  if (!e) return undefined
  const say = q.replay?.fail?.length ? `Fail ${names(lesson, q.replay.fail)} on the live system` : unmark(e.do[0] ?? '')
  return { experiment: at, say }
}

// ─────────────────────────────────────────────────────────── the evidence ──

/** A live number: its name, its value as a number and as shown. */
export interface Reading {
  key: string
  label: string
  n: number
  shown: string
}

/** A number as the evidence says it: "10.0", "80%"; "15 / 40" is said as its first number. */
export const said = (shown: string) => {
  const m = /^\s*(-?[\d.,]+)\s*\/\s*[\d.,]+/.exec(shown)
  return (m ? m[1] : shown).trim()
}

/** Whether a number moved: by more than 5% of the larger of before and now (and more than a hair). */
export const moved = (was: number, now: number) => Math.abs(now - was) > Math.max(0.05 * Math.max(Math.abs(was), Math.abs(now)), 1e-6)

/**
 * The evidence sentence, made from the numbers: "Database reads / s rose from 2.1 to 10.0: every one of the 10
 * requests a second." A rate that ends at the traffic is said to be every request.
 */
export function evidenceSentence(was: Reading, now: Reading, rps?: unknown): string {
  if (!moved(was.n, now.n)) return `${now.label} stayed at ${said(now.shown)}.`
  const verb = now.n > was.n ? 'rose' : 'fell'
  const every = now.n > was.n && typeof rps === 'number' && rps > 0 && /\/\s*s\b/.test(now.label) && Math.abs(now.n - rps) <= 0.1 * rps
  return `${now.label} ${verb} from ${said(was.shown)} to ${said(now.shown)}${every ? `: every one of the ${rps} ${rps === 1 ? 'request' : 'requests'} a second.` : '.'}`
}

/**
 * The number that moved most since the replay, other than `except`: the largest change for its size. Numbers the
 * topic's experiments watch (`watched`, by name, most watched first) come before the rest, so the second gauge is
 * the one that carries the idea (a cache failure: the hit rate, not the item count).
 */
export function mostMoved(before: readonly Reading[], now: readonly Reading[], except?: string, watched: readonly string[] = []): Reading | undefined {
  const rank = (r: Reading) => {
    const i = watched.indexOf(r.label)
    return i < 0 ? watched.length : i
  }
  for (let level = 0; level <= watched.length; level++) {
    const found = mostMovedOf(before, now.filter((r) => r.key !== except && rank(r) === level))
    if (found) return found
  }
  return undefined
}

/** How often each number is watched across a topic's experiments, most first: the names the topic cares about. */
export function watchedNames(lesson: Lesson): string[] {
  const n = new Map<string, number>()
  for (const e of lesson.experiments ?? []) for (const w of e.watch) n.set(w, (n.get(w) ?? 0) + 1)
  return [...n.entries()].sort((a, b) => b[1] - a[1]).map(([w]) => w)
}

function mostMovedOf(before: readonly Reading[], now: readonly Reading[]): Reading | undefined {
  let best: Reading | undefined
  let score = 0
  for (const r of now) {
    const was = before.find((b) => b.key === r.key)
    if (!was || !moved(was.n, r.n)) continue
    const s = Math.abs(r.n - was.n) / Math.max(Math.abs(was.n), Math.abs(r.n))
    if (s > score + 1e-9) {
      score = s
      best = r
    }
  }
  return best
}

/**
 * A small chart of a number's history (DESIGN.md 8): the line through the samples in a box of `w` by `h`, and where
 * the move was (`since` samples from the end), or nothing to draw with fewer than two samples.
 */
export function chartOf(samples: readonly number[], w: number, h: number, since?: number): { d: string; move?: number } | undefined {
  if (samples.length < 2) return undefined
  const lo = Math.min(...samples, 0)
  const hi = Math.max(...samples)
  const span = hi - lo || 1
  const x = (i: number) => (i / (samples.length - 1)) * w
  const y = (v: number) => h - 2 - ((v - lo) / span) * (h - 4)
  const d = samples.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(' ')
  const at = since === undefined ? undefined : samples.length - 1 - since
  return { d, move: at !== undefined && at >= 0 && at < samples.length ? Number(x(at).toFixed(1)) : undefined }
}
