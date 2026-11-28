import { BookOpen, Building2, FlaskConical } from 'lucide-react'
import { COURSE, courseTopic } from '../../lib/course'
import { neighbours, refOf } from '../../lib/floorPlan'
import { coreCells, practiseWords, rowState, understandWords } from '../../lib/home'
import { LEVEL_NAME } from '../../lib/levels'
import { realSystem } from '../../lib/realWorld'
import { levelRoad } from '@runeazy/learn-content/lessons/roadmaps'
import { LevelBars } from '../bar/LevelPicker'
import { StageThumb } from './ContinueCard'
import { practise, practiseHref, realHref, realStep, understand, understandHref } from './doors'
import { CoreDashes, coreWords } from './TopicRow'
import { useHome } from './useHome'

/**
 * The card of the topic pointed at on the Map, at the top of the You column: its grid reference,
 * room and number, its name and what it is, a picture of the live system it is practised on, its progress, where it
 * is on your road, what it builds on and leads to, its real system, and its two doors.
 */
export function PointedCard({ id, real }: { id: string; real?: boolean }) {
  const home = useHome()
  const t = courseTopic(id)
  if (!t) return null
  const lesson = t.lesson
  const p = home.progress[id]
  const state = rowState(lesson, p)
  const cells = coreCells(lesson, p)
  const sys = realSystem(id)
  const mine = levelRoad(home.level)
  const module = mine.modules.findIndex((m) => m.ids.includes(id))
  const rel = neighbours(id)
  const before = courseTopic(rel.before)
  const after = courseTopic(rel.after)
  return (
    <section className="pt-card" aria-live="polite" aria-label={`You are pointing at ${t.title}`}>
      <div className="pt-where">
        <span className="pt-ref">{refOf(id)}</span>
        <span>{t.module}</span>
        <span aria-hidden>·</span>
        <span>
          {t.number} of {COURSE.length}
        </span>
        <span className="pt-you">You are pointing at</span>
      </div>
      <p className="pt-t">{real && sys ? `${sys.company}: ${sys.system}` : t.title}</p>
      <p className="pt-d">{real && sys ? sys.headline : lesson.meta.summary}</p>
      <div className="pt-pic" aria-hidden>
        <StageThumb lesson={lesson} />
        <span className="pt-tl">The live system you will practise on</span>
      </div>
      <div className="pt-meta">
        <span>
          {state === 'done' ? (
            <>
              <CoreDashes cells={cells} />
              <span>
                <b>Done</b>: {coreWords(cells).toLowerCase()}
              </span>
            </>
          ) : state === 'started' ? (
            <>
              <CoreDashes cells={cells} />
              <span>
                <b>Started</b>: {coreWords(cells).toLowerCase()}
              </span>
            </>
          ) : (
            <>
              <CoreDashes cells={cells} />
              <span>Not started</span>
            </>
          )}
        </span>
        <span>
          <LevelBars level={home.level} />
          <span>{module >= 0 ? `On your road, module ${module + 1}: ${mine.modules[module].name}` : `Not on your road (${LEVEL_NAME[home.level]})`}</span>
        </span>
        {(before || after) && (
          <span className="pt-rel">
            <span className="pt-ring" aria-hidden />
            <span>
              {before && (
                <>
                  Builds on <b>{before.title}</b>
                </>
              )}
              {before && after && '; '}
              {after && (
                <>
                  {before ? 'leads to' : 'Leads to'} <b>{after.title}</b>
                </>
              )}
            </span>
          </span>
        )}
        {sys && (
          <span>
            <Building2 className="ic is-s" aria-hidden />
            <span>
              Real system:{' '}
              <a className="lnk" href={realHref(id)} onClick={(e) => realStep(id, e)}>
                <b>{sys.company}</b>, {sys.system}
              </a>
            </span>
          </span>
        )}
      </div>
      <div className="doors">
        <a className="btn" href={understandHref(id)} onClick={(e) => understand(id, e)} aria-label={`Understand ${t.title}: ${understandWords(lesson)}`}>
          <span>
            <b>Understand</b>
            <small>{understandWords(lesson)}</small>
          </span>
          <BookOpen className="ic is-s" aria-hidden />
        </a>
        <a className="btn" href={practiseHref(id)} onClick={(e) => practise(id, e)} aria-label={`Practise ${t.title}: ${practiseWords(lesson)}`}>
          <span>
            <b>Practise</b>
            <small>{practiseWords(lesson)}</small>
          </span>
          <FlaskConical className="ic is-s" aria-hidden />
        </a>
      </div>
    </section>
  )
}

/** The road's next topic in one line, with its grid reference: under the pointed card, where the full card was. */
export function NextLine() {
  const home = useHome()
  const next = home.next
  if (!next) return null
  return (
    <section className="y-next" aria-label="Next on your road">
      <span className="pt-ref">{refOf(next.id)}</span>
      <span>
        Next on your road: <b>{next.title}</b>
      </span>
      <a className="lnk" href={understandHref(next.id)} onClick={(e) => understand(next.id, e)}>
        Open
      </a>
    </section>
  )
}
