import { loadPrefs, savePrefs } from '../lib/prefs'
import { useHomeView } from '../lib/homePlace'
import { applyTheme, initialTheme, type Theme } from '../lib/theme'
import { create, type StateCreator } from 'zustand'
import type { Lesson, Level, Params, SceneNode, SolveStep, Walkthrough } from '@runeazy/learn-engine/types'
import type { ConfigFile, LogLine, Stat, TermLine } from '@runeazy/learn-engine/sim/types'
import type { EngineInput, MissionStatus, UiUpdate } from '@runeazy/learn-engine/sim/engine'
import type { LabRun } from '@runeazy/learn-engine/lab/types'
import { runLab } from '@runeazy/learn-engine/lab/runLab'
import { controlDefaults, crowdSize } from '@runeazy/learn-engine/sceneData'
import { simBridge } from '@runeazy/learn-engine/sim/bridge'
import { getLesson, isLessonLoaded, loadLesson } from '@runeazy/learn-content/lessons'
import { getLab, RECOVERY_LESSON } from '@runeazy/learn-content/lessons/labs'
import { clearCode, loadCode, saveCode } from '../lib/code'
import { fitInside, type InsideAt } from '../lib/inside'
import { WALK_START, atEnd, atOverview, atWalkStep, fitWalk, nextOf, within, type WalkState } from '@runeazy/learn-engine/lib/walkthrough'
import type { RunEvent } from '@runeazy/learn-engine/host'
import { pathOf, stageLesson, type PathStep } from '../lib/path'
import { hasScenes, ideasOf } from '@runeazy/learn-content/lessons/ideas'
import { resetIsTask } from '@runeazy/learn-engine/lib/loop'
import type { Route } from '../lib/route'
import { bossPoints, DAILY_GOAL, dayKey, levelOf, loadGame, saveGame, streakOf, type GameState } from '../lib/game'
import { player, pointsNow } from '../lib/gameFacts'
import { play, setSoundOn } from '../lib/sound'
import { tryList } from '../lib/markdown'
import { READING_STEPS, showsNumbers, statKey, statNumber } from '@runeazy/learn-engine/lib/metrics'
import { emptyProgress, experimentWait, type LessonProgress, type Progress } from '../lib/progress'
import { extensions } from '../slots/extensions'
import { setupMatches } from '@runeazy/learn-engine/lib/tries'
import { quizCounts } from '../lib/quizLoop'

/** The four steps of a lesson. */
/** `idea` is the Learn step played on the stage, idea by idea (topics with a learn.json). */
/** What the home page shows: the topics by district, the real systems by company, or the blank design canvas. */
export type Realm = 'design' | 'real' | 'canvas'

export type Step = 'learn' | 'idea' | 'inside' | 'real' | 'explore' | 'build' | 'quiz'
/** Steps where the stage shows the system on its own, with no numbers or controls over it. */
export const isCalm = (step: Step) => READING_STEPS.includes(step)
/** Walkthrough: a predefined example explained step by step. Playground: the live system with every control. */
export type Mode = 'walkthrough' | 'playground'
export type StageView = '3d' | 'sequence'
/**
 * The three things a topic plays on the stage step by step, named as the steps that show them: its ideas
 * (`learn`), its examples (`watch`) and the real company's system (`real`). Each keeps a place of its own.
 */
export type Played = 'learn' | 'watch' | 'real'

/** What `navigate` can be told besides the address. */
export interface NavigateOptions {
  /** This is not a new place for the Back button: the address bar rewrites the entry it is on. */
  replace?: boolean
  /** Inside: open the code drawer as well. */
  code?: boolean
}

let navigationVersion = 0

const LOG_LINES_PER_PART = 60
const TERMINAL_LINES = 400
const HISTORY_POINTS = 120
/** Seconds of simulation time between samples of the live numbers: 2 a second, so 120 samples are the last minute. */
const HISTORY_EVERY = 0.5
const DEFAULT_HOLD = 3
/** Run events kept for the run log and the move marks on the charts. */
const EVENTS = 60

/** Something that happened to the live system, for the run log and the move mark on a chart (the engine's RunEvent). */
export type { RunEvent }

/** Which screen is on show: what the frame draws (src/ui/screens/index.ts). */
export type Screen = 'landing' | 'home' | 'canvas' | 'outline' | 'idea' | 'examples' | 'try' | 'quiz' | 'real' | 'inside'

/** A short note that pops up: points won, a new level, a badge, the daily goal. */
export interface Toast {
  id: number
  kind: 'points' | 'level' | 'badge' | 'goal' | 'streak'
  title: string
  text?: string
}

/**
 * The things to try in Play, in a topic without challenges: the one the learner picked with "Set it up for me",
 * the guesses they chose to skip, and how many seconds the live system has been in the state that thing `at`
 * asks for. Kept while the topic is open, whichever screen shows it.
 */
export interface ExperimentState {
  picked: number | null
  skipped: number[]
  at: number
  held: number
  /** The Sandbox is open: every control, no task (`/learn/topic/<topic>/try` with no experiment). */
  sandbox: boolean
  /**
   * The experiments the learner has acted on since their guess (a control moved, a preset, a part failed or brought
   * back, Reset, "Do it for me"). Do is done only by a move made in the experiment, never because the system's own
   * cold start already looks like the task's end (experiment 1, "Press Reset").
   */
  moved: number[]
}
const NO_EXPERIMENT: ExperimentState = { picked: null, skipped: [], at: -1, held: 0, sandbox: false, moved: [] }

/**
 * An attempt at the open topic's quiz: the question on screen (one past the last is the result), and every option
 * tried for each question, in the order they were tried. Kept while the topic is open, so leaving the quiz and coming
 * back finds it where it was.
 */
export interface QuizAttempt {
  at: number
  tries: Record<number, number[]>
  /** The attempt went past its last question and was counted. Going back to review it and on again counts nothing more. */
  scored?: true
  /**
   * The tries of the questions that came back after the last one (a missed question is asked once more). A right
   * first answer there counts: the quiz is passed when every question has a right first answer (lib/quizLoop.ts
   * quizCounts), the first time or when it came back.
   */
  retry?: Record<number, number[]>
  /** Home's Review: an attempt that counts nothing, the first time round or when a question comes back. */
  review?: true
}
const NEW_ATTEMPT: QuizAttempt = { at: 0, tries: {} }

export interface AppState {
  loadingLesson: string | null
  lessonLoadError: { message: string; route: Route; options: NavigateOptions } | null
  // ── where the learner is ──────────────────────────────────────────────
  /** The home page (the roadmap of all topics) is showing, not a topic. */
  home: boolean
  /** Which world the home page shows. */
  realm: Realm
  /** The landing page is showing: what a first-time visitor sees before the world. */
  landing: boolean
  /**
   * Counts navigation replacements. The address bar updates the current entry for these moves.
   */
  quiet: number
  /** Where the last visit ended in a topic, as an address (lib/route.ts). Read once when the app starts, for "Continue" on the home page. */
  previewAddress?: string
  lastVisit: string
  /** Who the learner says they are. Topics list the examples for this level first. */
  level: Level
  /** The topic is open on the current activity's list. */
  outline: boolean
  practice?: Route['practice']
  lessonId: string | null
  step: Step
  /** The stage fills the whole window (or screen). */
  fullStage: boolean
  theme: Theme
  /** In a walkthrough the camera moves to what each step is about. Off once the learner takes the view into their own hands. */
  autoFocus: boolean
  selectedNodeId: string | null
  /** Which "show details" folds in the side panel are open. A fold the learner opened stays open on the next step. */
  folds: Record<string, boolean>

