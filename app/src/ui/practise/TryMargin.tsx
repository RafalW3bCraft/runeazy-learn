import type { PropsWithChildren } from 'react'
import { IncidentDoor } from '../incidents/IncidentDoor'
import { RecoveryLabDoor } from '../recovery/RecoveryLabDoor'
import { getLab, RECOVERY_LESSON } from '@runeazy/learn-content/lessons/labs'
import { useAppStore } from '../../store/useAppStore'
import { Challenges, missionOn } from '../Challenges'
import { LabPanel } from '../LabPanel'
import { ExperimentLoop } from './ExperimentLoop'
import { PartSlip } from './PartSlip'
import { SandboxPanel } from './SandboxPanel'
import { useLatch, useTry } from './useTry'
import { useTryKeys } from './useTryKeys'

const NONE: string[] = []

/**
 * Try it shows the selected experiment, the Sandbox, a challenge
 * or the code lab. A selected part opens its details below.
 */
export function TryMargin({ children }: PropsWithChildren) {
  const t = useTry()
  useLatch()
  useTryKeys(t)
  const active = useAppStore((s) => s.activeMission)
  const done = useAppStore((s) => (t ? (s.progress[t.lesson.meta.id]?.missions ?? NONE) : NONE))
  if (!t) return null
  const lab = getLab(t.lesson.meta.id)
  const on = missionOn(t.lesson, t.challenge, active, done)
  return (
    <div className={t.mode === 'sandbox' ? 'margin-pro try-m' : 'try-m'}>
      {t.mode === 'lab' && lab ? (
        <LabPanel lessonId={t.lesson.meta.id} lab={lab}>{children}</LabPanel>
      ) : t.mode === 'sandbox' ? (
        <SandboxPanel t={t}>{children}</SandboxPanel>
      ) : t.mode === 'challenges' && on ? (
        <Challenges lesson={t.lesson} mission={on}>{children}</Challenges>
      ) : (
        <ExperimentLoop t={t}>{children}</ExperimentLoop>
      )}
      <PartSlip lesson={t.lesson} />
      {t.lesson.meta.id === RECOVERY_LESSON && <RecoveryLabDoor />}
      <IncidentDoor key={t.lesson.meta.id} lesson={t.lesson} />
    </div>
  )
}
