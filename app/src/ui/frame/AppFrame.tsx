import { useRef } from 'react'
import { cls } from '@runeazy/learn-engine/lib/cls'
import { useAppStore } from '../../store/useAppStore'
import { Bar } from '../bar/Bar'
import { Lane } from '../lane/Lane'
import type { Screen } from '../screens/types'
import { StagePane } from './StagePane'
import { TitleBlock } from './TitleBlock'
import { useExplain } from '../explain/useExplain'
import { TeacherButton, TeacherGuide } from '../understand/Teacher'
import { CheckoutLink } from './CheckoutLink'
import { LESSON_CONTROLS } from './LessonSections'
import { useWalkReading } from './useWalkReading'

/**
 * The topic frame keeps the visual and its controls beside the reading and lesson navigation.
 */
export function AppFrame({ name, screen }: { name: string; screen: Screen }) {
  const { Margin, Strip, Caption } = screen
  const full = useAppStore(s => s.fullStage)
  const { showing } = useExplain()
  const showCaption = Caption && !showing
  const usesMessages = !showing && (name === 'idea' || name === 'examples' || name === 'real')
  const reading = useRef<HTMLElement>(null)
  useWalkReading(name, reading)
  return (
    <div className="frame topic-frame" data-kind={screen.kind} data-screen={name}>
      <Bar actions={!full && <TeacherButton />} />
      <Lane />
      {showCaption && <header className="topic-brief"><Caption /></header>}
      <StagePane screen={screen} externalCaption />
      <section className={cls('strip', screen.regions?.strip)} id={LESSON_CONTROLS} tabIndex={-1} inert={full} aria-label={screen.labels?.strip}>
        <Strip />
      </section>
      <div className="topic-reading">
        <aside ref={reading} className={cls('margin', screen.regions?.margin)} aria-label={screen.labels?.margin}>
          <Margin><TeacherGuide screen={name} /></Margin>
        </aside>
        <TitleBlock key={name} useNext={screen.useNext} usesMessages={usesMessages} captionVisible={showCaption} activityLink={<CheckoutLink screen={name} />} />
      </div>
    </div>
  )
}