  // ── walkthrough ───────────────────────────────────────────────────────
  /**
   * `mode` and `step` together say which of the topic's six steps is on screen. Ask `pathNow`, which is what the
   * screen, the step bar and the address all ask. They are only ever set together, by `navigate` and `goPath`:
   *   the idea      walkthrough, idea     (playground, learn in a topic with no scenes for its ideas)
   *   see it work   walkthrough, learn
   *   real world    walkthrough, real     (playground, real in a topic with no real system to play)
   *   inside        playground, inside
   *   play          playground, explore   or build, with the code lab open
   *   check         playground, quiz
   */
  mode: Mode
  stageView: StageView
  /**
   * Where the learner is in each thing the topic plays: its ideas, its examples and the real system each have a
   * place of their own, kept while the learner is elsewhere in the topic and never read as another's. Read the
   * one on the stage through `walkNow`, which also keeps it within what exists. `WALK_START` itself means
   * that one has not been started in this topic yet.
   */
  walks: Record<Played, WalkState>
  /** The Inside step: which part's view is open, which of its steps, and whether it plays by itself. Read it through `insideNow`. */
  inside: InsideAt
  /** Where the learner was in Play: at the things to try, or in the code lab. Going to Play comes back there. */
  tryStep: 'explore' | 'build'
  /** The Inside board's code drawer is open. */
  insideCode: boolean

  // ── simulation inputs ─────────────────────────────────────────────────
  playing: boolean
  speed: number
  /** Current values of the lesson's controls. */
  params: Params
  failedNodes: string[]
  /** Mission being played, if any. */
  activeMission: string | null
  /** Bumped to restart the simulation from scratch. */
  simEpoch: number

  /** What happened to the live system, newest last (at most 60): the run log, and the move marks on the charts. */
  events: RunEvent[]
  /** The Sandbox's Watch picker: up to two live numbers, as statKeys (lib/metrics.ts). */
  watchPick: string[]

  // ── simulation outputs (written by <Simulation>) ──────────────────────
  stats: Stat[]
  /** Recent values per stat label, for sparklines. */
  history: Record<string, number[]>
  historyAt: number
  /** The live system's own clock, in seconds it has run (it stops while paused, hidden or stuck; it restarts at 0). */
  simTime: number
  loads: Record<string, number>
  cut: [string, string][]
  /** Log tail per part. */
  logs: Record<string, LogLine[]>
  terminal: TermLine[]
  config: ConfigFile[]
  mission: MissionStatus | null
  /** A lesson bug stopped the simulation. */
  simError: string | null

  // ── code lab ──────────────────────────────────────────────────────────
  /** Editor contents for the current lesson. */
  code: string
  /** The code running the simulation right now. Null: built-in behaviour. */
  deployedCode: string | null
  /** Why the deployed code was stopped. */
  policyError: string | null
  labRun: LabRun | null
  labBusy: boolean

  // ── progress ──────────────────────────────────────────────────────────
  progress: Progress
  /** Mission that was just completed, for the celebration. */
  justCompleted: string | null
  /** What the learner guessed would happen, per thing to try: "dns:2" → the option they picked. Not kept between visits. */
  guesses: Record<string, number>
  /** The things to try of the open topic: which one is the goal, and how long its state has been held (`experimentNow`). */
  experiment: ExperimentState
  /** The attempt at the open topic's quiz in progress. */
  quizAttempt: QuizAttempt
  /** Right guesses in a row. */
  streak: number
  /** Parts to light up on the stage: the ones the control under the learner's hand acts on. */
  spot: string[]
  // ── the game ──────────────────────────────────────────────────────────
  /** Boss rounds, the days learned, sound on or off (lib/game.ts). Points for topics come from `progress`. */
  game: GameState
  /** Short notes that pop up when points, a level, a badge or the daily goal is won. */
  toasts: Toast[]
  /** The boss round (all the course's topics) is being played. */
  boss: boolean
  /** The thing to try that just ticked itself: confetti and a few words on the stage. `id` changes each time. */
  cheer: { id: number; text: string; all: boolean } | null

  // ── actions ───────────────────────────────────────────────────────────
  /**
   * Go to an address (lib/route.ts): the home page or one of its sections, a topic, one of its steps, an example
   * or idea or look inside, and a step of it. This is the one way to go somewhere: everything that changes is
   * worked out first and written to the store once, so a move is one change for whoever watches the store, and
   * one entry for the Back button. Whatever the address names that does not exist is left out, down to the home page.
   */
  navigate: (route: Route, options?: NavigateOptions) => void | Promise<void>
  /** Home's Review: the topic's quiz, at the first question missed, as an attempt that counts nothing. One write. */
  reviewQuiz: (lessonId: string, at: number) => void
  setLanding: (landing: boolean) => void
  /** From the landing page into the world. */
  enterWorld: () => void
  setLevel: (level: Level) => void
  /** Open the Sandbox of the open topic: Try it with every control and no task. One write, also from another step. */
  openSandbox: () => void
  /** The Sandbox's Watch picker: the live numbers to watch, as statKeys (two at most). */
  setWatchPick: (keys: string[]) => void
  /** A traffic preset (Quiet, Busy, Rush hour): sets the control and says so in the run log. */
  setPreset: (key: string, value: Params[string], name: string) => void
  /** Every failed part brought back ("Put it all back"). */
  restoreAll: () => void
  /** Set the live system up in one go: move controls, take parts down, bring parts back. */
  applySetup: (steps: SolveStep[], playing?: boolean) => void
  /**
   * Go to another of the open topic's steps: the idea, see it work, real world, inside, play, check. The step
   * is found as it was left (the idea, the example and step, the view the learner was on), and what was
   * playing in the step they leave stops where it is. One write, like `navigate`.
   */
  goPath: (to: PathStep) => void
  toggleFold: (id: string) => void
  /** Open a step of the current Inside view, or of the supplied view. */
  insideGoto: (step: number, view?: number) => void
  setInsideCode: (open: boolean) => void
  /**
   * Make thing to try `index` of the open topic the goal now, without touching the live system. (It is done only
   * by doing it: the live system held in its state, see `watchExperiment`.)
   */
  pickExperiment: (index: number) => void
  /** Say what you think will happen before a thing to try. */
  setGuess: (id: string, index: number, option: number) => void
  /**
   * "Set it up for me": put the live system in the state thing to try `index` of the open topic asks for (controls
   * moved, parts taken down or brought back), make it the goal, and show the controls so the change is seen.
   */
  setUpExperiment: (index: number) => void
  /** Go on to a thing to try without saying first what will happen. */
  skipGuess: (index: number) => void
  /**
   * The live system was looked at again (lib/topic.ts looks four times a second while Play is on screen), and has
   * run `seconds` of its own time since the last look: its clock (`simTime`) runs at its speed and stops when it is
   * paused, its tab is hidden, its frames stop or it is stuck. While it is running in the state the current thing to
   * try asks for, those seconds add up, and once it has been there long enough the thing ticks itself. `afresh`: the
   * count starts again with this look (Play has just come on screen).
   */
  watchExperiment: (seconds: number, afresh?: boolean) => void
  dismissCheer: () => void
  setSpot: (ids: string[]) => void
  setSound: (on: boolean) => void
  setBoss: (on: boolean) => void
  /** A boss round ended with this many right answers out of ten. */
  finishBoss: (right: number) => void
  dismissToast: (id: number) => void
  setStageView: (view: StageView) => void
  /** Choose one of the topic's examples and start it from the top. */
  walkExample: (example: number) => void
  /** Open an idea at its first step. */
  ideaGoto: (idea: number) => void
  /** An idea's explainer was stepped through to its end: the idea counts as seen, as its scene played to the end would. */
  ideaExplained: (lessonId: string, ideaId: string) => void
  walkGoto: (step: number) => void
  /** Go back to one message of a step and send it again (the messages after it are unsent). */
  walkReplay: (step: number, index: number) => void
  /** Back to the example's overview: the whole system, zoomed out. */
  walkOverview: () => void
  /** Send the next message, or move on to the next step when this one has none left. */
  walkNext: () => void
  /** The travelling message has arrived. */
  walkArrived: () => void
  /** Back to the start of this step, or to the previous step. */
  walkBack: () => void
  walkRestart: () => void
  /** Play: show the things to try, or the code lab. (Going to another step of the topic is `goPath`.) */
  setStep: (step: 'explore' | 'build') => void
  setFullStage: (full: boolean) => void
  setTheme: (theme: Theme) => void
  setAutoFocus: (on: boolean) => void
  selectNode: (id: string | null) => void
  toggleFailed: (id: string) => void
  setParam: (key: string, value: Params[string]) => void
  setPlaying: (playing: boolean) => void
  setSpeed: (speed: number) => void
  resetSim: () => void
  startMission: (id: string) => void
  stopMission: () => void
  dismissCelebration: () => void
  applyUi: (ui: UiUpdate) => void
  clearTerminal: () => void
  /** Add lines to the terminal from the page itself (help text, unknown command). */
  printTerminal: (lines: TermLine[]) => void
  setSimError: (message: string | null) => void
  setCode: (code: string) => void
  resetCode: () => void
  deploy: () => void
  undeploy: () => void
  policyResult: (ok: boolean, error: string | null) => void
  completeRecoveryLab: () => void
  runTests: () => Promise<void>
  /**
   * Quiz: pick an option for the question on screen. An option already tried, or a question already answered, stays
   * as it is. Only the first pick of each question counts toward the pass; after a miss the explanation is shown and
   * another try is allowed.
   */
  quizPick: (option: number) => void
  /**
   * Quiz: go to question `at` (counted from 0). Back is always allowed; forward only one question at a time, once
   * the question on screen is answered right. Going past the last question finishes the attempt, and it is scored
   * once: passed when every question has a right first answer (quizCounts; a missed one can still count when it
   * comes back, quizRetry).
   */
  quizGo: (at: number) => void
  /**
   * Quiz: an answer to question `question` when it came back after the last one. Once the attempt is scored, a right
   * first answer here can make the quiz count (quizCounts), and then it is passed.
   */
  quizRetry: (question: number, option: number) => void
  /** Quiz: a new attempt, from the first question, with nothing answered. */
  quizAgain: () => void
}

