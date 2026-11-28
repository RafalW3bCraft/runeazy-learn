import { Signpost } from 'lucide-react'
import type { CourseTopic } from '../../lib/course'
import { offRoadLine } from '../../lib/home'

/**
 * The off-road line (DESIGN.md 3): Continue resumes a topic that is not on the visitor's road, and the line says so
 * and where the road goes on. `short` is the phone's wording.
 */
export function OffRoadLine({ title, next, short }: { title: string; next: CourseTopic | undefined; short?: boolean }) {
  const line = offRoadLine(title, next, short)
  return (
    <p className="offroad">
      <Signpost className="ic is-s" aria-hidden />
      <span>
        {line.lead} <b>{line.bold}</b>
      </span>
    </p>
  )
}
