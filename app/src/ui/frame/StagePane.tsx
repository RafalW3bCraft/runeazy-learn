import { useEffect, useRef } from 'react'
import { cls } from '@runeazy/learn-engine/lib/cls'
import { useAppStore } from '../../store/useAppStore'
import { useStageRegion } from '../useStageRegion'
import type { Screen } from '../screens/types'
import { KeyLine, KindKey } from './KeyLine'
import { TopicScene } from './TopicScene'
import { registerFrameEl } from '@runeazy/learn-engine/stage/useFrameRects'
import { useExplain } from '../explain/useExplain'
import { TeacherButton } from '../understand/Teacher'
import { ExplainBoard } from '../explain/ExplainBoard'
import { SceneModeSeg } from './SceneModeSeg'
import { ViewControls } from './ViewControls'
import { LESSON_STAGE } from './LessonSections'

const registerKeyLine = (el: HTMLDivElement | null) => registerFrameEl('key', el)

/**
 * The stage (main.stage): the caption sits above the canvas in the lesson and overlays it when expanded.
 * The key line lies along its foot. The camera rectangle (div.stage-cam) is registered as
 * the stage region, so the 3D is framed inside it and nothing of the frame lies over it (DESIGN.md 2).
 */
export function StagePane({ screen, phone, externalCaption }: { screen: Screen; phone?: boolean; externalCaption?: boolean }) {
  const cam = useRef<HTMLDivElement>(null)
  const stage = useRef<HTMLElement>(null)
  const { found, showing, diagramOnly } = useExplain()
  const diagram = showing ? found : undefined
  const full = useAppStore((s) => s.fullStage)
  const Simulator = screen.phone?.Run
  const expandedActions = full && externalCaption && (
    <>
      <TeacherButton compact={phone} />
      {Simulator && <details className="stage-sim-menu">
        <summary className="btn is-s">Simulator</summary>
        <Simulator />
      </details>}
    </>
  )
  const sequence = useAppStore((s) => s.stageView === 'sequence') && screen.sequence
  useStageRegion(cam)
  useEffect(() => {
    registerFrameEl('stage', stage.current)
    registerFrameEl('camera', cam.current)
    return () => {
      registerFrameEl('stage', null)
      registerFrameEl('camera', null)
    }
  }, [])
  const { Stage = TopicScene, Caption } = screen
  return (
    <main className={cls('stage', screen.regions?.stage, full && 'is-full')} ref={stage} id={externalCaption ? LESSON_STAGE : undefined} tabIndex={externalCaption ? -1 : undefined} aria-label={screen.labels?.stage ?? 'The system'}>
      <div className="stage-canvas stage-view">
        {diagram ? (
          <ExplainBoard explainer={diagram.explainer} ideaKey={diagram.key} tools={(
            <div className="view" role="group" aria-label="View">
              {!diagramOnly && <SceneModeSeg />}
              {expandedActions}
              <ViewControls camera={false} />
            </div>
          )} />
        ) : <Stage />}
      </div>
      {!phone && !diagram && Caption && (!externalCaption || full) && <div className="cap"><Caption /></div>}
      <div className="stage-cam" ref={cam} aria-hidden />
      {phone && externalCaption && !diagram && (
        <div className="phone-visual-tools view" role="group" aria-label="Diagram view">
          {screen.sequence && <SceneModeSeg />}
          {expandedActions}
          <ViewControls camera={!sequence} zoom={full || !screen.sequence} />
        </div>
      )}
      {!phone && !diagram && (
        <div className="keyline" ref={registerKeyLine}>
          <KeyLine Key={screen.Key ?? (screen.kind === 'narrated' ? KindKey : undefined)} sequence={screen.sequence} actions={expandedActions} />
        </div>
      )}
    </main>
  )
}