const starterCode = (lessonId: string) => loadCode(lessonId) ?? getLab(lessonId)?.starter ?? ''

/** Everything the simulation produces, cleared whenever it restarts. */
const freshOutputs = () => ({
  stats: [] as Stat[],
  history: {} as Record<string, number[]>,
  historyAt: -1,
  simTime: 0,
  loads: {} as Record<string, number>,
  cut: [] as [string, string][],
  logs: {} as Record<string, LogLine[]>,
  config: [] as ConfigFile[],
  mission: null as MissionStatus | null,
  simError: null as string | null,
})

function updateLesson(progress: Progress, id: string, change: (p: LessonProgress) => LessonProgress): Progress {
  const next = { ...progress, [id]: change(progress[id] ?? emptyProgress()) }
  extensions().progress.save(next)
  return next
}


// ── where the learner is: read it through these ────────────────────────────────────────────────────────

/** Which of the topic's six steps is on screen. The screen, the step bar and the address all ask this, so they always agree. */
export const pathNow = (s: AppState): PathStep => pathOf(s.mode, s.step, (getLesson(s.lessonId)?.walkthroughs.length ?? 0) > 0)

/** Which of the three things a topic plays the stage is set to (the examples, in the steps that play none of them). */
export const playedNow = (s: AppState): Played => (s.step === 'idea' ? 'learn' : s.step === 'real' ? 'real' : 'watch')

/**
 * Where the learner is in what the stage plays now: the ideas, an example, or the real system. Always a place
 * that exists: the example, the step and the messages sent are brought within what there is (fitWalk).
 */
export function walkNow(s: AppState): WalkState {
  const lesson = getLesson(s.lessonId)
  const walk = s.walks[playedNow(s)]
  return lesson ? fitWalk(walk, stageLesson(lesson, s.step).walkthroughs) : walk
}

/** The idea's scene, the example or the real system's animation on the stage now. Nothing in the steps that play none (inside, play, check). */
export function walkthroughNow(s: AppState): Walkthrough | undefined {
  const lesson = getLesson(s.lessonId)
  return lesson && s.mode === 'walkthrough' ? stageLesson(lesson, s.step).walkthroughs[walkNow(s).example] : undefined
}

/** Where the learner is in the Inside step. Always a view and a step that exist (fitInside). */
export const insideNow = (s: AppState): InsideAt => fitInside(s.inside, getLesson(s.lessonId)?.inside ?? [])

/**
 * The thing to try that is the goal now in the open topic: the one the learner picked with "Set it up for me",
 * or else the first that is not done. -1 when there is none (all done, or a topic with challenges instead).
 */
export function experimentNow(s: AppState): number {
  const lesson = getLesson(s.lessonId)
  if (!lesson || lesson.missions.length > 0) return -1
  const count = tryList(lesson.content).length
  const done = s.progress[lesson.meta.id]?.experiments ?? []
  if (s.practice?.kind === 'experiment') {
    const index = s.practice.index
    return done.includes(index) ? -1 : index
  }
  const picked = s.experiment.picked
  if (picked !== null && picked < count && !done.includes(picked)) return picked
  for (let i = 0; i < count; i++) if (!done.includes(i)) return i
  return -1
}

/** A topic is what is on screen: not the home page, and not the landing page over it. Only then does anything in it play. */
export const onScreen = (s: AppState) => !s.home && !s.landing

/** Which screen the frame draws now. */
export function screenNow(s: AppState): Screen {
  if (s.landing) return 'landing'
  if (s.home || !getLesson(s.lessonId)) return s.realm === 'canvas' ? 'canvas' : 'home'
  if (s.outline) return 'outline'
  const path = pathNow(s)
  return path === 'learn' ? 'idea' : path === 'watch' ? 'examples' : path
}

/** The Sandbox is on screen: Try it with every control and no task. */
export const sandboxNow = (s: AppState): boolean => !s.outline && onScreen(s) && pathNow(s) === 'try' && s.experiment.sandbox

/** The last move the visitor made on the live system (a control, a preset, a failure), of one control when `key` is given. */
export function lastMoveNow(s: Pick<AppState, 'events'>, key?: string): RunEvent | undefined {
  for (let i = s.events.length - 1; i >= 0; i--) {
    const e = s.events[i]
    if ((e.kind === 'set' || e.kind === 'preset' || e.kind === 'fail') && (key === undefined || e.key === key)) return e
  }
  return undefined
}

/**
 * The watched numbers of the open experiment that have just crossed the value it expects (its `expect` entries going
 * 'above' or 'below' a value), between the last two samples of their history: one sentence each, for the run log.
 */
function crossings(s: AppState, history: Record<string, number[]>): string[] {
  const lesson = getLesson(s.lessonId)
  const at = s.experiment.at >= 0 ? s.experiment.at : experimentNow(s)
  const expect = lesson?.experiments?.[at]?.expect ?? []
  const out: string[] = []
  for (const e of expect) {
    if (e.value === undefined || (e.goes !== 'above' && e.goes !== 'below')) continue
    const stat = s.stats.find((x) => x.label === e.stat && (!e.node || x.node === e.node))
    if (!stat) continue
    const line = history[statKey(stat)] ?? []
    const [a, b] = line.slice(-2)
    if (a === undefined || b === undefined) continue
    if ((a <= e.value && b > e.value) || (a >= e.value && b < e.value)) out.push(`${e.stat} went ${b > e.value ? 'above' : 'below'} ${e.value}`)
  }
  return out
}

// ── going somewhere ────────────────────────────────────────────────────────────────────────────────────

/** A move that waits for the camera to close in first, and what to undo if another move is made before it. */
let waiting: { timer: ReturnType<typeof setTimeout>; undo?: () => void } | undefined

/**
 * Make a move once `ms` have passed, unless the learner goes somewhere else first: the dive into a part and the
 * home map's arrival wait for the camera to close in, and a click elsewhere in the meantime wins. `undo` puts back
 * what the wait had begun (the stage faded, the camera closed in) when the move is dropped.
 */
export function moveAfter(ms: number, move: () => void, undo?: () => void) {
  dropWaitingMove()
  const timer = setTimeout(() => {
    waiting = undefined
    move()
  }, ms)
  waiting = { timer, undo }
}

/** Going somewhere drops a move that was still waiting. */
function dropWaitingMove() {
  if (!waiting) return
  const { timer, undo } = waiting
  waiting = undefined
  clearTimeout(timer)
  undo?.()
}

/** Stopped where it is: not playing by itself, no message on its way. The same object when it already is. */
const paused = (walk: WalkState): WalkState => (walk.playing || walk.moving ? { ...walk, playing: false, moving: false } : walk)

