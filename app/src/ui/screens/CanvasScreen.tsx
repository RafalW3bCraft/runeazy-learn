import { Image, Link2, Move, MousePointerClick, Plus, Redo2, Undo2 } from 'lucide-react'
import { lazy, Suspense } from 'react'
import { designCount, PRACTICE, PRACTICE_ORDER, practiceStep } from '../../lib/design'
import { doStep } from '../design/PracticeFooter'
import { useAppStore } from '../../store/useAppStore'
import { useCanvas } from '../design/canvasStore'
import { CanvasPanel } from '../design/CanvasPanel'
import { CanvasToolbar, fromWords } from '../design/CanvasToolbar'
import { PartsPalette, ToolSeg } from '../design/PartsPalette'
import { copyLink, savePicture } from '../design/exports'
import { Balloon } from '@runeazy/learn-engine/parts/Balloon'
import { cls } from '@runeazy/learn-engine/lib/cls'
import { KeyCap } from '../parts/KeyCap'
import type { NextSpec, Screen } from './types'

/** The canvas's 3D is only fetched when it is opened. */
const CanvasStage = lazy(() => import('../design/CanvasStage'))

function Stage() {
  return (
    <Suspense fallback={null}>
      <CanvasStage />
    </Suspense>
  )
}

/** The key line of the canvas: how to work the floor, in words. */
function Key() {
  return (
    <>
      <span className="key">
        <MousePointerClick className="ic is-s" aria-hidden />
        Click a part to select it
      </span>
      <span className="key">
        <Move className="ic is-s" aria-hidden />
        Drag to move
      </span>
      <span className="key">
        <KeyCap>L</KeyCap> link two parts
      </span>
    </>
  )
}

/** The phone's lane: the canvas's toolbar in icons (44 px): Undo, Redo, New design, a picture, a link. */
function PhoneTools() {
  const canUndo = useCanvas((s) => s.past.length > 0)
  const canRedo = useCanvas((s) => s.future.length > 0)
  const c = useCanvas.getState
  const tools = [
    { label: 'Undo', Icon: Undo2, on: () => c().undo(), off: !canUndo },
    { label: 'Redo', Icon: Redo2, on: () => c().redo(), off: !canRedo },
    { label: 'New design', Icon: Plus, on: () => c().startNew() },
    { label: 'Save a picture', Icon: Image, on: savePicture },
    { label: 'Copy a link to this design', Icon: Link2, on: () => void copyLink() },
  ]
  return (
    <nav className="ph-lane p-lane design-ph-tools" aria-label="The design">
      {tools.map(({ label, Icon, on, off }) => (
        <button key={label} type="button" className="ibtn t44" aria-label={label} title={label} disabled={off} onClick={on}>
          <Icon className="ic" aria-hidden />
        </button>
      ))}
    </nav>
  )
}

/** The phone's run band: the flag line's words and the tool. */
function PhoneRun() {
  const count = useCanvas((s) => designCount(s.design))
  return (
    <div className="design-ph-run">
      <span>
        {count}
      </span>
      <ToolSeg />
    </div>
  )
}

/** The phone's parts: the balloons' parts by number, each a button that selects it. */
function PhoneParts() {
  const parts = useCanvas((s) => s.design.parts)
  const selected = useCanvas((s) => s.selected)
  return (
    <ul className="p-parts design-ph-parts">
      {parts.map((p, i) => (
        <li key={p.id} className={cls(selected === p.id && 'is-talk')}>
          <button type="button" onClick={() => useCanvas.getState().pick(p.id)} aria-pressed={selected === p.id}>
            <Balloon state={selected === p.id ? 'done' : 'plain'}>{i + 1}</Balloon>
            {p.name}
          </button>
        </li>
      ))}
    </ul>
  )
}

/** Back goes to where the design was started from (the Sandbox of its topic). A design of your own has no back: Topics is in the top bar. */
function back(): NextSpec['back'] {
  const from = useCanvas.getState().design.from
  const words = fromWords(from)
  const s = useAppStore.getState
  if (!from || !words) return undefined
  return {
    label: 'Back',
    icon: 'back',
    onClick: () => {
      if (from.step === 'sandbox') {
        s().navigate({ lessonId: from.lessonId, path: 'try' })
        s().openSandbox()
      } else s().navigate({ lessonId: from.lessonId, path: from.step as never })
    },
  }
}

/**
 * The phone's Next on the canvas (the desktop shows design/PracticeFooter): a guide through a practice design (lib/design.ts practiceStep), not a run. The
 * canvas is for brainstorming and interview practice; a topic's Try it is where systems run.
 */
function useNext(): NextSpec {
  const step = useCanvas((s) => practiceStep(s.design))
  useCanvas((s) => s.design.from)
  const now = PRACTICE[step]
  const after = PRACTICE_ORDER[PRACTICE_ORDER.indexOf(step) + 1]
  return {
    // No position line: the design's name is in one place only, the toolbar.
    position: [],
    back: back(),
    next: step === 'talk' ? { small: 'Step 4 of 4: Talk it through', large: now.large, waiting: true } : { small: `Step ${now.n} of 4: ${now.small}`, large: now.large, onClick: () => doStep(step) },
    then: after ? { lead: `${PRACTICE[after].small}:`, rest: PRACTICE[after].large } : undefined,
  }
}

const CanvasScreen: Screen = {
  kind: 'live',
  Lane: CanvasToolbar,
  Stage,
  Key,
  Margin: CanvasPanel,
  Strip: PartsPalette,
  useNext,
  phone: { Lane: PhoneTools, Run: PhoneRun, Parts: PhoneParts },
  regions: { stage: 'is-canvas', strip: 'is-palette' },
  labels: { stage: 'Your design', margin: 'Requirements and estimates', strip: 'Parts and links' },
}
export default CanvasScreen
