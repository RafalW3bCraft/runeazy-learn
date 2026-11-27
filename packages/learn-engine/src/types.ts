export type Vec3 = [number, number, number]

export type NodeType =
  | 'client'
  | 'loadbalancer'
  | 'server'
  | 'database'
  | 'cache'
  | 'queue'
  | 'cloud'
  | 'dns'
  | 'cdn'
  | 'gateway'
  | 'ratelimiter'
  | 'service'
  | 'worker'

export interface SceneNode {
  id: string
  type: NodeType
  pos: Vec3
  label?: string
  /** Real product this part runs: a key of TECH in engine/tech.ts (e.g. "nginx"). */
  tech?: string
  /** Short text shown in the inspector when this part is selected. */
  info?: string
  /** Learners can take this part down with "Simulate failure". */
  failable?: boolean
  /** Accent colour for the model's trim (hex). */
  accent?: string
  /**
   * Only present while a control has this value, so a slider can add and
   * remove machines: `{ "param": "servers", "gte": 3 }`.
   */
  when?: { param: string; gte?: number; eq?: ParamValue }
  /** Only on stage in walkthroughs: an extra part an example needs that the live playground does not model. */
  walkOnly?: boolean
}

/** A connection between two parts. `walkOnly` connections are drawn in walkthroughs only. */
export type SceneEdge = [from: string, to: string] | [from: string, to: string, options: { walkOnly?: boolean }]

export type ParamValue = number | boolean | string
export type Params = Record<string, ParamValue>

/** What every control says about itself. */
interface ControlBase {
  key: string
  label: string
  /** Ids of the parts this control acts on. They light up on the stage while the learner touches the control. */
  target?: string[]
}
export type SimControl =
  | (ControlBase & { type: 'slider'; min: number; max: number; step: number; default: number; unit?: string })
  | (ControlBase & { type: 'toggle'; default: boolean })
  | (ControlBase & { type: 'select'; options: [value: string, label: string][]; default: string })

export interface LegendItem {
  color: string
  label: string
}

/** A real command the learner can run in the terminal. The scenario's onCommand handles it. */
export interface CommandSpec {
  id: string
  /** Exactly what is typed, e.g. `curl -i http://shop.example.com/products/42`. */
  cmd: string
  /** What it does, in a few plain words. */
  about: string
}

export interface SimConfig {
  /** Scenario id, see engine/sim/registry.ts */
  kind: string
  controls?: SimControl[]
  legend?: LegendItem[]
  commands?: CommandSpec[]
}

export interface SceneConfig {
  nodes: SceneNode[]
  edges: SceneEdge[]
  sim?: SimConfig
}

export interface LessonMeta {
  id: string
  order: number
  title: string
  summary: string
  /** Use the authored diagram on the Ideas screen even if 3D was selected for another lesson. */
  ideaView?: '2d'
}

export interface QuizEvidenceTable {
  title: string
  context: string
  columns: string[]
  rows: string[][]
}

export interface QuizQuestion {
  /** A cue after one missed prediction, before the answer is revealed. */
  hint?: string
  /** A fixed case record to inspect when the question depends on specific observations. */
  evidence?: QuizEvidenceTable & { inspect: string; finding?: string; workedExample?: QuizEvidenceTable }
  /** A daily partition exercise. The date filter includes firstDay through days. */
  partitions?: { days: number; firstDay: number; dailyGiB: number }
  q: string
  options: string[]
  answer: number
  explain?: string
  /** The idea of this topic (the `idea` of an entry of learn.json) the question is about: where a wrong answer points back to. */
  idea?: string
  /**
   * How the question is replayed on the stage (the quiz's Do and Watch): which experiment's set-up, at which traffic
   * preset, with which parts failed, and the live number to watch. Null: the question has no replay and the idea it
   * tests plays instead. Not written yet for most topics (DESIGN.md 12.4).
   */
  replay?: { experiment: number; traffic?: string; fail?: string[]; metric: string; /** Start from an empty system (a Reset first), so a miss, a fill and a hit are seen. */ cold?: boolean } | null
}