/** Everything a topic plays, stopped where it is: for leaving a step, or the topic. */
function still(s: AppState): Pick<AppState, 'walks' | 'inside'> {
  const walks = { learn: paused(s.walks.learn), watch: paused(s.walks.watch), real: paused(s.walks.real) }
  const same = walks.learn === s.walks.learn && walks.watch === s.walks.watch && walks.real === s.walks.real
  return { walks: same ? s.walks : walks, inside: s.inside.playing ? { ...s.inside, playing: false } : s.inside }
}

/** A step the topic has: the one asked for, or the idea in place of examples or looks inside that it does not have. */
const stepOf = (lesson: Lesson, to: PathStep): PathStep => ((to === 'watch' && lesson.walkthroughs.length === 0) || (to === 'inside' && !lesson.inside?.length) ? 'learn' : to)

/**
 * The stage and the side panel set to one of a topic's six steps. Whatever was playing stops where it is, and
 * the step is found as it was left: the ideas, the examples, the real system and the looks inside each keep a
 * place of their own. The first time, the ideas begin at the first one and the examples open on their overview.
 */
function atStep(s: AppState, lesson: Lesson, to: PathStep): Partial<AppState> {
  const { walks, inside } = still(s)
  const base = {
    inside,
    playing: false,
    selectedNodeId: null,
    // The code drawer belongs to Inside: it is closed everywhere else.
    insideCode: to === 'inside' ? s.insideCode : false,
  }
  // The idea is played on the stage where the topic has scenes for its ideas.
  if (to === 'learn' && hasScenes(lesson)) {
    const learn = walks.learn === WALK_START ? { ...WALK_START, overview: false } : walks.learn
    return { ...base, mode: 'walkthrough', step: 'idea', walks: { ...walks, learn }, autoFocus: true, stageView: '3d' }
  }
  if (to === 'watch') {
    const watch = walks.watch
    return { ...base, mode: 'walkthrough', step: 'learn', walks: { ...walks, watch }, autoFocus: true }
  }
  if (to === 'real' && lesson.real?.scene && lesson.real.walk) return { ...base, mode: 'walkthrough', step: 'real', walks, autoFocus: true, stageView: '3d' }
  if (to === 'inside') return { ...base, mode: 'playground', step: 'inside', walks }
  // Play comes back to wherever the learner was in it: the things to try, or the code lab. What they did to the
  // live system (controls moved, parts taken down) stays as they left it in every step of the topic: only
  // another topic, Reset or starting a challenge puts it back.
  return { ...base, mode: 'playground', step: to === 'try' ? s.tryStep : to, walks }
}

/** Another of the open topic's steps (see `goPath`). Nothing changes when it is the step already on screen, or no topic is. */
function toPath(s: AppState, to: PathStep): AppState | Partial<AppState> {
  const lesson = getLesson(s.lessonId)
  if (!lesson || !onScreen(s)) return s
  const path = stepOf(lesson, to)
  // Opening a section from the outline is still a move when it is already selected.
  if (s.outline) return { ...atStep(s, lesson, path), outline: false }
  return path === pathNow(s) ? s : atStep(s, lesson, path)
}

/** An event for the run log, at the live system's clock now, keeping the last EVENTS. */
const logged = (s: AppState, event: Omit<RunEvent, 't'>): RunEvent[] => [...s.events, { t: s.simTime, ...event }].slice(-EVENTS)

/** Whether the guess of experiment `at` is made or skipped (or it has none): the task is open. */
const guessReady = (s: AppState, at: number) => {
  const guess = getLesson(s.lessonId)?.guesses?.[at]
  return !guess || s.guesses[`${s.lessonId}:${at}`] !== undefined || s.experiment.skipped.includes(at)
}

/** The learner acted on the live system: the experiment on screen counts it as its move, once its guess is made. */
const acted = (s: AppState): Partial<AppState> => {
  const at = experimentNow(s)
  if (at < 0 || s.experiment.moved.includes(at) || !guessReady(s, at)) return {}
  return { experiment: { ...s.experiment, moved: [...s.experiment.moved, at] } }
}

/** A control's name, for the run log. */
const controlLabel = (s: AppState, key: string) => getLesson(s.lessonId)?.scene.sim?.controls?.find((c) => c.key === key)?.label ?? key
/** A part's name, for the run log. */
const partLabel = (s: AppState, id: string) => getLesson(s.lessonId)?.scene.nodes.find((n) => n.id === id)?.label ?? id
const shown = (v: Params[string] | undefined) => (typeof v === 'boolean' ? (v ? 'on' : 'off') : String(v))

/**
 * A topic opened from scratch: nothing of it played yet, the live system as it normally runs. Which of its
 * steps is on screen is set right after (atStep).
 */
function freshTopic(s: AppState, id: string): Partial<AppState> {
  return {
    home: false,
    lessonId: id,
    walks: { learn: WALK_START, watch: WALK_START, real: WALK_START },
    inside: { view: 0, step: 0, playing: false },
    insideCode: false,
    tryStep: 'explore',
    practice: undefined,
    stageView: '3d',
    autoFocus: true,
    selectedNodeId: null,
    playing: false,
    params: controlDefaults(getLesson(id)?.scene.sim),
    failedNodes: [],
    activeMission: null,
    simEpoch: s.simEpoch + 1,
    ...freshOutputs(),
    terminal: [],
    code: starterCode(id),
    deployedCode: null,
    policyError: null,
    labRun: null,
    justCompleted: null,
    experiment: NO_EXPERIMENT,
    quizAttempt: NEW_ATTEMPT,
    events: [],
    watchPick: [],
  }
}

/** Inside: a step of a view (of the view open now when `view` is left out), both kept within what the topic has. */
function insideAt(s: AppState, step: number, view?: number): Partial<AppState> {
  const views = getLesson(s.lessonId)?.inside ?? []
  const now = insideNow(s)
  const v = within(view ?? now.view, views.length)
  const last = Math.max(0, (views[v]?.steps.length ?? 1) - 1)
  const at = within(step, last + 1)
  // Playing stops at the end, and when the learner picks another view.
  return { inside: { view: v, step: at, playing: now.playing && v === now.view && at < last } }
}

/**
 * An example (or the real system) at the step an address names, counted from 1; with no step named, or one it
 * does not have, at its overview. When it is there already it is left exactly as it is.
 */
function atNamed(walk: WalkState, step: number | undefined, steps: number): WalkState {
  if (step && step <= steps) return !walk.overview && walk.step === step - 1 ? walk : atWalkStep(walk, step - 1)
  return walk.overview ? walk : atOverview(walk)
}

/**
 * A move within what the stage plays now (its ideas, an example or the real system): `to` says where from where
 * it is. The other two keep their places, and nothing happens while the stage plays none of them or the topic
 * is not on screen.
 */
function moveWalk(s: AppState, to: (walk: WalkState, walkthrough: Walkthrough) => WalkState): AppState | Partial<AppState> {
  const walkthrough = walkthroughNow(s)
  if (!walkthrough || !onScreen(s)) return s
  const played = playedNow(s)
  const walk = to(walkNow(s), walkthrough)
  return walk === s.walks[played] ? s : { walks: { ...s.walks, [played]: walk } }
}


/**
 * The whole state after going to an address (see `navigate`). Every change the move needs is made here, on a
 * copy, so the store is written once: nobody ever sees a place half way between two addresses.
 *
 * The address names a place as far as it goes, and what it does not name stays where the learner left it:
 * "/learn/topic/dns/examples" is the examples as they were, ".../examples/moving-servers" is the overview of that example
 * and ".../examples/moving-servers/3" its third step. What it names that does not exist is left out the same way.
 */
