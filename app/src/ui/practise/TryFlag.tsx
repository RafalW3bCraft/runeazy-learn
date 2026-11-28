import { getLesson } from '@runeazy/learn-content/lessons'
import { trafficPresets } from '../../lib/controls'
import { useAppStore } from '../../store/useAppStore'
import { FlagLine } from '../frame/FlagLine'
import { useFlag } from '../screens/shared/flag'

/**
 * The flag line of Try it (DESIGN.md 8): "Live · 4 requests a second · Nothing is broken", the traffic named when a
 * preset other than where it starts is on ("Rush hour, 10 requests a second"), "Running your code" when the code lab's code
 * runs it, a failure (or the live system stopped by a lesson bug) in the failed ink.
 */
export function TryFlag() {
  const f = useFlag()
  const rps = useAppStore((s) => s.params.rps)
  const lesson = getLesson(useAppStore((s) => s.lessonId))
  const presets = trafficPresets(lesson?.scene.sim)
  const mine = useAppStore((s) => s.deployedCode !== null && !s.policyError)
  const stopped = useAppStore((s) => s.simError)
  const named = presets?.levels.find((l) => l.value === rps && l.value !== presets.control.default)
  const phrases = (named ? f.phrases.map((p, i) => (i === 1 ? `${named.name}, ${p}` : p)) : f.phrases).concat(mine ? ['Running your code'] : [])
  // A lesson bug that stopped the live system is said where its condition is said.
  return <FlagLine phrases={stopped ? phrases.filter((p) => p !== 'Nothing is broken') : phrases} failure={stopped ? `The live system stopped: ${stopped}` : f.failure} live={f.live && !stopped} />
}
