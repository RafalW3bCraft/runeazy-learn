import { useMemo } from 'react'
import { courseTopic, COURSE } from '../../lib/course'
import { continueOf, courseCounts, courseRoad, isOffRoad, nextOnRoad } from '../../lib/home'
import { lastAddress } from '../../lib/route'
import { useAppStore } from '../../store/useAppStore'
import { useResume } from './resume'

/**
 * Everything the home page shows about the visitor, worked out once per change of what it depends on: Continue,
 * the road and how far along it is, the road's next topic, the off-road line, the counts, and whether this is a
 * first visit (nothing to resume and nothing started).
 */
export function useHome() {
  const progress = useAppStore((s) => s.progress)
  const level = useAppStore((s) => s.level)
  const address = useAppStore(lastAddress)
  const resume = useResume((s) => s.resume)
  return useMemo(() => {
    const cont = continueOf(address, progress, resume)
    const road = courseRoad(progress)
    const counts = courseCounts(progress)
    const nextId = nextOnRoad(road, cont?.id)
    const next = courseTopic(nextId)
    const off = cont ? isOffRoad(cont.id, road) : false
    const first = !cont && counts.done + counts.started === 0
    // The row that is "where you are": the Continue topic. On a first visit, the road's first topic is "start here".
    const start = first ? courseTopic(road.ids[0]) ?? COURSE[0] : undefined
    return { progress, level, cont, road, counts, next, off, first, start, resume }
  }, [address, progress, level, resume])
}