/**
 * One guided experiment on the live system (experiments.json). Entry i is item i of the "## Try it" list of
 * content.md, and goes with entry i of tries.json (its one-click set-up) and of guesses.json (its prediction).
 * It is the same words as that list item, sorted by the moment they are needed: what to do, which numbers to
 * watch, what then happens, and why. So each can be shown at its own moment and none is held back or cut off.
 */
export interface Experiment {
  /** What to do, one action per entry, in order: every action the experiment needs. Markdown. */
  do: string[]
  /** The live numbers to keep an eye on, by the exact name they have on the parts of the stage. */
  watch: string[]
  /** What happens, one observation per entry, in the order it shows on the stage and in the numbers. Markdown. */
  see: string[]
  /** Why it happens: the reason, in a few sentences at most. Markdown. */
  why: string
  /** What to try next, or how to put things back. Markdown. */
  then?: string
  /** Seconds until the effect has shown, when it takes longer than a few. */
  wait?: number
  /** The idea of this topic (the `idea` of an entry of learn.json) that the experiment shows. */
  idea?: string
  /** What the watched numbers do after the action: checked by tests/experiment-claims.test.ts against the real simulation. */
  expect?: Expectation[]
}

export interface Expectation {
  /** The live number, by its exact name on the stage (normally one of `watch`). */
  stat: string
  /** The id of the part it is on (scene.json node id), when the same name is on several parts. */
  node?: string
  /** How it moves within `wait` seconds of the action: compared with its value just before the action ('up', 'down', 'stays'), or with a fixed value. */
  goes: 'up' | 'down' | 'stays' | 'zero' | 'above' | 'below'
  /** For 'above' and 'below': the value the number ends above or below. */
  value?: number
}

/** One step of the recipe automated tests use to prove a mission can be solved. */
export type SolveStep =
  | { set: Params }
  | { fail: string[] }
  | { recover: string[] }
  | { command: string }
  | { deploy: 'solution' }
  | { spike: true }
  | { wait: number }

/** A situation in the live system with a goal the learner has to reach. */
export interface Mission {
  id: string
  title: string
  /** The situation, in one or two sentences. */
  story: string
  /** What must become true. Names the live number to watch. Markdown. */
  goal: string
  /** A nudge, shown on request. Markdown. */
  hint: string
  /** Why the fix works, shown once the mission is done. Markdown. */
  debrief: string
  /** Applied when the learner presses Start: control values and parts that are down. */
  setup?: { params?: Params; failed?: string[] }
  /** Seconds the goal must stay met before it counts. Default 3. */
  hold?: number
  /** Recipe that solves the mission. Used only by automated tests. */
  solve: SolveStep[]
}

// ─────────────────────────────────────────────────────────── walkthroughs ──

/** One message travelling between parts during a walkthrough step. */
export interface WalkPacket {
  /** Node ids it travels through, in order. */
  path: string[]
  /** Short text that rides on the packet: "GET /products". */
  label: string
  kind: 'request' | 'response' | 'retry' | 'error' | 'internal'
  /** One line for the request log: what this message is. */
  info: string
  /** The message never arrives: it is refused at its last hop. */
  drop?: boolean
  /** Which of the five message kinds it is drawn as, where the kind table (from `kind`) would name the wrong one. */
  as?: MessageKind
}

/**
 * The five kinds of message the stage draws (DESIGN.md 5): a request (no outcome yet), an answer, the slow path (a
 * miss, a retry, a fallback), background work and a failure. Each has a colour per sheet (MESSAGE in lib/theme.ts)
 * and a shape of its own.
 */
export type MessageKind = 'request' | 'answer' | 'slow' | 'background' | 'failed'