function arrive(s: AppState, route: Route, options: NavigateOptions): AppState {
  let next: AppState = { ...s, previewAddress: undefined, landing: false, outline: false, quiet: s.quiet + (options.replace ? 1 : 0) }
  const change = (part: Partial<AppState>) => {
    next = { ...next, ...part }
  }
  const lesson = getLesson(route.lessonId ?? null)
  // No topic, or one that does not exist: the home page. The topic that was open stays as it was, paused.
  if (!lesson) {
    change({ home: true, realm: route.realm ?? 'design', ...still(s) })
    return next
  }
  // Another topic starts from scratch. The one that is open is found as it was left.
  const fresh = s.lessonId !== lesson.meta.id
  if (fresh) change(freshTopic(s, lesson.meta.id))
  else change({ home: false })
  const path = stepOf(lesson, route.path ?? (route.list ? 'learn' : 'watch'))
  if (fresh || s.outline || pathNow(next) !== path) change(atStep(next, lesson, path))
  if (route.list && path !== 'quiz') {
    change({ ...still(next), outline: true, fullStage: false, playing: false })
    return next
  }

  if (path === 'try' && route.practice) {
    const practice = route.practice
    const valid = practice.kind === 'experiment'
      ? Number.isInteger(practice.index) && practice.index >= 0 && practice.index < tryList(lesson.content).length && !lesson.missions.length
      : practice.kind === 'challenge'
        ? lesson.missions.some(m => m.id === practice.id)
        : practice.kind === 'sandbox' || Boolean(getLab(lesson.meta.id))
    if (valid) {
      const step = practice.kind === 'lab' ? 'build' : 'explore'
      const keepMission = practice.kind === 'lab' || (practice.kind === 'challenge' && next.activeMission === practice.id)
      change({
        practice: practice.kind === 'lab' ? (next.practice?.kind === 'challenge' ? next.practice : undefined) : practice,
        playing: false,
        step,
        tryStep: step,
        ...(!keepMission && { activeMission: null, mission: null }),
        experiment: { ...next.experiment, picked: practice.kind === 'experiment' ? practice.index : null, sandbox: practice.kind === 'sandbox', held: 0, at: -1 },
      })
    }
  } else if (path === 'inside') {
    const views = lesson.inside ?? []
    const view = views.findIndex((v) => v.id === route.example)
    if (view >= 0) {
      // A step of that view. With none named: where it was left, or its first step when it is another view.
      const now = insideNow(next)
      const step = route.step && route.step <= views[view].steps.length ? route.step - 1 : view === now.view ? now.step : 0
      if (view !== now.view || step !== now.step) change(insideAt(next, step, view))
    }
    if (options.code !== undefined) change({ insideCode: options.code })
  } else if (path === 'learn' && next.step === 'idea') {
    // Open a named idea at its first scene without starting playback.
    const idea = ideasOf(lesson).findIndex((i) => i.id === route.example)
    if (idea >= 0 && idea !== walkNow(next).example) change({ walks: { ...next.walks, learn: { ...WALK_START, example: idea, overview: false } }, autoFocus: true })
  } else if (path === 'watch') {
    // An example: its overview, or the step that is named. The one the learner is in is not started again.
    const example = route.example ? lesson.walkthroughs.findIndex((w) => w.id === route.example) : -1
    if (example >= 0) {
      const was = walkNow(next)
      const walk = atNamed(example === was.example ? was : { ...WALK_START, example }, route.step, lesson.walkthroughs[example].steps.length)
      if (walk !== next.walks.watch) change({ walks: { ...next.walks, watch: walk }, autoFocus: example === was.example ? next.autoFocus : true })
    }
  } else if (path === 'real' && next.mode === 'walkthrough') {
    // The real system's animation: the step that is named, or with none its introduction.
    const walk = atNamed(walkNow(next), route.step, lesson.real?.walk?.steps.length ?? 0)
    if (walk !== next.walks.real) change({ walks: { ...next.walks, real: walk } })
  }
  return next
}

// ── what follows from a move, in the same write ───────────────────────────────────────────────────────────

/**
 * The progress, with what is on screen now noted in it once it has been seen to its end: an idea's scene, an
 * example or the real system played to their end, a look inside at its last step. The same object when there is
 * nothing new to note.
 */
function seen(s: AppState): Progress {
  const lesson = getLesson(s.lessonId)
  if (!lesson || !onScreen(s) || s.outline) return s.progress
  const id = lesson.meta.id
  const p = s.progress[id] ?? emptyProgress()
  const add = (field: 'ideas' | 'examples' | 'views', items: (string | undefined)[]) => {
    const fresh = items.filter((item): item is string => item !== undefined && !p[field].includes(item))
    return fresh.length ? updateLesson(s.progress, id, (q) => ({ ...q, [field]: [...q[field], ...fresh] })) : s.progress
  }
  const path = pathNow(s)
  if (path === 'inside') {
    const at = insideNow(s)
    const view = lesson.inside?.[at.view]
    return view && at.step >= view.steps.length - 1 ? add('views', [view.id]) : s.progress
  }
  // A topic whose ideas have no scenes shows them all as text, at once.
  if (path === 'learn' && s.mode === 'playground') return add('ideas', ideasOf(lesson).map((idea) => idea.id))
  // A real system with nothing to play is seen by being on screen.
  if (path === 'real' && s.mode === 'playground') return p.real ? s.progress : updateLesson(s.progress, id, (q) => ({ ...q, real: true }))
  const walkthrough = walkthroughNow(s)
  const walk = walkNow(s)
  if (!walkthrough || !atEnd(walkthrough, walk)) return s.progress
  if (s.step === 'idea') return add('ideas', [ideasOf(lesson)[walk.example]?.id])
  if (path === 'watch') return add('examples', [lesson.walkthroughs[walk.example]?.id])
  if (path === 'real') return p.real ? s.progress : updateLesson(s.progress, id, (q) => ({ ...q, real: true }))
  return s.progress
}

let nextToast = 1

/**
 * What a change of the progress or of the game is worth: the points it gains go on today's tally (for the daily
 * goal and the streak) and are announced, with any level, goal, streak or badge they bring. Nothing when there is
 * nothing to announce.
 */
function scored(s: AppState, progress: Progress, game: GameState): Pick<AppState, 'game' | 'toasts'> | undefined {
  const today = new Date()
  const points = pointsNow(s.progress, s.game)
  const now = pointsNow(progress, game)
  const toasts: Toast[] = []
  if (now > points) {
    const key = dayKey(today)
    const had = game.days[key] ?? 0
    const streak = streakOf(game.days, today)
    game = { ...game, days: { ...game.days, [key]: had + now - points } }
    toasts.push({ id: nextToast++, kind: 'points', title: `+${now - points} points` })
    const level = levelOf(now)
    if (level.level > levelOf(points).level) toasts.push({ id: nextToast++, kind: 'level', title: `Level ${level.level}`, text: level.title })
    if (had < DAILY_GOAL && had + now - points >= DAILY_GOAL) toasts.push({ id: nextToast++, kind: 'goal', title: 'Daily goal reached', text: `${DAILY_GOAL} points today` })
    const longer = streakOf(game.days, today)
    if (longer > streak && longer > 1) toasts.push({ id: nextToast++, kind: 'streak', title: `${longer} days in a row`, text: 'Your streak grows' })
  }
  const earned = new Set(player(s.progress, s.game, today).badges.filter((b) => b.earned).map((b) => b.id))
  for (const b of player(progress, game, today).badges) if (b.earned && !earned.has(b.id)) toasts.push({ id: nextToast++, kind: 'badge', title: b.name, text: b.how })
  return toasts.length ? { game, toasts: [...s.toasts, ...toasts].slice(-5) } : undefined
}

/** The fields that say what is on screen in a topic. */
const SCREEN_FIELDS = ['landing', 'home', 'lessonId', 'mode', 'step', 'walks', 'inside', 'outline'] as const

/**
 * Every write of the store's actions passes through here, so what follows from it is part of the same write: what
 * the learner now has on screen to its end is noted in the progress, and what the progress or the game gains is
 * counted and announced. A move stays one change for whoever watches the store, and nothing waits for a view to
 * be drawn to notice it.
 */
function settle(s: AppState, part: AppState | Partial<AppState>): AppState | Partial<AppState> {
  if (part === s) return s
  let next = part
  if (SCREEN_FIELDS.some((field) => field in part)) {
    const progress = seen({ ...s, ...part })
    if (progress !== (part.progress ?? s.progress)) next = { ...next, progress }
  }
  const progress = next.progress ?? s.progress
  const game = next.game ?? s.game
  if (progress !== s.progress || game !== s.game) next = { ...next, ...scored(s, progress, game) }
  return next
}

