import { FlaskConical } from 'lucide-react'
import { useMemo } from 'react'
import { getLesson } from '@runeazy/learn-content/lessons'
import { outline } from '../../lib/outline'
import { useAppStore } from '../../store/useAppStore'
import { PositionLine } from '../frame/TitleBlock'
import { CoreMeter } from '../lane/CoreMeter'
import { LoopStop } from '../parts/LoopStop'
import { Seg } from '../parts/Seg'
import { Contents } from './Contents'
import { NextOnRoad } from './NextOnRoad'
import { OffRoadLine } from './OffRoadLine'
import { RoadCard } from './RoadCard'
import { useHome } from './useHome'
import { setBrowse, useBrowse, type Browse } from './useHomeView'

/**
 * The phone home (11): one scrolling column under the top bar. Continue (position, task, the loop, core, the short
 * off-road line), your road, Browse by (the Map is the desk's; the phone keeps the List), a line on the two doors, then the contents with
 * 44 px rows and 44 px flasks. The fixed Next is the frame's.
 */
export function PhoneHome() {
  const home = useHome()
  const browse = useBrowse()
  const cont = home.cont
  const lesson = getLesson(cont?.id ?? null)
  const p = useAppStore((s) => (cont ? s.progress[cont.id] : undefined))
  const out = useMemo(() => (lesson ? outline(lesson, p) : undefined), [lesson, p])
  const roadNext = home.next ? `next: ${home.next.number}, ${home.next.title}` : 'every topic is done'
  return (
    <div className="ph-home-col">
      {cont && out ? (
        <section className="ph-cont" aria-label="Continue where you were">
          <PositionLine parts={cont.position} />
          {cont.task && <p className="cont-t">{cont.task}</p>}
          {cont.stop && <LoopStop here={cont.stop} />}
          <CoreMeter outline={out} />
          {home.off && <OffRoadLine title={cont.title} next={home.next} short />}
        </section>
      ) : (
        home.start && <NextOnRoad topic={home.start} first />
      )}
      <div className="ph-road">
        <RoadCard road={home.road} short={roadNext} />
      </div>
      <div className="ph-browse">
        <Seg<Browse>
          label="Browse by"
          value={browse}
          onChange={setBrowse}
          options={[
            { value: 'parts', label: 'By part', title: 'By part of a system' },
            { value: 'company', label: 'By company' },
          ]}
        />
      </div>
      <p className="ph-legend">
        <span>Tap a name to understand it</span>
        <span>
          <FlaskConical className="ic is-s" aria-hidden /> to practise it
        </span>
      </p>
      <div className="ph-list" role="region" aria-label={browse === 'company' ? 'Real systems by company' : 'All topics'}>
        <Contents phone />
      </div>
    </div>
  )
}
