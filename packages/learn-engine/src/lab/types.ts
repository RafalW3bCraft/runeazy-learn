/**
 * Code labs: the learner implements an algorithm in JavaScript, runs tests,
 * then deploys it into the live simulation.
 *
 * A lesson's lab lives in `packages/learn-content/src/lessons/NN-slug/lab.ts` and default-exports a `Lab`.
 */

/** Assertions handed to each test. A failed assertion's message is shown to the learner. */
export interface Assert {
  /** Strict equality (===), or same value for NaN. */
  equal(actual: unknown, expected: unknown, message?: string): void
  /** Deep structural equality for arrays, plain objects, Map, Set and primitives. */
  deepEqual(actual: unknown, expected: unknown, message?: string): void
  /** Truthy. */
  ok(value: unknown, message?: string): void
  /** |actual - expected| <= tolerance. */
  near(actual: number, expected: number, tolerance: number, message?: string): void
  /** `fn` must throw. */
  throws(fn: () => unknown, message?: string): void
}

export interface LabTest<API = any> {
  /** Heading the test is listed under, e.g. "Round robin". Tests keep their order. */
  group?: string
  /** Behaviour in plain words, e.g. "skips servers that are down". */
  name: string
  /** Each test gets a freshly evaluated copy of the learner's code. */
  run(api: API, t: Assert): void
}

export interface Lab<API = any, P = any> {
  title: string
  /** Markdown: the task, and the exact function / class signatures to implement. */
  brief: string
  /** Top-level names the learner's code must define (functions or classes). */
  exports: string[]
  /** Code the editor starts with. Must run, and must fail at least one test. */
  starter: string
  /** Reference answer. Must pass every test. */
  solution: string
  /** Shown one at a time when the learner asks. From a nudge to nearly the answer. */
  hints: string[]
  tests: LabTest<API>[]
  /**
   * Adapt the learner's code into the object the lesson's scenario reads from
   * `ctx.policy`. Called again on every simulation reset, so create fresh state here.
   * Throw an Error with a clear message if the code returns something unusable.
   */
  toPolicy(api: API): P
}

export interface TestResult {
  group?: string
  name: string
  pass: boolean
  /** Why it failed, e.g. `expected "server-b", got "server-a"`. */
  message?: string
}

export interface LabRun {
  /** False when the code could not be loaded at all (syntax error, missing export, timeout). */
  ok: boolean
  /** Load error, when `ok` is false. */
  error?: string
  results: TestResult[]
  passed: number
  total: number
  /** Lines the code printed with console.log / warn / error. */
  logs: string[]
  ms: number
}
