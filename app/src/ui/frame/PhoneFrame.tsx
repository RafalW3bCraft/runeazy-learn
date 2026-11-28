import { LayoutGrid } from 'lucide-react'
import { COURSE, courseTopic } from '../../lib/course'
import { useAppStore } from '../../store/useAppStore'
import { SearchField } from '../bar/SearchField'
import { BrandMark } from '../bar/Brand'
import type { Screen } from '../screens/types'
import { StagePane } from './StagePane'
import { useExplain } from '../explain/useExplain'
import { BottomGo } from './TitleBlock'
import { PhoneLane } from '../lane/PhoneLane'
import { cls } from '@runeazy/learn-engine/lib/cls'
import { useEffect, useRef, type FC, type ReactNode } from 'react'
import { useMoreBelow } from './useMoreBelow'
import { TeacherButton, TeacherGuide } from '../understand/Teacher'
import { CheckoutLink } from './CheckoutLink'
import { LESSON_CONTROLS, LESSON_READING, LessonSections } from './LessonSections'
import { getLesson } from '@runeazy/learn-content/lessons'
import { useWalkReading } from './useWalkReading'

/** The phone's top bar: all topics, the topic's number and name, search, level, progress (44 px targets). */
export function PhoneTop({ teacher }: { teacher?: boolean } = {}) {
  const id = useAppStore((s) => (s.home ? null : s.lessonId))
  const home = useAppStore((s) => s.home)
  const topic = courseTopic(id)
  return (
    <header className="ph-top p-top">
      <button type="button" className="ibtn t44" aria-label="All topics" onClick={() => useAppStore.getState().navigate({})}>
        {topic ? <LayoutGrid className="ic" aria-hidden /> : <BrandMark />}
      </button>
      {topic ? (
        <div className="topic-id">
          <b>{topic.title}</b>
        </div>
      ) : (
        <div className="topic-id">
          <b>{home ? 'Topics' : 'RunEazy'}</b>
        </div>
      )}
      <div className="tools">
        <SearchField compact />
        {teacher && <TeacherButton compact />}
      </div>
    </header>
  )
}

/**
 * The phone frame (below 600 px, DESIGN.md 2 phone): top bar, lane, words, the camera, parts,
 * controls, and the one Next at the foot. A screen without phone slots stacks its Margin then its Strip.
 */
export function PhoneFrame({ name, screen }: { name: string; screen: Screen }) {
  const p = screen.phone ?? {}
  const { Margin, Strip, Contents } = screen
  // Home on a phone (11): the top bar, then one scrolling column (you, then the contents), and the fixed Next.
  if (Contents && !screen.phone)
    return (
      <div className="ph is-home" data-kind={screen.kind} data-screen={name} style={{ gridTemplateRows: '48px minmax(0, 1fr) auto' }}>
        {p.Top ? <p.Top /> : <PhoneTop />}
        <main className="ph-words p-words" style={{ overflowY: 'auto' }} aria-label={`All ${COURSE.length} topics`}>
          <Margin />
          <Contents />
        </main>
        <BottomGo key={name} useNext={screen.useNext} then />
      </div>
    )
  return <PhoneStack screen={screen} name={name} Margin={Margin} Strip={Strip} />
}

/** The stacked frame of a topic's step; its words region fades at its foot while there is more to scroll to. */
function PhoneStack({ screen, name, Margin, Strip }: { screen: Screen; name: string; Margin: Screen['Margin']; Strip: FC }) {
  const p = screen.phone ?? {}
  const { Caption } = screen
  const full = useAppStore(s => s.fullStage)
  const { showing, found } = useExplain()
  const showCaption = Caption && !showing
  const sources = useAppStore(s => name === 'real' && Boolean(getLesson(s.lessonId)?.real?.sources.length))
  const body = useRef<HTMLDivElement>(null)
  useWalkReading(name, body)
  useEffect(() => { body.current?.scrollTo({ top: 0 }) }, [found?.key, showing])
  if (name === 'canvas') {
    return (
      <div className="ph is-frame" data-kind={screen.kind} data-screen={name}>
        {p.Top ? <p.Top /> : <PhoneTop />}
        {p.Lane ? <p.Lane /> : <PhoneLane />}
        <PhoneWordsRegion label={screen.labels?.margin}>{p.Words ? <p.Words /> : <Margin />}</PhoneWordsRegion>
        <div className="ph-run">{p.Run && <p.Run />}</div>
        <StagePane screen={screen} phone />
        <div className="ph-parts">{p.Parts && <p.Parts />}</div>
        <section className="ph-ctl p-ctl" aria-label={screen.labels?.strip}>{p.Controls ? <p.Controls /> : <Strip />}</section>
        <BottomGo useNext={screen.useNext} />
      </div>
    )
  }
  const Reading = showing ? Margin : p.Words ?? Margin
  const reading = (
    <section className="ph-words p-words" id={LESSON_READING} tabIndex={-1} aria-label={screen.labels?.margin}>
      <Reading><TeacherGuide screen={name} /></Reading>
    </section>
  )
  const taskFirst = name === 'try' || name === 'quiz'
  const usesMessages = !showing && (name === 'idea' || name === 'examples' || name === 'real')
  return (
    <div className={cls('ph is-frame phone-lesson', showing && 'is-diagram')} data-kind={screen.kind} data-screen={name}>
      {p.Top ? <p.Top /> : <PhoneTop teacher={!full} />}
      {p.Lane ? <p.Lane /> : <PhoneLane />}
      <div className="phone-lesson-body" ref={body}>
        <LessonSections screen={name} sources={sources} />
        {taskFirst && reading}
        {showCaption && <header className="topic-brief"><Caption /></header>}
        <StagePane screen={screen} phone externalCaption />
        {showing && !taskFirst && reading}
        <div className="ph-parts">{p.Parts && <p.Parts />}</div>
        <section className="ph-ctl p-ctl" id={LESSON_CONTROLS} tabIndex={-1} inert={full} aria-label={screen.labels?.strip}>
          {!showing && p.Run && <p.Run />}
          {showing || !p.Controls ? <Strip /> : <p.Controls />}
        </section>
        {!taskFirst && !showing && reading}
        <CheckoutLink screen={name} />
      </div>
      <BottomGo key={name} useNext={screen.useNext} lesson usesMessages={usesMessages} captionVisible={showCaption && !full} />
    </div>
  )
}

function PhoneWordsRegion({ label, children }: { label?: string; children: ReactNode }) {
  const words = useMoreBelow<HTMLElement>()
  return (
    <section ref={words.ref} className={cls('ph-words p-words', words.more && 'is-more')} aria-label={label}>
      {children}
    </section>
  )
}
