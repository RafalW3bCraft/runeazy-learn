/// <reference lib="webworker" />
import { labs } from '../labs'
import { runTests } from '@runeazy/learn-engine/lab/runTests'
import type { LabRun } from '@runeazy/learn-engine/lab/types'

/** Short-lived worker: runs one lab's tests against the learner's code, replies, and is discarded. */
self.onmessage = (e: MessageEvent<{ lessonId: string; code: string }>) => {
  const lab = labs[e.data.lessonId]
  const run: LabRun = lab
    ? runTests(lab, e.data.code)
    : { ok: false, error: 'This lesson has no lab.', results: [], passed: 0, total: 0, logs: [], ms: 0 }
  self.postMessage(run)
}
