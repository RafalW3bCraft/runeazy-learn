import type { LearnScene, Lesson, Walkthrough } from '@runeazy/learn-engine/types'

/** One idea of a topic's Learn step: the overview, or one named concept from "How it works". */
export interface Idea {
  /** For the address bar and for search: "overview", "lru-eviction". */
  id: string
  /** The concept's name: "LRU eviction". */
  term: string
  /** What it means. Markdown. */
  text: string
  /** The animation that shows it on the stage, if one is written (learn.json). */
  scene?: LearnScene
}

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')

const known = new WeakMap<Lesson, Idea[]>()

/**
 * The ideas of a topic, in reading order: first the overview, then every concept listed under "## How it works"
 * in content.md (each line there is "- **Name:** what it means"). A scene from learn.json belongs to the idea
 * whose name it carries.
 */
export function ideasOf(lesson: Lesson): Idea[] {
  const cached = known.get(lesson)
  if (cached) return cached
  const sections = new Map(
    lesson.content
      .split(/^## /m)
      .slice(1)
      .map((part) => {
        const [title, ...body] = part.split('\n')
        return [title.trim().toLowerCase(), body.join('\n').trim()] as const
      }),
  )
  const scene = (term: string) => lesson.learn?.find((s) => s.idea.toLowerCase() === term.toLowerCase())
  const ideas: Idea[] = []
  const overview = sections.get('overview')
  if (overview) ideas.push({ id: 'overview', term: 'Overview', text: overview, scene: scene('Overview') })
  for (const line of (sections.get('how it works') ?? '').split('\n')) {
    const m = /^- \*\*(.+?):\*\*\s*(.+)$/.exec(line.trim())
    if (m) ideas.push({ id: slug(m[1]), term: m[1], text: m[2].charAt(0).toUpperCase() + m[2].slice(1), scene: scene(m[1]) })
  }
  known.set(lesson, ideas)
  return ideas
}

const walks = new WeakMap<Lesson, Walkthrough[]>()

/**
 * The ideas as the stage plays them: each one a short example of its own, on the topic's own parts. An idea
 * with no scene written yet shows the whole system standing still.
 */
export function learnWalks(lesson: Lesson): Walkthrough[] {
  const cached = walks.get(lesson)
  if (cached) return cached
  const everything = lesson.scene.nodes.filter((n) => !n.walkOnly).map((n) => n.id)
  const made = ideasOf(lesson).map((idea): Walkthrough => {
    const steps = (idea.scene?.steps ?? [{ title: idea.term }]).map((s, i) => ({
      subtitle: '',
      text: '',
      ...s,
      // Every scene starts with the whole system on stage; a step may add a part the live system does not have.
      show: i === 0 ? [...new Set([...everything, ...(s.show ?? [])])] : s.show,
    }))
    return { id: idea.id, title: idea.term, summary: '', level: 'beginner', kind: 'normal', steps }
  })
  walks.set(lesson, made)
  return made
}

/** Whether the Learn step of this topic is played on the stage, idea by idea. */
export const hasScenes = (lesson: Lesson | undefined) => Boolean(lesson?.learn?.length)

// ---------------------------------------------------------------------------------------------------------------
// Understand (DESIGN.md 3 and 4; mock-ups 02 and 10): what the Idea and Examples screens say, worked out without
// the store or the DOM, so it can be tested.

/** Where a played scene or step is, as much as the strip and Next need: messages sent, one moving, playing. */
export interface PlayAt {
  overview: boolean
  step: number
  sent: number
  moving: boolean
}

/**
 * The message on the stage now: the one in flight, else the one that has just landed; -1 before the first. The
 * narration card and the strip's in-flight cell both show this one.
 */
export const messageNow = (at: PlayAt): number => (at.overview ? -1 : at.moving ? at.sent : at.sent - 1)

/** The three states of a message cell (DESIGN.md 7): done, in flight (or just landed), to come. */
export type CellState = 'done' | 'here' | 'todo'

/** The state of each of a step's `count` messages. */
export function cellStates(count: number, at: PlayAt): CellState[] {
  const now = messageNow(at)
  return Array.from({ length: count }, (_, i) => (i === now ? 'here' : i < now ? 'done' : 'todo'))
}

/**
 * Which of `count` cells the strip shows when it has room for `max`: all of them when they fit, else a window of
 * `max` that keeps the message on the stage now in view, one done cell before it when there is one. [first, end).
 */
export function cellWindow(count: number, here: number, max: number): [number, number] {
  if (count <= max) return [0, count]
  const first = Math.max(0, Math.min(count - max, here - 1))
  return [first, first + max]
}

/** "1 scene", "2 scenes": counts in words, the noun after the number. */
export const counted = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** A piece of a sentence, with the numbers set apart to be drawn in mono ("about **50 ms**"). */
export interface Piece {
  text: string
  mono: boolean
}

const NUMBER = /(\d[\d,.:]*(?:\s?(?:µs|ms|s|KB|MB|GB|TB|%|x|×)(?![\w]))?)/g

/** A sentence cut into words and numbers, so the numbers can be drawn in mono. Joined again it is the sentence, exactly. */
export function monoPieces(sentence: string): Piece[] {
  const out: Piece[] = []
  let at = 0
  for (const m of sentence.matchAll(NUMBER)) {
    const i = m.index ?? 0
    // A trailing full stop or comma belongs to the sentence, not the number.
    const text = m[0].replace(/[.,:]+$/, '')
    if (i > at) out.push({ text: sentence.slice(at, i), mono: false })
    out.push({ text, mono: true })
    at = i + text.length
  }
  if (at < sentence.length) out.push({ text: sentence.slice(at), mono: false })
  return out
}

/** One line of real output (a terminal, a log): its number, its words, and whether it is lit (what came back). */
export interface LogLine {
  n: number
  text: string
  lit: boolean
}

const PROMPT = /^(\S*[>$#%]\s|\$\s|>\s)/

/**
 * The lines of a step's real output (`artefact.text`), numbered from 1. Where some lines are typed at a prompt
 * ("10.0.2.10:6379> GET ..."), the other lines are what came back, and they are lit; with no prompt at all,
 * nothing is lit (a config file, a single log line).
 */
export function logLines(text: string): LogLine[] {
  const lines = text.replace(/\n+$/, '').split('\n')
  const prompted = lines.some((l) => PROMPT.test(l))
  return lines.map((l, i) => ({ n: i + 1, text: l, lit: prompted && l.trim() !== '' && !PROMPT.test(l) }))
}

/** The paragraphs of a markdown text: the first is read, the rest may be folded (DESIGN.md 2, what gives way). */
export const paragraphs = (markdown: string) =>
  markdown
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)

/**
 * The heading over an idea's words in the margin: "What a cache is" where the overview opens on the thing it
 * defines ("A **cache** is ...", "**Replication** means ..."), else "The idea in short"; for any other idea, "What it
 * means".
 */
export function ideaHeading(idea: Pick<Idea, 'id' | 'text'>): string {
  if (idea.id !== 'overview') return 'What it means'
  const m = /^(?:(an?|the)\s+)?\*\*([^*]+)\*\*\s+(?:(are)\b)?/i.exec(idea.text.trim())
  if (!m) return 'The idea in short'
  const word = m[2]
  // Keep an acronym or a name as it is; lower the first letter of an ordinary word that opened the sentence.
  const thing = /^[A-Z]{2}/.test(word) ? word : word.charAt(0).toLowerCase() + word.slice(1)
  const article = m[1] ? m[1].toLowerCase() : ''
  return `What ${article ? `${article} ` : ''}${thing} ${m[3] ? 'are' : 'is'}`
}

/** What Next and Then say, and where Next goes (DESIGN.md 3, the Next and Then table). */
export interface UnderstandNext {
  small: string
  large: string
  then?: { lead: string; rest?: string }
  /** Where a press goes: a scene or step of the one on the stage, another idea or example, or on past the step. */
  go: { to: 'step'; step: number } | { to: 'item'; item: number } | { to: 'on' }
}

/** What comes after the last idea or example: the next step of the order (or topic), as Next and Then say it. */
export interface After {
  small: string
  large: string
  then?: { lead: string; rest?: string }
}

/** An idea as Next needs it: its name and its scenes' titles and message counts. */
export interface IdeaAt {
  term: string
  scenes: { title: string; messages: number }[]
}

/**
 * Next on an Idea screen. Mid-scene with a scene after it: "After message 4: scene 2 of 2" and that scene's headline,
 * then "Idea 2 of 6: Cache-aside". On an idea's last scene: "Next: idea 2 of 6" and its name (with "After message
 * 4:" while its messages still play), then the idea after it. On the last scene of the last idea: what comes after
 * the ideas.
 */
export function ideaNext(ideas: IdeaAt[], idea: number, at: PlayAt, after: After): UnderstandNext {
  const n = ideas.length
  const now = ideas[idea]
  const scene = at.overview ? 0 : at.step
  const scenes = now?.scenes ?? []
  const messages = scenes[scene]?.messages ?? 0
  const playing = !at.overview && (at.sent < messages || at.moving)
  const lead = playing && messages > 0 ? `After message ${messages}: ` : 'Next: '
  const ideaThen = (i: number) => (ideas[i] ? { lead: `Idea ${i + 1} of ${n}:`, rest: ideas[i].term } : { lead: after.large })
  if (scene < scenes.length - 1)
    return { small: `${lead}scene ${scene + 2} of ${scenes.length}`, large: scenes[scene + 1].title, then: ideaThen(idea + 1), go: { to: 'step', step: scene + 1 } }
  if (idea < n - 1) return { small: `${lead}idea ${idea + 2} of ${n}`, large: ideas[idea + 1].term, then: ideaThen(idea + 2), go: { to: 'item', item: idea + 1 } }
  return { small: after.small, large: after.large, then: after.then, go: { to: 'on' } }
}

/**
 * Next on an Examples screen. Before or within a step: "Next: Step 3 of 6" and that step's title, then the step after
 * it. On the last step: "Next: Example 5 of 5" and its title (the examples in the order the defaults show them),
 * then that example's first step. On the last step of the last example: what comes after the examples.
 */
export function exampleNext(steps: string[], at: PlayAt, examples: string[], k: number, after: After): UnderstandNext {
  const s = steps.length
  const step = at.overview ? -1 : at.step
  const stepThen = (i: number) =>
    i < s ? { lead: `Step ${i + 1} of ${s}:`, rest: steps[i] } : examples[k + 1] !== undefined ? { lead: `Example ${k + 2} of ${examples.length}:`, rest: examples[k + 1] } : { lead: after.large }
  if (step < s - 1) return { small: `Next: Step ${step + 2} of ${s}`, large: steps[step + 1], then: stepThen(step + 2), go: { to: 'step', step: step + 1 } }
  if (k < examples.length - 1)
    return {
      small: `Next: Example ${k + 2} of ${examples.length}`,
      large: examples[k + 1],
      then: examples[k + 2] !== undefined ? { lead: `Example ${k + 3} of ${examples.length}:`, rest: examples[k + 2] } : { lead: after.large },
      go: { to: 'item', item: k + 1 },
    }
  return { small: after.small, large: after.large, then: after.then, go: { to: 'on' } }
}

/**
 * An example's title cut short for the position line: up to its first comma ("One key expires"). Nothing when even
 * that is longer than `room` characters: the position line is one line and is never cut.
 */
export const shortTitle = (title: string, room = 24) => {
  const short = title.split(/,\s|:\s/)[0]
  return short.length <= room ? short : undefined
}

/** Hydrating a catalogue entry replaces its abbreviated prose and animation data. */
export function invalidateIdeas(lesson: Lesson) {
  known.delete(lesson)
  walks.delete(lesson)
}
