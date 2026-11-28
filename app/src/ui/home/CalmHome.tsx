import { ArrowRight, BookOpen, Building2, FlaskConical, Layers, RotateCcw } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { getLesson } from '@runeazy/learn-content/lessons'
import { COURSE, courseTopic, type CourseTopic } from '../../lib/course'
import { reviewOf, rowState, whenAgo } from '../../lib/home'
import { outline } from '../../lib/outline'
import { useAppStore } from '../../store/useAppStore'
import { CoreMeter } from '../lane/CoreMeter'
import { Seg } from '../parts/Seg'
import { ProgressSheet } from '../ProgressSheet'
import { Contents as TopicList } from './Contents'
import { practise, practiseHref, understand, understandHref } from './doors'
import { OffRoadLine } from './OffRoadLine'
import { goContinue } from './resume'
import { RealGrid } from './RealGrid'
import { StageThumb } from './ContinueCard'
import { useHome } from './useHome'
import { setBrowse, useBrowse, type Browse } from './useHomeView'

/**
 * Home, calm (the desk): one next step, the next few topics in the course, then all 48 topics (by part of a system, or
 * the real systems by company). Streak and points are a link on the next-topics row. N starts the one
 * next step, as the title block's Next did.
 */
export function CalmHome() {
  return (
    <div className="calm">
      <Hero />
      <RoadRow />
      <Topics />
    </div>
  )
}

/** N anywhere on home, outside a text field, does the hero's one action. */
function useNKey(go: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || (e.key !== 'n' && e.key !== 'N')) return
      const t = e.target as HTMLElement | null
      if (t && (t.closest('input, textarea, select, [contenteditable="true"]') || t.closest('[role="dialog"]'))) return
      go()
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [go])
}

/** The one next step: Continue where you were; on a first visit, Start here; else the road's next topic. */
function Hero() {
  const home = useHome()
  const { cont, first, start } = home
  const go = useMemo(() => {
    if (cont) return () => goContinue(cont)
    const t = (first ? start : home.next) ?? courseTopic(home.road.ids[0])!
    return () => understand(t.id)
  }, [cont, first, start, home.next, home.road.ids])
  useNKey(go)

  if (cont) {
    const lesson = getLesson(cont.id)!
    const p = home.progress[cont.id]
    const out = outline(lesson, p)
    const missed = reviewOf(lesson, p)
    const r = home.resume?.topic === cont.id ? home.resume : undefined
    const where = cont.position.slice(1).join(' · ')
    return (
      <section className="hm-hero" aria-labelledby="hm-title">
        <button type="button" className="hm-pic" aria-label={`Continue: ${cont.large}`} onClick={go}>
          <StageThumb lesson={lesson} />
        </button>
        <div className="hm-txt">
          <span className="eyebrow">Continue where you were{r ? ` · ${whenAgo(r.at, Date.now())}` : ''}</span>
          <h1 id="hm-title">{cont.title}</h1>
          <p className="hm-where">{where}</p>
          {cont.task && <p className="hm-task">{cont.task}</p>}
          <CoreMeter outline={out} />
          <div className="hm-go">
            <button type="button" className="btn is-l is-next" onClick={go}>
              <span>
                <small>
                  Next <kbd>N</kbd>
                </small>
                <span className="t">Continue</span>
              </span>
              <ArrowRight className="ic is-l" aria-hidden />
            </button>
            {missed.length > 0 && (
              <button type="button" className="btn is-l" onClick={() => useAppStore.getState().reviewQuiz(cont.id, missed[0])}>
                <RotateCcw className="ic" aria-hidden />
                Review {missed.length}
              </button>
            )}
          </div>
          {home.off && <OffRoadLine title={cont.title} next={home.next} />}
        </div>
      </section>
    )
  }

  const t = (first ? start : home.next) ?? courseTopic(home.road.ids[0])!
  return (
    <section className="hm-hero" aria-labelledby="hm-title">
      <button type="button" className="hm-pic" aria-label={`Start ${t.title}`} onClick={go}>
        <StageThumb lesson={t.lesson} />
      </button>
      <div className="hm-txt">
        <span className="eyebrow">{first ? 'Start here' : 'Next in the course'} · topic {t.number} of {COURSE.length}</span>
        <h1 id="hm-title">{t.title}</h1>
        <p className="hm-task">
          Every topic opens two ways. <BookOpen className="ic is-s" aria-hidden /> <b>Understand</b>: step through the idea alongside its diagram.{' '}
          <FlaskConical className="ic is-s" aria-hidden /> <b>Practise</b>: guess, change a control, watch the numbers, then a short quiz.
        </p>
        <div className="hm-go">
          <button type="button" className="btn is-l is-next" onClick={go}>
            <span>
              <small>
                Next <kbd>N</kbd>
              </small>
              <span className="t">Start {t.title}</span>
            </span>
            <ArrowRight className="ic is-l" aria-hidden />
          </button>
        </div>
        {first && <p className="hint">No account needed: your progress stays in this browser.</p>}
      </div>
    </section>
  )
}