type Change = AppState | Partial<AppState> | ((s: AppState) => AppState | Partial<AppState>)

/** The store's actions write through `settle`. (A write from outside the actions, `useAppStore.setState`, does not.) */
const settling =
  (init: StateCreator<AppState>): StateCreator<AppState> =>
  (write, get, api) =>
    init(((change: Change) => write((s) => settle(s, typeof change === 'function' ? change(s) : change))) as typeof write, get, api)

/** The live system set up as a thing to try asks: controls moved, parts taken down or brought back, and running. */
function setUp(s: AppState, steps: SolveStep[]): Pick<AppState, 'params' | 'failedNodes' | 'playing'> {
  let params = s.params
  let failed = s.failedNodes
  for (const step of steps) {
    if ('set' in step) params = { ...params, ...step.set }
    else if ('fail' in step) failed = [...new Set([...failed, ...step.fail])]
    else if ('recover' in step) failed = failed.filter((id) => !step.recover.includes(id))
  }
  return { params, failedNodes: failed, playing: true }
}

/**
 * A thing to try done: noted with the prediction made for it (right or wrong), its guess scored, and a cheer on the
 * stage. Nothing when it was done already.
 */
function tryDone(s: AppState, id: string, index: number, total: number): Partial<AppState> | undefined {
  const tried = s.progress[id]?.experiments ?? []
  if (tried.includes(index)) return undefined
  const guess = getLesson(id)?.guesses?.[index]
  const picked = s.guesses[`${id}:${index}`]
  // A guess that was made keeps the streak going or ends it. No guess leaves it alone.
  const streak = guess && picked !== undefined ? (picked === guess.answer ? s.streak + 1 : 0) : s.streak
  const done = tried.length + 1
  return {
    progress: updateLesson(s.progress, id, (p) => ({
      ...p,
      experiments: [...p.experiments, index],
      predictions: guess && picked !== undefined ? { ...p.predictions, [index]: picked } : p.predictions,
    })),
    streak,
    game: streak > s.game.bestGuessRun ? { ...s.game, bestGuessRun: streak } : s.game,
    cheer: { id: (s.cheer?.id ?? 0) + 1, text: done >= total ? `All ${total} done` : `${done} of ${total} done`, all: done >= total },
  }
}

