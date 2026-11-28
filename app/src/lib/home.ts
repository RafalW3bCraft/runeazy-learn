import type { Lesson, Level } from '@runeazy/learn-engine/types'
import { getLesson } from '@runeazy/learn-content/lessons'
import { levelRoad } from '@runeazy/learn-content/lessons/roadmaps'
import { COURSE, courseTopic, PARTS, type CourseTopic } from './course'
import { ideasOf } from '@runeazy/learn-content/lessons/ideas'
import { LEVEL_NAME } from './levels'
import { tryList } from './markdown'
import { PATH, type PathStep } from './path'
import { lessonStatus, type LessonProgress, type Progress } from './progress'
import { parseRoute, type Route } from './route'

/**
 * The home page's logic (DESIGN.md 3 "Home and the road", 9): the level road and how far along it is, what Continue
 * resumes and what follows it, the off-road line, Review, and each contents row's state. Pure: no store, no DOM.
 */

/** One cell of a drawn count: full, half (started) or empty. */
export type Cell = 'f' | 'h' | ''

/** The five stops of the loop (parts/LoopStop), repeated here so this file needs no React. */
export type Stop = 'See' | 'Predict' | 'Do' | 'Watch' | 'Why'

/** Where a watched number ends up by the experiment's expectations: "over 60%", "under 1.7"; else nothing. */
export function settleWords(name: string, expect: readonly { stat: string; goes: string; value?: number }[] | undefined): string | undefined {
  const e = expect?.find((x) => x.stat === name && (x.goes === 'above' || x.goes === 'below') && x.value !== undefined)
  if (!e) return undefined
  return `${e.goes === 'above' ? 'over' : 'under'} ${e.value}${/rate$/i.test(name) ? '%' : ''}`
}

/** A topic's core as three cells (ideas, practice, quiz): what a started row draws as dashes. */
export function coreCells(lesson: Lesson, p: LessonProgress | undefined): [Cell, Cell, Cell] {
  const s = lessonStatus(lesson, p)
  const cell = (done: number, total: number): Cell => (total === 0 || done >= total ? 'f' : done > 0 ? 'h' : '')
  const quiz: Cell = s.quiz.passed ? 'f' : (p?.quiz?.attempts ?? 0) > 0 ? 'h' : ''
  return [cell(s.core.ideas.done, s.core.ideas.total), cell(s.core.practice.done, s.core.practice.total), quiz]
}

/** How a contents row is drawn for its progress: done (a tick), started (the dashes) or new. */
export type RowState = 'done' | 'started' | 'new'
export function rowState(lesson: Lesson, p: LessonProgress | undefined): RowState {
  const s = lessonStatus(lesson, p)
  return s.complete ? 'done' : s.started ? 'started' : 'new'
}

/** Topics done and started (not done) over the whole course: "5 done, 2 started". */
export function courseCounts(progress: Progress): { done: number; started: number } {
  let done = 0
  let started = 0
  for (const t of COURSE) {
    const state = rowState(t.lesson, progress[t.id])
    if (state === 'done') done++
    else if (state === 'started') started++
  }
  return { done, started }
}

/** A level's road and how far along it the visitor is. Only built topics are on it. */
export interface RoadState {
  /** The level, for a level's road (lib data); unset for the course. */
  level?: Level
  /** "Beginner". */
  name: string
  /** "Understand the building blocks". */
  goal: string
  /** The topics of the road, in its order. */
  ids: string[]
  /** One cell per topic: done, started, not yet. */
  cells: Cell[]
  done: number
  started: number
  total: number
  /** The module the road is in now (the first with a topic not done), counted from 1: "module 2 of 5, Handling more users". */
  module: { at: number; of: number; name: string }
}

