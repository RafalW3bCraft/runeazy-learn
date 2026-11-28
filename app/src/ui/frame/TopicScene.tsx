import { Scene } from '@runeazy/learn-engine/Scene'
import { SequenceView } from '../SequenceView'
import { useAppStore } from '../../store/useAppStore'
import { useTopic } from '../screens/shared/topic'

/**
 * The default drawing of a topic screen: the topic's <Scene>, mounted and keyed as the app always has (a new scene
 * for another topic, and for its real system), with the sequence view over it when the visitor asks for one.
 */
export function TopicScene() {
  const t = useTopic()
  const view = useAppStore((s) => s.stageView)
  if (!t) return null
  const { lesson, stage, walkthrough } = t
  return (
    <>
      <Scene key={stage === lesson ? lesson.meta.id : `${lesson.meta.id}:real`} lessonId={lesson.meta.id} config={stage.scene} walkthroughs={stage.walkthroughs} />
      {walkthrough && view === 'sequence' && <SequenceView lesson={stage} walkthrough={walkthrough} />}
    </>
  )
}