/** One step of a walkthrough: what appears, what moves, and what it means. */
export interface WalkStep {
  title: string
  /** One short line under the title. */
  subtitle: string
  /** The explanation. Markdown. */
  text: string
  /** Key facts for this step, shown as a small table. */
  facts?: [name: string, value: string][]
  /** Parts that appear at this step (and stay). */
  show?: string[]
  /** Parts the camera zooms in on for this step. Default: everything on stage (zoomed out). */
  focus?: string[]
  /** A speech bubble pinned to a part for this step: the one thing to notice there. */
  callouts?: Record<string, string>
  /** Parts that are down during this step. */
  down?: string[]
  /** Connections that are broken during this step, drawn with a red gap: [["dbA", "dbB"]]. */
  cut?: [string, string][]
  /** A short status shown on a part's label during this step: "4 busy · 3 waiting". */
  badges?: Record<string, string>
  /** Messages sent in this step, one after another. */
  packets?: WalkPacket[]
  /** The real thing for this moment: a config file, a log line, a command and its output. */
  artefact?: { title: string; text: string }
}

/** Who an example is for. A learner picks their level once; every topic then lists the matching examples first. */
export type Level = 'beginner' | 'associate' | 'professional' | 'expert'
export const LEVELS: Level[] = ['beginner', 'associate', 'professional', 'expert']
export type ExampleKind = 'normal' | 'failure' | 'tradeoff'

/** A predefined example for a topic, explained one step at a time. */
export interface Walkthrough {
  id: string
  title: string
  /** One sentence: what this example shows. */
  summary: string
  /** Who it is pitched at. The first example of every topic is the beginner one. */
  level: Level
  /** What sort of scenario it is: the normal path, something breaking, or a pitfall and its fix. */
  kind?: ExampleKind
  /** Shown before the first step: what the example is about and the facts worth knowing going in. Markdown. */
  overview?: { text: string; facts?: [name: string, value: string][] }
  steps: WalkStep[]
}

/** The Real world step of a topic: where it sits in a whole system, and how one real company does it. */
export interface RealWorld {
  /** Ids of the parts of the whole-system map (lib/systemMap.ts) this topic is about. */
  parts: string[]
  /** One sentence: where this topic sits in a whole system. */
  where: string
  company: string
  /** The product or system the example is about. */
  system: string
  /** One sentence saying what they do. Shown large. */
  headline: string
  /** Two or three more sentences. Markdown. */
  story: string
  /** Two to four real figures, each from the source. */
  facts: [string, string][]
  /** One sentence to take away. */
  takeaway: string
  /** Where the figures and the mechanism come from: one to four pages, the main one first. */
  sources: { label: string; url: string }[]
  /** The year the main figures are from. A figure from another year says so in its value. */
  asOf: string
  /**
   * The real system, drawn on the 3D stage: its own parts and connections, with real names.
   * Used only in the Real world step, in place of the topic's classroom scene.
   */
  scene?: { nodes: SceneNode[]; edges: SceneEdge[] }
  /** How the real system works, played on that stage step by step like any other example. */
  walk?: Walkthrough
}

/**
 * A question asked before a thing to try (guesses.json): the learner picks what they think will happen, then
 * does it and sees. The question is "What do you think will happen?" unless `q` asks something more exact.
 */
export interface Guess {
  q?: string
  /** Two or three short outcomes, one of them right. */
  options: string[]
  /** Index of the right one. */
  answer: number
}

// ───────────────────────────────────────────────────────────────── inside ──

/**
 * How a box on the Inside board draws its items:
 *   table  rows of key and value (a hash table, an index, a routing table)
 *   list   a row of cells, joined by arrows when `arrows` is set (a linked list, a log, a queue)
 *   tree   nodes under their `parent` (a B-tree, a trie)
 *   ring   points on a circle at `at` degrees (consistent hashing)
 *   meter  one number out of `max` (memory used, tokens left)
 *   vars   named values (variables in the code, counters)
 */
export type InsideKind = 'table' | 'list' | 'tree' | 'ring' | 'meter' | 'vars'