export function roadState(level: Level, progress: Progress): RoadState {
  const road = levelRoad(level)
  const built = road.topics.filter((t) => t.lesson)
  const ids = built.map((t) => t.id)
  const states = built.map((t) => rowState(t.lesson!, progress[t.id]))
  const cells: Cell[] = states.map((s) => (s === 'done' ? 'f' : s === 'started' ? 'h' : ''))
  const modules = road.modules.map((m) => ({ name: m.name, ids: m.ids.filter((id) => ids.includes(id)) })).filter((m) => m.ids.length)
  const doneIds = new Set(ids.filter((_, i) => states[i] === 'done'))
  const at = modules.findIndex((m) => m.ids.some((id) => !doneIds.has(id)))
  const here = at < 0 ? modules.length - 1 : at
  return {
    level,
    name: LEVEL_NAME[level],
    goal: road.goal,
    ids,
    cells,
    done: doneIds.size,
    started: states.filter((s) => s === 'started').length,
    total: ids.length,
    module: { at: here + 1, of: modules.length, name: modules[here]?.name ?? '' },
  }
}

/**
 * The course as one road: all its topics in course order (1 to 48), its stages the ten parts of a system. This is
 * what the app follows now that it has no levels: Continue, Next and "done" all count along it.
 */
export function courseRoad(progress: Progress): RoadState {
  const ids = COURSE.map((t) => t.id)
  const states = COURSE.map((t) => rowState(t.lesson, progress[t.id]))
  const cells: Cell[] = states.map((s) => (s === 'done' ? 'f' : s === 'started' ? 'h' : ''))
  const modules = PARTS.map((p) => ({ name: p.name, ids: p.items.map((t) => t.id) }))
  const doneIds = new Set(ids.filter((_, i) => states[i] === 'done'))
  const at = modules.findIndex((m) => m.ids.some((id) => !doneIds.has(id)))
  const here = at < 0 ? modules.length - 1 : at
  return {
    name: 'The course',
    goal: `All ${ids.length} topics, in the order a request meets them`,
    ids,
    cells,
    done: doneIds.size,
    started: states.filter((s) => s === 'started').length,
    total: ids.length,
    module: { at: here + 1, of: modules.length, name: modules[here]?.name ?? '' },
  }
}

/**
 * The next topic on the road: the first not started yet (a started one shows its own dashes, and Continue resumes
 * where you were), leaving out `skip` (the Continue topic, which has its own card); else the first not done.
 */
export function nextOnRoad(road: RoadState, skip?: string): string | undefined {
  const fresh = road.ids.find((id, i) => id !== skip && road.cells[i] === '')
  return fresh ?? road.ids.find((id, i) => id !== skip && road.cells[i] !== 'f')
}

/** Continue is off the road when its topic is not on the visitor's road. */
export const isOffRoad = (topic: string, road: RoadState) => !road.ids.includes(topic)

/**
 * The off-road line (DESIGN.md 3): "You opened Caching yourself; it is not on your road yet." and, bold, "Your road
 * continues at 7, Content Delivery Network." `short` is the phone's: "Not on your road."
 */
export function offRoadLine(title: string, next: CourseTopic | undefined, short = false): { lead: string; bold: string } {
  return {
    lead: short ? 'Not on your road.' : `You opened ${title} yourself; it is not on your road yet.`,
    bold: next ? `Your road continues at ${next.number}, ${next.title}.` : 'Every topic on your road is done.',
  }
}

