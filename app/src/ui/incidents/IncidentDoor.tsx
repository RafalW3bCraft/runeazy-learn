import { lazy, Suspense, useState } from 'react'

import type { Lesson } from '@runeazy/learn-engine/types'

const OperatingDecision = lazy(() => import('./OperatingDecision'))
const IncidentLab = lazy(() => import('./IncidentLab'))
const titles = {
  'pg-inside-streaming-replication': 'Diagnose a lagging standby',
  quorums: 'Test a quorum deadline',
  'consistency-models': 'Route two session reads',
  'timeouts-retries-backoff': 'Budget a checkout retry',
  idempotency: 'Recover a pending charge',
  'circuit-breakers-bulkheads': 'Size the reviews bulkhead',
  'message-queues': 'Drain the order backlog',
  'kafka-partitions': 'Diagnose consumer lag',
  'safe-deploys': 'Roll back the checkout canary',
}
export type IncidentId = keyof typeof titles

export function IncidentDoor({ lesson }: { lesson: Lesson }) {
  const [activity, setActivity] = useState<'incident' | 'decision' | null>(null)
  const id = lesson.meta.id as IncidentId
  const hasIncident = Object.hasOwn(titles, id)
  return <>
    {hasIncident && <button type="button" className="btn" onClick={() => setActivity('incident')}>{titles[id]}</button>}
    {lesson.operatingCase && <button type="button" className="btn" onClick={() => setActivity('decision')}>Make an operating decision</button>}
    {activity && <Suspense fallback={<span role="status">Opening exercise…</span>}>
      {activity === 'incident' && hasIncident && <IncidentLab id={id} title={titles[id]} onClose={() => setActivity(null)} />}
      {activity === 'decision' && lesson.operatingCase && <OperatingDecision exercise={lesson.operatingCase} topic={lesson.meta.title} onClose={() => setActivity(null)} />}
    </Suspense>}
  </>
}
