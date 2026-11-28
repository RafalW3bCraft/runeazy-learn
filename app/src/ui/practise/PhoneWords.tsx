import type { PropsWithChildren } from 'react'
import { IncidentDoor } from '../incidents/IncidentDoor'
import { RecoveryLabDoor } from '../recovery/RecoveryLabDoor'
import { ArrowRight } from 'lucide-react'
import { STOP_OF } from '@runeazy/learn-engine/lib/loop'
import { getLab, RECOVERY_LESSON } from '@runeazy/learn-content/lessons/labs'
import { useAppStore } from '../../store/useAppStore'
import { Challenges, missionOn } from '../Challenges'
import { LabPanel } from '../LabPanel'
import { Balloon } from '../parts'
import { useMove, type Move } from './useMove'
import { useLatch, useTry } from './useTry'
import { useTryKeys } from './useTryKeys'
import { WatchChart } from './WatchChart'
import { SandboxPanel } from './SandboxPanel'
import { useExperimentReadings, type Watched } from './WatchItem'
import { ExperimentActivity } from './ExperimentLoop'

const NONE: string[] = []

/** A watched number on the phone: its key, name, was → now and a 30 s chart with the move and the time ends. */
function Mini({ letter, w, move }: { letter: 'A' | 'B'; w?: Watched; move?: Move }) {
  if (!w) return null
  const samples = w.samples.filter((s) => s.t >= w.end - 30)
  return (
    <div className="p-w">
      <Balloon state="on">{letter}</Balloon>
      <span className="name">{w.name}</span>
      <span className="delta">
        {w.was !== undefined && (
          <>
            <s>{w.was}</s>
            <ArrowRight className="ic" aria-label="to" />
          </>
        )}
        <b>{w.now}</b>
      </span>
      <WatchChart name={w.name} samples={samples} end={w.end} move={move ? { t: move.t, label: move.label } : undefined} percent={w.percent} phone />
    </div>
  )
}

/**
 * The phone's words (06, 18 phone): where you are, the task, the loop in one line, then what the stop needs: the
 * guesses, A and B with their charts, or the reason. The Sandbox: A and B; a challenge, its words.
 */
export function PhoneWords({ children }: PropsWithChildren) {
  const t = useTry()
  useLatch()
  useTryKeys(t)
  const move = useMove(t)
  const now = useAppStore(s => Math.floor(s.simTime))
  const [a, b] = useExperimentReadings(t, move)
  const active = useAppStore((s) => s.activeMission)
  const done = useAppStore((s) => (t ? (s.progress[t.lesson.meta.id]?.missions ?? NONE) : NONE))
  if (!t) return null
  const minis = (
    <div className="p-watch">
      <Mini letter="A" w={a} move={move} />
      <Mini letter="B" w={b} move={move} />
    </div>
  )
  const labs = (
    <>
      {t.lesson.meta.id === RECOVERY_LESSON && <RecoveryLabDoor />}
      <IncidentDoor key={t.lesson.meta.id} lesson={t.lesson} />
    </>
  )
  if (t.mode === 'lab') {
    const lab = getLab(t.lesson.meta.id)
    return lab ? <><LabPanel lessonId={t.lesson.meta.id} lab={lab}>{children}</LabPanel>{labs}</> : null
  }
  if (t.mode === 'sandbox')
    return <><SandboxPanel t={t}>{children}</SandboxPanel>{labs}</>
  if (t.mode === 'challenges') {
    const m = missionOn(t.lesson, t.challenge, active, done)
    return m ? (
      <>
        <p className="position">
          Try it<i>·</i>
          <b>
            Challenge {t.lesson.missions.indexOf(m) + 1} of {t.count}
          </b>
        </p>
        <Challenges lesson={t.lesson} mission={m}>{children}</Challenges>
        {labs}
      </>
    ) : null
  }
  const e = t.experiment
  if (!e) return null
  return (
    <>
      <p className="position">
        Experiment {t.index + 1} of {t.count}
        <i>·</i>
        <b>{STOP_OF[t.phase]}</b>
      </p>
      <ExperimentActivity t={t} watched={[a, b]} items={minis} move={move} now={now}>{children}</ExperimentActivity>
      {labs}
    </>
  )
}
