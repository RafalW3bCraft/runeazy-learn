import { LEVELS as LEVEL_ORDER, type Lesson, type Level as LevelName } from '@runeazy/learn-engine/types'
import { lessons } from '@runeazy/learn-content/lessons'
import { levelRoad } from '@runeazy/learn-content/lessons/roadmaps'
import { COURSE, DISTRICTS, courseTopic } from './course'
import { NEW_GAME, badgesOf } from './game'
import { gameFacts } from './gameFacts'
import { ideasOf } from '@runeazy/learn-content/lessons/ideas'
import { LEVEL_NAME } from './levels'
import { tryList } from './markdown'
import { PATH, type PathStep } from './path'
import { companies } from './realWorld'
import { parseRoute, type Route } from './route'

// ─────────────────────────────────────────────────────────────── the landing page (07) ──
//
// The landing page draws the product's own sheet (DESIGN.md 9): every number on it is counted here from the
// lessons, and its one Start (Continue for a returning visitor) is worked out here. Pure: no store, no DOM.

/** What the landing page counts, all from the lessons and the course. */
export interface LandingCounts {
  topics: number
  ideas: number
  examples: number
  experiments: number
  real: number
  quiz: number
  parts: number
  companies: number
  views: number
  levels: number
  badges: number
  sheets: number
}

/** The things to try of a topic: its challenges where it has them, else its experiments ("## Try it"). */
const experimentsOf = (l: Lesson) => (l.missions.length ? l.missions.length : tryList(l.content).length)

let counted: LandingCounts | undefined
export function landingCounts(all: Lesson[] = lessons): LandingCounts {
  if (counted && all === lessons) return counted
  const sum = (f: (l: Lesson) => number) => all.reduce((n, l) => n + f(l), 0)
  const made: LandingCounts = {
    topics: all === lessons ? COURSE.length : all.length,
    ideas: sum((l) => ideasOf(l).length),
    examples: sum((l) => l.walkthroughs.length),
    experiments: sum(experimentsOf),
    real: all.filter((l) => l.real).length,
    quiz: sum((l) => l.quiz.length),
    parts: DISTRICTS.length,
    companies: companies().length,
    views: sum((l) => l.inside?.length ?? 0),
    levels: LEVEL_ORDER.length,
    badges: badgesOf(gameFacts({}, NEW_GAME), NEW_GAME).length,
    sheets: 2,
  }
  if (all === lessons) counted = made
  return made
}

/** A level and its road, as the landing page lists them: the road's goal, its length, and where it starts. */
export interface RoadRow {
  level: LevelName
  name: string
  goal: string
  topics: number
  /** The first topic of the road that can be opened. */
  first?: { id: string; title: string; number: number }
}

export function levelRoads(): RoadRow[] {
  return LEVEL_ORDER.map((level) => {
    const road = levelRoad(level)
    const first = road.topics.find((t) => t.lesson)
    return { level, name: LEVEL_NAME[level], goal: road.goal, topics: road.topics.length, first: first && { id: first.id, title: first.title, number: first.number } }
  })
}

/** What the landing's one button says and does: Start on the chosen road, or Continue where the visitor was. */
export type StartLine = { small: string; large: string } & ({ kind: 'start'; topic: string } | { kind: 'continue'; route: Route } | { kind: 'home' })

/**
 * The landing's Start: on a first visit the course's first topic ("Topic 1 of 48", "Start with Client & Server"); for a
 * visitor with a place saved (`lastVisit`, the address home's Continue goes to) Continue, to that same place.
 */
export function startLine(lastVisit: string): StartLine {
  const route = lastVisit ? parseRoute(lastVisit) : undefined
  const topic = courseTopic(route?.lessonId)
  if (route && topic) {
    const step = PATH[(route.path ?? 'learn') as PathStep]?.label ?? 'Idea'
    return { kind: 'continue', route, small: 'Continue where you were', large: `${topic.title}, ${step}` }
  }
  const first = COURSE[0]
  if (!first) return { kind: 'home', small: 'All topics', large: 'Open all topics' }
  return { kind: 'start', topic: first.id, small: `Topic 1 of ${COURSE.length}`, large: `Start with ${first.title}` }
}