export const useAppStore = create<AppState>()(settling((set, get) => ({
  home: true,
  realm: 'design',
  // Whether a visit starts on the landing page is decided with its address, before the first render (lib/address.ts).
  landing: false,
  quiet: 0,
  lastVisit: loadPrefs().last,
  level: loadPrefs().level,
  outline: false,
  lessonId: null,
  loadingLesson: null,
  lessonLoadError: null,
  step: 'learn',
  fullStage: false,
  theme: initialTheme(),
  autoFocus: true,
  selectedNodeId: null,
  folds: {},

  mode: 'playground',
  stageView: '3d',
  walks: { learn: WALK_START, watch: WALK_START, real: WALK_START },
  inside: { view: 0, step: 0, playing: false },
  tryStep: 'explore',
  insideCode: false,

  playing: true,
  speed: 1,
  params: {},
  failedNodes: [],
  activeMission: null,
  simEpoch: 0,
  events: [],
  watchPick: [],

  ...freshOutputs(),
  terminal: [],

  code: '',
  deployedCode: null,
  policyError: null,
  labRun: null,
  labBusy: false,

  progress: extensions().progress.load(),
  justCompleted: null,
  guesses: {},
  experiment: NO_EXPERIMENT,
  quizAttempt: NEW_ATTEMPT,
  streak: 0,
  cheer: null,
  game: loadGame(),
  toasts: [],
  boss: false,
  spot: [],

  navigate: (route, options = {}) => {
    const version = ++navigationVersion
    if (route.home) useHomeView.getState().set(route.home)
    dropWaitingMove()
    if (get().landing) savePrefs({ entered: true })
    const commit = () => {
      if (version !== navigationVersion) return
      set((s) => ({ ...arrive(s, route, options), loadingLesson: null, lessonLoadError: null }))
    }
    if (route.lessonId && getLesson(route.lessonId) && !isLessonLoaded(route.lessonId)) {
      set({ loadingLesson: route.lessonId, lessonLoadError: null })
      return loadLesson(route.lessonId).then(commit, (error: unknown) => {
        if (version !== navigationVersion) return
        set({ loadingLesson: null, lessonLoadError: { message: error instanceof Error ? error.message : 'Could not load this lesson.', route, options } })
      })
    }
    commit()
  },
  reviewQuiz: (lessonId, at) => {
    if (!isLessonLoaded(lessonId)) {
      const move = get().navigate({ lessonId, path: 'quiz' })
      if (move) void move.then(() => {
        if (get().lessonId === lessonId && !get().loadingLesson && !get().lessonLoadError) get().reviewQuiz(lessonId, at)
      })
      return
    }
    ++navigationVersion
    dropWaitingMove()
    set((s) => ({ ...arrive(s, { lessonId, path: 'quiz' }, {}), loadingLesson: null, lessonLoadError: null, quizAttempt: { at, tries: {}, scored: true, review: true } }))
  },
  setLanding: (landing) => {
    dropWaitingMove()
    if (!landing) savePrefs({ entered: true })
    // Under the landing page the topic stops where it is, as it does under the home page.
    set((s) => (landing ? { landing, ...still(s) } : { landing }))
  },
  enterWorld: () => {
    dropWaitingMove()
    savePrefs({ entered: true })
    set((s) => ({ landing: false, home: true, ...still(s) }))
  },
  setLevel: (level) => {
    savePrefs({ level })
    set({ level })
  },
  openSandbox: () =>
    set((s) => {
      const moved = pathNow(s) === 'try' && !s.outline ? {} : toPath(s, 'try')
      if (moved === s) return s
      const experiment = moved.experiment ?? s.experiment
      return { ...moved, playing: false, activeMission: null, mission: null, practice: { kind: 'sandbox' }, experiment: { ...experiment, sandbox: true, picked: null } }
    }),
  setWatchPick: (keys) => set((s) => (s.watchPick.join() === keys.slice(0, 2).join() ? s : { watchPick: keys.slice(0, 2) })),
  setPreset: (key, value, name) =>
    set((s) => ({ ...acted(s), params: { ...s.params, [key]: value }, events: logged(s, { kind: 'preset', key, from: s.params[key], to: value, text: `${controlLabel(s, key)}: ${name}` }) })),
  restoreAll: () =>
    set((s) => (s.failedNodes.length ? { ...acted(s), failedNodes: [], events: logged(s, { kind: 'restore', text: 'Put it all back' }) } : s)),
  applySetup: (steps, playing = true) => set((s) => ({ ...setUp(s, steps), playing })),
  goPath: (to) => {
    dropWaitingMove()
    set((s) => toPath(s, to))
  },
  insideGoto: (step, view) => set((s) => insideAt(s, step, view)),
  setInsideCode: (insideCode) => set({ insideCode }),
  toggleFold: (id) => set((s) => ({ folds: { ...s.folds, [id]: !s.folds[id] } })),
  pickExperiment: (index) =>
    set((s) => {
      const lesson = getLesson(s.lessonId)
      const open = lesson && index >= 0 && index < tryList(lesson.content).length && !s.progress[lesson.meta.id]?.experiments.includes(index)
      return open && (s.experiment.picked !== index || s.experiment.sandbox) ? { practice: undefined, experiment: { ...s.experiment, picked: index, sandbox: false } } : s
    }),
  setGuess: (id, index, option) => set((s) => ({ guesses: { ...s.guesses, [`${id}:${index}`]: option } })),
  setUpExperiment: (index) => {
    const lesson = getLesson(get().lessonId)
    const steps = lesson?.tries?.[index]
    if (!steps) return
    const reset = resetIsTask(lesson.experiments?.[index]?.do)
    // Apply the experiment and any reset in the same write so its first readings start from the right state.
    set((s) => {
      const baseline = reset ? { ...s, params: controlDefaults(lesson.scene.sim), failedNodes: [] } : s
      return {
        ...setUp(baseline, steps),
        ...(reset ? {
          simEpoch: s.simEpoch + 1,
          ...freshOutputs(),
          events: logged({ ...s, simTime: 0 }, { kind: 'reset', text: 'Reset' }),
        } : {}),
        experiment: { ...s.experiment, picked: index, sandbox: false, moved: s.experiment.moved.includes(index) ? s.experiment.moved : [...s.experiment.moved, index] },
      }
    })
    if (steps.some((step) => 'spike' in step)) simBridge.current?.spike()
  },
  skipGuess: (index) => set((s) => (s.experiment.skipped.includes(index) ? s : { experiment: { ...s.experiment, skipped: [...s.experiment.skipped, index] } })),
  watchExperiment: (seconds, afresh = false) =>
    set((s) => {
      const lesson = getLesson(s.lessonId)
      const at = experimentNow(s)
      const was = s.experiment
      const setup = lesson?.tries?.[at]
      const guess = lesson?.guesses?.[at]
      // The guess comes first: the watching starts once it is made or skipped, and once the learner made the move.
      const ready = (!guess || s.guesses[`${s.lessonId}:${at}`] !== undefined || was.skipped.includes(at)) && was.moved.includes(at)
      const met = Boolean(lesson && setup && ready && onScreen(s) && s.step === 'explore' && s.playing && setupMatches(setup, s.params, s.failedNodes))
      // `seconds` is the live system's own time, the seconds it has run at its speed (runTopic reads its clock).
      const held = met ? (was.at === at && !afresh ? was.held : 0) + seconds : 0
      // Long enough to see the effect: the experiment's own wait (experiments.json).
      if (!lesson || held < experimentWait(lesson, at)) return held === was.held && at === was.at ? s : { experiment: { ...was, at, held } }
      // Watched for long enough: it ticks itself, and the next one that is not done becomes the goal.
      return { ...tryDone(s, lesson.meta.id, at, tryList(lesson.content).length), playing: false, experiment: { ...was, picked: null, at: -1, held: 0 } }
    }),
  dismissCheer: () => set({ cheer: null }),
  setSound: (sound) => set((s) => ({ game: { ...s.game, sound } })),
  setBoss: (boss) => set({ boss }),
  finishBoss: (right) =>
    set((s) => {
      const best = s.game.boss.course ?? 0
      if (right <= best) return s
      // Only what beats the best round so far earns points, so a round cannot be played over and over for them.
      return { game: { ...s.game, boss: { ...s.game.boss, course: right }, bonus: s.game.bonus + bossPoints(right) - bossPoints(best) } }
    }),
  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
  setSpot: (spot) => set((s) => (s.spot.join() === spot.join() ? s : { spot })),
  setStageView: (stageView) => set({ stageView }),
  walkExample: (example) => set((s) => ({ walks: { ...s.walks, watch: { ...WALK_START, example: within(example, getLesson(s.lessonId)?.walkthroughs.length ?? 0) } }, autoFocus: true })),
  ideaExplained: (lessonId, ideaId) =>
    set((s) => {
      const p = s.progress[lessonId] ?? emptyProgress()
      return p.ideas.includes(ideaId) ? s : { progress: updateLesson(s.progress, lessonId, (q) => ({ ...q, ideas: [...q.ideas, ideaId] })) }
    }),
  ideaGoto: (idea) =>
    set((s) => {
      const lesson = getLesson(s.lessonId)
      const learn = { ...WALK_START, example: within(idea, lesson ? ideasOf(lesson).length : 0), overview: false }
      return { walks: { ...s.walks, learn }, autoFocus: true }
    }),
  walkGoto: (step) => set((s) => moveWalk(s, (walk, walkthrough) => atWalkStep(walk, within(step, walkthrough.steps.length)))),
  walkReplay: (step, index) =>
    set((s) =>
      moveWalk(s, (walk, walkthrough) => {
        const at = within(step, walkthrough.steps.length)
        const packets = walkthrough.steps[at]?.packets?.length ?? 0
        return { ...walk, overview: false, step: at, sent: within(index, packets), moving: packets > 0, playing: false }
      }),
    ),
  walkOverview: () => set((s) => moveWalk(s, atOverview)),
  walkNext: () => set((s) => moveWalk(s, nextOf)),
  walkArrived: () => set((s) => moveWalk(s, (walk) => (walk.moving ? { ...walk, sent: walk.sent + 1, moving: false } : walk))),
  walkBack: () =>
    set((s) =>
      moveWalk(s, (walk) => {
        if (walk.overview) return walk
        if (walk.step === 0 && walk.sent === 0 && !walk.moving) return { ...walk, overview: true, playing: false }
        if (walk.sent > 0 || walk.moving) return { ...walk, sent: 0, moving: false, playing: false }
        return { ...walk, step: Math.max(0, walk.step - 1), sent: 0, playing: false }
      }),
    ),
  walkRestart: () => set((s) => moveWalk(s, (walk) => ({ ...WALK_START, example: walk.example }))),

  // Only while Play is on screen, and the code lab only in a topic that has one.
  setStep: (step) => set((s) => (pathNow(s) === 'try' && (step === 'explore' || getLab(s.lessonId)) ? { step, tryStep: step } : s)),
  setFullStage: (fullStage) => set({ fullStage }),
  setAutoFocus: (autoFocus) => set({ autoFocus }),
  setTheme: (theme) => {
    applyTheme(theme)
    set({ theme })
  },

  selectNode: (id) => set({ selectedNodeId: id }),

  toggleFailed: (id) =>
    set((s) => {
      const down = s.failedNodes.includes(id)
      return {
        ...acted(s),
        failedNodes: down ? s.failedNodes.filter((n) => n !== id) : [...s.failedNodes, id],
        events: logged(s, { kind: down ? 'restore' : 'fail', key: id, text: `${down ? 'Brought back' : 'Failed'} ${partLabel(s, id)}` }),
      }
    }),

  setParam: (key, value) =>
    set((s) =>
      s.params[key] === value
        ? s
        : { ...acted(s), params: { ...s.params, [key]: value }, events: logged(s, { kind: 'set', key, from: s.params[key], to: value, text: `${controlLabel(s, key)} ${shown(s.params[key])} to ${shown(value)}` }) },
    ),
  setPlaying: (playing) => set({ playing }),
  setSpeed: (speed) => set({ speed }),

  resetSim: () => {
    const { activeMission, lessonId } = get()
    if (activeMission) return get().startMission(activeMission) // back to the mission's starting situation
    set((s) => ({
      ...acted(s),
      params: controlDefaults(getLesson(lessonId)?.scene.sim),
      failedNodes: [],
      playing: true,
      simEpoch: s.simEpoch + 1,
      ...freshOutputs(),
      events: [...s.events, { t: 0, kind: 'reset' as const, text: 'Reset' }].slice(-EVENTS),
    }))
  },

  startMission: (id) => {
    const lesson = getLesson(get().lessonId)
    const mission = lesson?.missions.find((m) => m.id === id)
    if (!lesson || !mission) return
    set((s) => ({
      activeMission: id,
      params: { ...controlDefaults(lesson.scene.sim), ...mission.setup?.params },
      failedNodes: mission.setup?.failed ?? [],
      playing: true,
      simEpoch: s.simEpoch + 1,
      ...freshOutputs(),
      justCompleted: null,
    }))
  },

  stopMission: () => set({ activeMission: null, mission: null }),
  dismissCelebration: () => set({ justCompleted: null }),

  applyUi: (ui) =>
    set((s) => {
      const next: Partial<AppState> = {
        stats: ui.stats,
        loads: ui.loads,
        mission: ui.mission,
        simTime: ui.time,
      }
      if (JSON.stringify(ui.cut) !== JSON.stringify(s.cut)) next.cut = ui.cut
      if (ui.config) next.config = ui.config

      if (ui.logs.length) {
        const logs = { ...s.logs }
        for (const line of ui.logs) logs[line.node] = [...(logs[line.node] ?? []), line].slice(-LOG_LINES_PER_PART)
        next.logs = logs
      }
      if (ui.terminal.length) next.terminal = [...s.terminal, ...ui.terminal].slice(-TERMINAL_LINES)

      if (ui.time - s.historyAt >= HISTORY_EVERY || ui.time < s.historyAt) {
        const history = { ...s.history }
        for (const stat of ui.stats) {
          const n = statNumber(stat)
          const key = statKey(stat)
          if (n !== undefined) history[key] = [...(history[key] ?? []), n].slice(-HISTORY_POINTS)
        }
        next.history = history
        next.historyAt = ui.time
        const crossed = crossings(s, history)
        if (crossed.length) next.events = [...s.events, ...crossed.map((text) => ({ t: ui.time, kind: 'cross' as const, text }))].slice(-EVENTS)
      }

      if (ui.policyError && s.deployedCode !== null) {
        next.policyError = ui.policyError
        next.deployedCode = null
      }

      const lessonId = s.lessonId
      if (ui.mission?.done && lessonId && !s.progress[lessonId]?.missions.includes(ui.mission.id)) {
        const id = ui.mission.id
        next.progress = updateLesson(s.progress, lessonId, (p) => ({ ...p, missions: [...p.missions, id] }))
        next.justCompleted = id
      }
      return next
    }),

  clearTerminal: () => set({ terminal: [] }),
  printTerminal: (lines) => set((s) => ({ terminal: [...s.terminal, ...lines].slice(-TERMINAL_LINES) })),
  setSimError: (simError) => set({ simError }),

  setCode: (code) => {
    const { lessonId } = get()
    if (lessonId) saveCode(lessonId, code)
    set({ code })
  },

  resetCode: () => {
    const { lessonId } = get()
    if (!lessonId) return
    clearCode(lessonId)
    set({ code: getLab(lessonId)?.starter ?? '', labRun: null, deployedCode: null, policyError: null })
  },

  deploy: () => set((s) => ({ deployedCode: s.code, policyError: null })),
  undeploy: () => set({ deployedCode: null, policyError: null }),
  policyResult: (ok, error) => {
    if (!ok) set({ deployedCode: null, policyError: error ?? 'Your code could not be started.' })
  },

  completeRecoveryLab: () => set((s) => s.lessonId !== RECOVERY_LESSON || s.progress[RECOVERY_LESSON]?.recoveryVerified ? s : {
    progress: updateLesson(s.progress, RECOVERY_LESSON, (p) => ({ ...p, recoveryVerified: true })),
  }),

  runTests: async () => {
    const { lessonId, code, labBusy } = get()
    if (!lessonId || labBusy) return
    set({ labBusy: true })
    const labRun = await runLab(lessonId, code)
    if (get().lessonId !== lessonId) return set({ labBusy: false }) // the learner moved on
    const passedAll = labRun.ok && labRun.total > 0 && labRun.passed === labRun.total
    set((s) => ({
      labRun,
      labBusy: false,
      progress:
        passedAll && !s.progress[lessonId]?.lab ? updateLesson(s.progress, lessonId, (p) => ({ ...p, lab: true })) : s.progress,
    }))
  },

  quizPick: (option) =>
    set((s) => {
      const { at, tries } = s.quizAttempt
      const q = getLesson(s.lessonId)?.quiz[at]
      const tried = tries[at] ?? []
      if (!q || option < 0 || option >= q.options.length || tried.includes(option) || tried.includes(q.answer)) return s
      return { quizAttempt: { ...s.quizAttempt, tries: { ...tries, [at]: [...tried, option] } } }
    }),
  quizGo: (to) =>
    set((s) => {
      const lesson = getLesson(s.lessonId)
      const { at, tries } = s.quizAttempt
      if (!lesson || to < 0 || to === at || to > at + 1) return s
      if (to < at) return { quizAttempt: { ...s.quizAttempt, at: to } }
      const q = lesson.quiz[at]
      if (!q || !(tries[at] ?? []).includes(q.answer)) return s
      const attempt: QuizAttempt = { ...s.quizAttempt, at: to }
      if (to < lesson.quiz.length || attempt.scored) return { quizAttempt: attempt }
      // The last question answered: the attempt is finished and scored. Only the first pick of each question counts.
      const last = lesson.quiz.map((question, i) => tries[i]?.[0] === question.answer)
      const right = last.filter(Boolean).length
      const counts = quizCounts(lesson.quiz, tries, attempt.retry ?? {})
      return {
        quizAttempt: { ...attempt, scored: true },
        progress: updateLesson(s.progress, lesson.meta.id, (p) => ({
          ...p,
          quiz: {
            attempts: (p.quiz?.attempts ?? 0) + 1,
            best: Math.max(p.quiz?.best ?? 0, right),
            passed: Boolean(p.quiz?.passed) || counts,
            last,
          },
        })),
      }
    }),
  quizRetry: (question, option) =>
    set((s) => {
      const lesson = getLesson(s.lessonId)
      const q = lesson?.quiz[question]
      const retry = s.quizAttempt.retry ?? {}
      const tried = retry[question] ?? []
      if (!lesson || !q || option < 0 || option >= q.options.length || tried.includes(option) || tried.includes(q.answer) || tried.length >= 2) return s
      const next = { ...retry, [question]: [...tried, option] }
      const quizAttempt: QuizAttempt = { ...s.quizAttempt, retry: next }
      const p = s.progress[lesson.meta.id]
      if (!s.quizAttempt.scored || s.quizAttempt.review || p?.quiz?.passed || !quizCounts(lesson.quiz, s.quizAttempt.tries, next)) return { quizAttempt }
      return { quizAttempt, progress: updateLesson(s.progress, lesson.meta.id, (lp) => ({ ...lp, quiz: { ...(lp.quiz ?? { attempts: 1, best: null, last: [] }), passed: true } })) }
    }),
  quizAgain: () => set({ quizAttempt: NEW_ATTEMPT }),
})))

