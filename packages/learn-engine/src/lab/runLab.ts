import { stageHost } from '../host'
import type { LabRun } from './types'

const TIMEOUT_MS = 4000

/**
 * Run a lab's tests against the learner's code in a throwaway Web Worker.
 * If the code never finishes (an infinite loop), the worker is killed and
 * the run is reported as timed out; the page itself never freezes.
 */
export function runLab(lessonId: string, code: string): Promise<LabRun> {
  return new Promise((resolve) => {
    const worker = stageHost().labWorker()
    const fail = (error: string): LabRun => ({ ok: false, error, results: [], passed: 0, total: 0, logs: [], ms: TIMEOUT_MS })
    const timer = setTimeout(() => {
      worker.terminate()
      resolve(fail('Your code ran for more than 4 seconds and was stopped. Is there a loop that never ends?'))
    }, TIMEOUT_MS)
    worker.onmessage = (e: MessageEvent<LabRun>) => {
      clearTimeout(timer)
      worker.terminate()
      resolve(e.data)
    }
    worker.onerror = (e) => {
      clearTimeout(timer)
      worker.terminate()
      resolve(fail(`The test runner crashed: ${e.message}`))
    }
    worker.postMessage({ lessonId, code })
  })
}
