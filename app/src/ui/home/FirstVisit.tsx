import { BookOpen, FlaskConical } from 'lucide-react'
import type { CourseTopic } from '../../lib/course'
import type { RoadState } from '../../lib/home'
import { NextOnRoad } from './NextOnRoad'
import { RoadCard } from './RoadCard'

/**
 * "You" on a first visit (01 first): nothing to resume, so the two doors are explained with a sentence each, then the
 * road at 0 and its first topic with its doors. Next in the title block starts it.
 */
export function FirstVisit({ road, start }: { road: RoadState; start: CourseTopic | undefined }) {
  return (
    <>
      <section aria-label="Start here">
        <div className="y-h">
          Start here<span>every topic opens two ways</span>
        </div>
        <div className="doors-x">
          <div className="door-x">
            <BookOpen className="ic" aria-hidden />
            <b>Its name: Understand</b>
            <span>The idea plays on a live system, one message at a time, and each message says what it carries.</span>
          </div>
          <div className="door-x">
            <FlaskConical className="ic" aria-hidden />
            <b>The flask: Practise</b>
            <span>Guess what will happen, move a control, watch two numbers change, read why. Then a short quiz.</span>
          </div>
        </div>
      </section>
      <RoadCard road={road} />
      {start && <NextOnRoad topic={start} first />}
      <p className="game">
        <span>No account: your progress stays in this browser.</span>
      </p>
    </>
  )
}