/** What the simulation needs from the store on every step. Stable identity while nothing changed. */
let lastInput: { key: unknown[]; input: EngineInput } | null = null
/**
 * People drawn in place of a client's laptop (see crowdSize): only in the live system of a topic, never in an
 * example, a real company's scene or on the roadmap.
 */
export const crowdFor = (node: SceneNode) => (s: AppState) =>
  s.home || s.mode !== 'playground' ? 0 : crowdSize(getLesson(s.lessonId)?.scene.sim, s.params, node)

/**
 * Parts of the live system that are in trouble right now: one of their own numbers is bad. As one string
 * ("web,db"), so whoever reads it is redrawn only when the list changes. Their labels glow and a ring
 * pulses under them, so an overload is seen where it happens.
 */
export const hotParts = (s: AppState) =>
  !showsNumbers(s) ? '' : [...new Set(s.stats.filter((stat) => stat.node && stat.tone === 'bad').map((stat) => stat.node))].join(',')

const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

export function engineInput(): EngineInput {
  const s = useAppStore.getState()
  const still = reducedMotion()
  const key = [s.params, s.failedNodes, s.activeMission, s.lessonId, still]
  if (lastInput && lastInput.key.every((k, i) => k === key[i])) return lastInput.input
  const hold = getLesson(s.lessonId)?.missions.find((m) => m.id === s.activeMission)?.hold ?? DEFAULT_HOLD
  const input: EngineInput = {
    params: s.params,
    failed: s.failedNodes,
    mission: s.activeMission ? { id: s.activeMission, hold } : null,
    ...(still ? { still } : {}),
  }
  lastInput = { key, input }
  return input
}

// In development, expose the store for debugging from the browser console: __store.getState()
if (import.meta.env.DEV) Object.assign(globalThis, { __store: useAppStore })

// ── the game's sounds and saving ───────────────────────────────────────────────────────────────────────
// The points, the day's tally and the notes are worked out in the write that earns them (`scored`). Here the game
// is saved when it changes, and new notes are heard: one sound for the lot, the grandest of them.
{
  setSoundOn(useAppStore.getState().game.sound)
  useAppStore.subscribe((s, before) => {
    if (s.game.sound !== before.game.sound) setSoundOn(s.game.sound)
    if (s.game !== before.game) saveGame(s.game)
    if (s.toasts === before.toasts) return
    const added = s.toasts.filter((t) => !before.toasts.includes(t))
    if (added.length) play(added.some((t) => t.kind === 'level') ? 'level' : added.some((t) => t.kind === 'badge') ? 'badge' : 'points')
  })
}
