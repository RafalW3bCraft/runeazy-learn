import type { Params, SolveStep } from '../types'

/**
 * Is the live system in the state a thing to try asks for? Every control the setup moves is where the setup
 * puts it, every part it takes down is down, and every part it brings back is up. Controls the setup does not
 * mention may be anywhere. This is how a thing to try ticks itself: the learner does it, by hand or with
 * "Set it up for me", and the app sees that it was done.
 */
export function setupMatches(steps: SolveStep[], params: Params, failed: readonly string[]): boolean {
  for (const step of steps) {
    if ('set' in step) {
      for (const [key, value] of Object.entries(step.set)) if (params[key] !== value) return false
    } else if ('fail' in step) {
      if (!step.fail.every((id) => failed.includes(id))) return false
    } else if ('recover' in step) {
      if (step.recover.some((id) => failed.includes(id))) return false
    }
  }
  return true
}
