import type { Lab, LabRun, TestResult } from './types'
import { assert } from './assert'
import { createLogSink, describe, evaluate } from './evaluate'

/**
 * Load the learner's code and run every test of a lab against it.
 * Pure and synchronous: the lab worker and the unit tests both call this.
 */
export function runTests(lab: Lab, code: string): LabRun {
  const started = performance.now()
  const sink = createLogSink()
  const done = (partial: Pick<LabRun, 'ok' | 'error' | 'results'>): LabRun => ({
    ...partial,
    passed: partial.results.filter((r) => r.pass).length,
    total: lab.tests.length,
    logs: sink.lines(),
    ms: Math.round(performance.now() - started),
  })

  try {
    evaluate(code, lab.exports, sink.console)
  } catch (e) {
    return done({ ok: false, error: describe(e), results: [] })
  }

  const results: TestResult[] = lab.tests.map((test) => {
    try {
      // A fresh copy per test, so top-level state (a counter, a cache) can't leak between tests.
      test.run(evaluate(code, lab.exports, sink.console), assert)
      return { group: test.group, name: test.name, pass: true }
    } catch (e) {
      return { group: test.group, name: test.name, pass: false, message: describe(e) }
    }
  })
  return done({ ok: true, results })
}