/** Markdown emphasis and links taken out: "Drag **Cache size** to 40 items." to "Drag Cache size to 40 items." */
export const plainText = (md: string) =>
  md
    .replace(/<[^>]+>/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\*\*|__|`/g, '')
    .replace(/(^|\s)[*_]([^*_]+)[*_](?=\s|[.,;:!?]|$)/g, '$1$2')
    .trim()

/** Where the visitor was in the loop of an experiment, kept between visits by the home page (ui/home/resume.ts). */
export interface Resume {
  topic: string
  experiment: number
  stop: Stop
  /** When it was last seen there, and when that visit to the topic began (ms). */
  at: number
  since: number
  /** The learner was in the Sandbox (experiment is then -1): Continue opens the Sandbox again. */
  sandbox?: boolean
  /** The last values of the numbers keyed A and B, as the stage showed them ("79%", "0.8"), for Continue's picture. */
  readings?: string[]
}

/** The stop of the loop an experiment is at, from what is known of it. */
export function stopOf(x: { guessNeeded: boolean; guessed: boolean; held: number; done: boolean }): Stop {
  if (x.done) return 'Why'
  if (x.guessNeeded && !x.guessed) return 'Predict'
  return x.held > 0 ? 'Watch' : 'Do'
}

/** What Continue resumes: the topic, the step and the item in it, the task, and the words of the title block. */
export interface ContinueItem {
  id: string
  title: string
  number: number
  path: PathStep
  route: Route
  /** "Experiment 2 of 5". */
  item?: string
  /** The task or the item's name: "Drag Cache size to 40 items.", "LRU eviction". */
  task?: string
  /** Try it only: where in the loop. */
  stop?: Stop
  /** Try it only: the experiment, counted from 0, and the live numbers it watches (A, B). */
  experiment?: number
  watch?: string[]
  /** What each watched number settles at, from the experiment's own expectations ("over 60%"), for a still picture. */
  settles?: (string | undefined)[]
  /** The title block: the position (after "Last"), Next's large line and Then. */
  position: string[]
  large: string
  then?: { lead: string; rest?: string }
  /** Continue opens the Sandbox (the route alone opens the experiments). */
  sandbox?: boolean
}

const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1)

/** Experiments of a topic: the things to try (none when the topic has challenges instead). */
const experimentCount = (lesson: Lesson) => (lesson.missions.length > 0 ? 0 : tryList(lesson.content).length)

/** What the Practise door holds, in words: "5 experiments, a quiz" ("3 challenges, a quiz"). */
export function practiseWords(lesson: Lesson): string {
  const n = lesson.missions.length || tryList(lesson.content).length
  const what = lesson.missions.length ? (n === 1 ? 'challenge' : 'challenges') : n === 1 ? 'experiment' : 'experiments'
  return `${n} ${what}${lesson.quiz.length ? ', a quiz' : ''}`
}

/** What the Understand door holds, in words: "6 ideas, 5 examples". */
export function understandWords(lesson: Lesson): string {
  const ideas = ideasOf(lesson).length
  const ex = lesson.walkthroughs.length
  return `${ideas} ${ideas === 1 ? 'idea' : 'ideas'}${ex ? `, ${ex} ${ex === 1 ? 'example' : 'examples'}` : ''}`
}

/** What an experiment asks: its first action, in plain words. */
export function experimentTask(lesson: Lesson, index: number): string | undefined {
  const e = lesson.experiments?.[index]
  if (e?.do?.length) return plainText(e.do[0])
  const item = tryList(lesson.content)[index]
  return item ? plainText(item).split(/(?<=\.)\s/)[0] : undefined
}

/**
 * Continue: what `address` (the last place in a topic, lib/route.ts lastAddress) resumes, with what is known of the
 * loop (`resume`). Undefined when there is nothing to resume.
 */
export function continueOf(address: string, progress: Progress, resume?: Resume): ContinueItem | undefined {
  if (!address) return undefined
  const route = parseRoute(address)
  const lesson = getLesson(route.lessonId ?? null)
  const topic = courseTopic(route.lessonId)
  if (!lesson || !topic) return undefined
  const path = route.path ?? 'learn'
  const p = progress[topic.id]
  const base = { id: topic.id, title: topic.title, number: topic.number, path, route }
  const step = PATH[path].label
  if (path === 'try') {
    const n = experimentCount(lesson)
    const done = p?.experiments ?? []
    const known = resume?.topic === topic.id && !resume.sandbox && resume.experiment < n && !done.includes(resume.experiment) ? resume.experiment : -1
    const inSandbox = Boolean(resume?.sandbox && resume.topic === topic.id && n > 0)
    const i = inSandbox ? -1 : known >= 0 ? known : ([...Array(n).keys()].find((k) => !done.includes(k)) ?? -1)
    if (n === 0 || i < 0) {
      // Every experiment done (or challenges instead): Continue opens the Sandbox, then the quiz.
      return {
        ...base,
        item: n ? 'Sandbox' : 'Challenges',
        task: n ? 'Every control, no task.' : `${lesson.missions.length} challenges`,
        position: [topic.title, step, n ? 'Sandbox' : 'Challenges'],
        large: `${topic.title}: ${n ? 'the Sandbox' : 'challenges'}`,
        then: lesson.quiz.length ? { lead: 'Quiz:', rest: `${lesson.quiz.length} questions` } : undefined,
        sandbox: n > 0 || undefined,
      }
    }
    const item = `Experiment ${i + 1} of ${n}`
    const nextTask = i + 1 < n ? experimentTask(lesson, i + 1) : undefined
    return {
      ...base,
      item,
      task: experimentTask(lesson, i),
      stop: known >= 0 ? resume!.stop : 'See',
      experiment: i,
      watch: lesson.experiments?.[i]?.watch?.slice(0, 2),
      settles: lesson.experiments?.[i]?.watch?.slice(0, 2).map((w) => settleWords(w, lesson.experiments?.[i]?.expect)),
      position: [topic.title, step, item],
      large: `${topic.title}: ${lower(item)}`,
      then: i + 1 < n ? { lead: `Experiment ${i + 2} of ${n}:`, rest: nextTask } : lesson.quiz.length ? { lead: 'Quiz:', rest: `${lesson.quiz.length} questions` } : undefined,
    }
  }
  const list: { id: string; name: string }[] =
    path === 'learn'
      ? ideasOf(lesson).map((i) => ({ id: i.id, name: i.term }))
      : path === 'watch'
        ? lesson.walkthroughs.map((w) => ({ id: w.id, name: w.title }))
        : path === 'inside'
          ? (lesson.inside ?? []).map((v) => ({ id: v.id, name: v.title }))
          : []
  const unit = path === 'learn' ? 'Idea' : path === 'watch' ? 'Example' : path === 'inside' ? 'View' : ''
  if (unit && list.length) {
    const at = Math.max(0, list.findIndex((x) => x.id === route.example))
    const item = `${unit} ${at + 1} of ${list.length}`
    const after = list[at + 1]
    return {
      ...base,
      item,
      task: list[at].name,
      position: [topic.title, step, item],
      large: `${topic.title}: ${lower(item)}`,
      then: after ? { lead: `${unit} ${at + 2} of ${list.length}:`, rest: after.name } : undefined,
    }
  }
  if (path === 'real' && lesson.real)
    return { ...base, item: undefined, task: `${lesson.real.company}: ${lesson.real.system}`, position: [topic.title, step], large: `${topic.title}: the real system` }
  if (path === 'quiz') {
    const q = lesson.quiz.length
    return { ...base, task: `${q} questions`, position: [topic.title, step], large: `${topic.title}: the quiz` }
  }
  return { ...base, position: [topic.title, step], large: `${topic.title}: ${lower(step)}` }
}

/** Review: the questions of a topic's quiz missed at the first try in its last finished attempt, by place. */
export function reviewOf(lesson: Lesson, p: LessonProgress | undefined): number[] {
  const last = p?.quiz?.last ?? []
  if (last.length !== lesson.quiz.length) return []
  return last.flatMap((right, i) => (right ? [] : [i]))
}

/** "You will be able to explain A, B and C": the topic's idea names, the overview left out. */
export function canExplain(lesson: Lesson, max = Infinity): { names: string[]; more: boolean } {
  const all = ideasOf(lesson)
    .filter((i) => i.id !== 'overview')
    .map((i) => i.term)
  return { names: all.slice(0, max), more: all.length > max }
}

/** A list in words: "A, B and C". */
export function andList(names: string[]): string {
  if (names.length <= 1) return names.join('')
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
}

/** When something was, in a few words: "today", "yesterday", "3 days ago". */
export function whenAgo(at: number, now: number): string {
  const day = (t: number) => {
    const d = new Date(t)
    return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000
  }
  const days = Math.round(day(now) - day(at))
  return days <= 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`
}

/** A company with its real systems, for By company (16). */
export interface CompanyBlock {
  name: string
  ids: string[]
}

/**
 * By company: the companies with two systems or more packed into three columns, each block going to the column that
 * is shortest so far (a block's height is its rows and its heading), and the companies with one system each.
 */
export function companyColumns(companies: CompanyBlock[], columns = 3): { columns: CompanyBlock[][]; singles: CompanyBlock[] } {
  const big = companies.filter((c) => c.ids.length >= 2)
  const singles = companies.filter((c) => c.ids.length === 1)
  const cols: CompanyBlock[][] = Array.from({ length: columns }, () => [])
  const h = Array<number>(columns).fill(0)
  for (const c of big) {
    const i = h.indexOf(Math.min(...h))
    cols[i].push(c)
    h[i] += c.ids.length * 1.25 + 1.6
  }
  return { columns: cols, singles }
}
