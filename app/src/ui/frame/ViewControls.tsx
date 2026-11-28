import { Expand, Minus, Plus, Shrink, LocateFixed } from 'lucide-react'
import { cameraBridge } from '@runeazy/learn-engine/cameraBridge'
import { IconButton } from '../parts/IconButton'
import { Button } from '../parts/Button'
import { useAppStore } from '../../store/useAppStore'

/**
 * The right end of the key line: zoom out, the zoom percentage, zoom in, Fit (a target and its word) and full
 * screen. A zoom the visitor asks for is theirs: in a scene the camera stops following the story.
 */
export function ViewControls({ camera, zoom = true }: { camera: boolean; zoom?: boolean }) {
  const full = useAppStore((s) => s.fullStage)
  const setFull = useAppStore((s) => s.setFullStage)
  const own = () => {
    const s = useAppStore.getState()
    if (s.mode === 'walkthrough') s.setAutoFocus(false)
  }
  return (
    <>
      {camera && zoom && (
        <>
          <IconButton label="Zoom out" title="Zoom out (-)" onClick={() => (own(), cameraBridge.zoomBy(1 / 1.3))}>
            <Minus className="ic is-s" aria-hidden />
          </IconButton>
          <span className="num zoom" title="Zoom">
            <span className="z-a" ref={(el) => void (cameraBridge.readout = el)}>
              100%
            </span>
          </span>
          <IconButton label="Zoom in" title="Zoom in (+)" onClick={() => (own(), cameraBridge.zoomBy(1.3))}>
            <Plus className="ic is-s" aria-hidden />
          </IconButton>
        </>
      )}
      {camera && (
        <Button size="s" variant="quiet" aria-label="Fit the system to the stage (0)" title="Fit the system to the stage (0)" onClick={() => (own(), cameraBridge.fitAll())}>
          <LocateFixed className="ic is-s" aria-hidden />
          Fit
        </Button>
      )}
      <IconButton label={full ? 'Leave full screen (Esc)' : 'Full screen (F)'} onClick={() => setFull(!full)} aria-pressed={full}>
        {full ? <Shrink className="ic is-s" aria-hidden /> : <Expand className="ic is-s" aria-hidden />}
      </IconButton>
    </>
  )
}