/** One thing in a box. The same `id` in two boxes is the same thing: both light up together. */
export interface InsideItem {
  id: string
  /** The key, the name, or the cell's text. */
  text: string
  /** The value, or a small second line. */
  sub?: string
  /** tree: the id of the node above. */
  parent?: string
  /** ring: where on the circle, in degrees from the top, clockwise. */
  at?: number
}

/** A data structure on the Inside board. */
export interface InsideBox {
  id: string
  kind: InsideKind
  /** What it is, in plain words: "Hash table: key to value". */
  label: string
  /** table: the two column headings. */
  cols?: [string, string]
  /** list: what each end means, e.g. ["most recent", "least recent"]. */
  ends?: [string, string]
  /** list: draw arrows between the cells, one way or both ways (a doubly linked list). */
  arrows?: boolean | 'both'
  /** meter: the most it holds, and the unit. */
  max?: number
  unit?: string
}

/** One step of an Inside view: what the structures hold now and what it means. */
export interface InsideStep {
  title: string
  /** The explanation. Markdown, two or three short sentences. */
  text: string
  /** What changes in the boxes at this step: box id to its items (or a number, for a meter). Boxes not named keep what they had. */
  set?: Record<string, InsideItem[] | number>
  /** Ids of the items this step is about. */
  hi?: string[]
  /** Ids of items that are wrong or about to go. */
  bad?: string[]
  /** The lines of the code running at this step, counted from 1: one line or [first, last]. */
  line?: number | [number, number]
  /** Wires drawn between the boxes at this step: who asks whom, and who answers. */
  flow?: { from: string; to: string; label: string; kind: 'ask' | 'answer' }[]
}

/** A look inside one part of the system: its data structures, played step by step, with the code that does it. */
export interface InsideView {
  id: string
  /** The id of the part on the topic's stage this is inside. */
  part: string
  title: string
  /** One sentence: what you will see. */
  summary: string
  level: Level
  boxes: InsideBox[]
  /** The code that does it, short enough to read in one go. */
  code?: { title: string; lang: string; text: string }
  /** Where the real system does this: a file or page in its own source or docs. */
  real?: { label: string; url: string; text: string }
  steps: InsideStep[]
}

/** A step of a Learn scene: like a step of an example, but only its title is needed. */
export type LearnStep = Pick<WalkStep, 'title'> & Partial<Omit<WalkStep, 'title'>>

/** The animation for one idea of the Learn step (learn.json): a few steps on the topic's own stage. */
export interface LearnScene {
  /** The idea it shows: "Overview", or the name of a concept under "## How it works" in content.md. */
  idea: string
  steps: LearnStep[]
}

export interface ApplicationCheck {
  hint?: string
  prompt: string
  format: string
  answer: string
  explain: string
  inputs?: [string, string][]
  setup?: Params
}

export interface OperatingCase {
  hint?: string
  record?: QuizEvidenceTable
  scenario: string
  options: [string, string]
  answer: number
  feedback: string
}

export interface Lesson {
  operatingCase?: OperatingCase
  applicationCheck?: ApplicationCheck
  /** The Learn step's animations, one per idea (learn.json). */
  learn?: LearnScene[]
  /** Looks inside the parts (inside.json). */
  inside?: InsideView[]
  /** One guess per thing to try, in the same order (guesses.json). An entry is null where there is nothing to predict. */
  guesses?: (Guess | null)[]
  /** How a real company does it (realworld.json). */
  real?: RealWorld
  /**
   * One-click setups for the "things to try" (tries.json): entry i sets the live system up for item i of the
   * list under "## Try it" in content.md, by moving controls and taking parts down or bringing them back.
   */
  tries?: (SolveStep[] | null)[]
  /** The things to try, sorted into do, watch, see and why (experiments.json): entry i is item i of "## Try it". */
  experiments?: Experiment[]
  walkthroughs: Walkthrough[]
  meta: LessonMeta
  scene: SceneConfig
  missions: Mission[]
  quiz: QuizQuestion[]
  /** Markdown; each `## Heading` becomes a tab in the info panel. */
  content: string
}