/** Next in the course: the next three topics not done yet, how far along you are, and the streak sheet. */
function RoadRow() {
  const home = useHome()
  const [sheet, setSheet] = useState(false)
  const { road } = home
  const skip = home.cont?.id ?? (home.first ? home.start?.id : home.next?.id)
  const next = road.ids
    .filter((id) => id !== skip)
    .map((id) => courseTopic(id))
    .filter((t): t is CourseTopic => !!t && rowState(t.lesson, home.progress[t.id]) !== 'done')
    .slice(0, 3)
  return (
    <section className="road-row" aria-labelledby="road-t">
      <div className="sec-h">
        <h2 id="road-t">Next in the course</h2>
        <span className="hint">
          {road.done} of {road.total} topics done{road.started ? `, ${road.started} started` : ''}
        </span>
        <span className="sec-links">
          <button type="button" className="lnk" aria-haspopup="dialog" onClick={() => setSheet(true)}>
            Streak, points and badges
          </button>
        </span>
      </div>
      {next.length > 0 ? (
        <div className="road-cards">
          {next.map((t) => (
            <div key={t.id} className="road-c">
              <a className="road-cn" href={understandHref(t.id)} onClick={(e) => understand(t.id, e)} aria-label={`Understand ${t.title}`}>
                <span className="num">{t.number}</span>
                <span>
                  <b>{t.title}</b>
                  <small>{t.module}</small>
                </span>
              </a>
              <a className="road-cp" href={practiseHref(t.id)} onClick={(e) => practise(t.id, e)} aria-label={`Practise ${t.title}`} title="Practise">
                <FlaskConical className="ic" aria-hidden />
              </a>
            </div>
          ))}
        </div>
      ) : (
        <p className="hint">Every topic is done. Open any topic below to go over it again.</p>
      )}
      {sheet && <ProgressSheet onClose={() => setSheet(false)} />}
    </section>
  )
}

/** All 48 topics: by part of a system, or the real systems by company. */
function Topics() {
  const home = useHome()
  const browse = useBrowse()
  const { done, started } = home.counts
  return (
    <section className="topics" aria-labelledby="topics-t">
      <div className="sec-h">
        <h2 id="topics-t">All {COURSE.length} topics</h2>
        <span className="hint">
          {browse === 'parts' ? 'In the order a request meets them · ' : 'The real system each topic shows, by company · '}
          {done} done, {started} started
        </span>
        <span className="sec-ctl">
          <Seg<Browse>
            label="Group by"
            small
            value={browse}
            onChange={setBrowse}
            options={[
              { value: 'parts', label: (<><Layers className="ic is-s" aria-hidden />Part of a system</>) },
              { value: 'company', label: (<><Building2 className="ic is-s" aria-hidden />Company</>) },
            ]}
          />
        </span>
      </div>
      {browse === 'company' ? (
        <RealGrid progress={home.progress} />
      ) : (
        <div className="c-list">
          <TopicList />
        </div>
      )}
    </section>
  )
}
