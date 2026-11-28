import { useIsPhone } from '@runeazy/learn-engine/stage/useIsPhone'
import { ContinueCard } from './ContinueCard'
import { FirstVisit } from './FirstVisit'
import { GameLine } from './GameLine'
import { NextOnRoad } from './NextOnRoad'
import { NextLine, PointedCard } from './PointedCard'
import { PhoneHome } from './PhoneHome'
import { RoadCard } from './RoadCard'
import { useHome } from './useHome'
import { useBrowse, useHomeView } from './useHomeView'

/**
 * "You", the margin of home (01): Continue where you were (with the off-road line when it applies), your road, the
 * road's next topic, the streak line. On a first visit, FirstVisit instead. On the Map, the card of the topic pointed at
 * comes first. On a phone the whole home is one column.
 */
export function YouColumn() {
  const phone = useIsPhone()
  const home = useHome()
  const pointed = useHomeView((s) => (s.map ? s.pointed : null))
  const real = useBrowse() === 'company'
  if (phone) return <PhoneHome />
  // On the Map, the topic pointed at has its card first; Continue stays in the title block under it.
  if (pointed)
    return (
      <>
        <PointedCard key={pointed} id={pointed} real={real} />
        <RoadCard road={home.road} />
        <NextLine />
        <GameLine />
      </>
    )
  if (home.first) return <FirstVisit road={home.road} start={home.start} />
  return (
    <>
      {home.cont ? (
        <ContinueCard cont={home.cont} />
      ) : (
        <section aria-label="Continue where you were">
          <div className="y-h">Continue where you were</div>
          <p className="hint">Nothing open to go back to. Next starts the next topic in the course.</p>
        </section>
      )}
      <RoadCard road={home.road} />
      {home.next && <NextOnRoad topic={home.next} />}
      <GameLine />
    </>
  )
}
