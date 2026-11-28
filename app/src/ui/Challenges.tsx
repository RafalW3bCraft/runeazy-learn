import { useState, type PropsWithChildren } from 'react'
import { ArrowRight, Check, CodeXml, Lightbulb, Play, RotateCcw, Square } from 'lucide-react'
import type { Lesson, Mission } from '@runeazy/learn-engine/types'
import { getLab } from '@runeazy/learn-content/lessons/labs'
import { cls } from '@runeazy/learn-engine/lib/cls'
import { mdInline } from '../lib/markdown'
import { useAppStore } from '../store/useAppStore'
import { Button, Chip } from './parts'

/** Stable "nothing done yet": a store selector must not create a new array on every call. */
const NONE: string[] = []

/** The challenge on screen: the one picked, else the one being played, else the first not done, else the last. */
export function missionOn(lesson: Lesson, picked: string | null, active: string | null, done: readonly string[]): Mission | undefined {
  const ms = lesson.missions
  return ms.find((m) => m.id === picked) ?? ms.find((m) => m.id === active) ?? ms.find((m) => !done.includes(m.id)) ?? ms[ms.length - 1]
}

/**
 * A topic's challenges in the margin (DESIGN.md 4: Try it, before the Sandbox in the pips, 18). The challenge: its
 * situation, its goal (checked by the live system itself), how close it is, a hint on request and, once done, why the
 * fix works. Start sets the live system up; the goal must then hold. Under it, the code lab's door when the topic has
 * one. The margin head (its pips) and the title block's Next are the screen's.
 */
export function Challenges({ lesson, mission, children }: PropsWithChildren<{ lesson: Lesson; mission: Mission }>) {
  const done = useAppStore((s) => s.progress[lesson.meta.id]?.missions ?? NONE)
  const active = useAppStore((s) => s.activeMission)
  const labDone = useAppStore((s) => Boolean(s.progress[lesson.meta.id]?.lab))
  const start = useAppStore((s) => s.startMission)
  const stop = useAppStore((s) => s.stopMission)
  const setStep = useAppStore((s) => s.setStep)
  const [hint, setHint] = useState<string | null>(null)
  const lab = getLab(lesson.meta.id)
  const isDone = done.includes(mission.id)
  const playing = active === mission.id
  return (
    <div className="m-body is-try">
      <h1 className="lesson-heading">{mission.title}</h1>
      {children}
      <p className="ch-story">{mission.story}</p>
      <div className={cls('ch-goal', isDone && 'is-done')}>
        <span className="p-h">
          Goal
          {isDone && (
            <Chip kind="answer">
              <Check className="ic is-s" aria-hidden />
              Done
            </Chip>
          )}
        </span>
        <p dangerouslySetInnerHTML={{ __html: mdInline(mission.goal) }} />
        {playing && <MissionProgress hold={mission.hold ?? 3} />}
      </div>
      {hint === mission.id && !isDone && (
        <p className="ch-hint">
          <Lightbulb className="ic is-s" aria-hidden />
          <span dangerouslySetInnerHTML={{ __html: mdInline(mission.hint) }} />
        </p>
      )}
      {isDone && (
        <p className="why">
          <b>Why it worked.</b> <span dangerouslySetInnerHTML={{ __html: mdInline(mission.debrief) }} />
        </p>
      )}
      <div className="row-b">
        {!playing && (
          <Button size="s" variant={isDone ? 'ghost' : 'default'} onClick={() => start(mission.id)}>
            {isDone ? <RotateCcw className="ic is-s" aria-hidden /> : <Play className="ic is-s" aria-hidden />}
            {isDone ? 'Play again' : 'Start this challenge'}
          </Button>
        )}
        {playing && !isDone && (
          <>
            <Button size="s" variant="ghost" onClick={() => start(mission.id)}>
              <RotateCcw className="ic is-s" aria-hidden />
              Restart
            </Button>
            <Button size="s" variant="ghost" pressed={hint === mission.id} onClick={() => setHint(hint === mission.id ? null : mission.id)}>
              <Lightbulb className="ic is-s" aria-hidden />
              {hint === mission.id ? 'Hide hint' : 'Hint'}
            </Button>
            <Button size="s" variant="quiet" onClick={stop}>
              <Square className="ic is-s" aria-hidden />
              Stop
            </Button>
          </>
        )}
      </div>
      {lab && (
        <button type="button" className="card ch-lab" onClick={() => setStep('build')}>
          <CodeXml className="ic" aria-hidden />
          <span>
            <b>Write it in code</b>
            <small>Optional: {lab.title}. Run the tests, then run your code in the live system.</small>
          </span>
          {labDone && <Chip kind="answer">Passed</Chip>}
          <ArrowRight className="ic is-s" aria-hidden />
        </button>
      )}
    </div>
  )
}

/** Live read-out for the challenge being played: how close the goal is, and the hold countdown. */
export function MissionProgress({ hold }: { hold: number }) {
  const m = useAppStore((s) => s.mission)
  if (!m) return null
  const met = m.progress >= 1
  const fill = m.done ? 1 : met ? Math.min(1, m.held / hold) : m.progress * 0.5
  return (
    <div className="settle" role="status">
      <span>{m.done ? 'Reached' : met ? 'Holding' : 'Not yet'}</span>
      <span className="bar-t" aria-hidden>
        <i style={{ width: `${(fill * 100).toFixed(0)}%` }} />
      </span>
      <span>{m.done ? 'Goal reached' : met ? `Goal met. Hold it for ${Math.max(0, hold - m.held).toFixed(1)} s` : 'Goal not met yet'}</span>
    </div>
  )
}
