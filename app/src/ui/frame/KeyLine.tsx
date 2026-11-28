import { useLayoutEffect, useRef, useState, type FC, type ReactNode } from 'react'
import { cls } from '@runeazy/learn-engine/lib/cls'
import { getLesson } from '@runeazy/learn-content/lessons'
import { useAppStore } from '../../store/useAppStore'
import { useExplain } from '../explain/useExplain'
import { KeyItem, kindOfColour } from '@runeazy/learn-engine/stage/KeyItem'
import { SceneModeSeg } from './SceneModeSeg'
import { ViewControls } from './ViewControls'

/** The five kinds of message by their own names, where a topic names none (DESIGN.md 5). */
const KINDS = [
  { kind: 'request', label: 'Request' },
  { kind: 'answer', label: 'Answer' },
  { kind: 'slow', label: 'Slow path' },
  { kind: 'background', label: 'Background work' },
  { kind: 'failed', label: 'Failed' },
] as const

/**
 * The five kinds, always all five, each under the name the topic gives it (its legend in scene.json: the first
 * legend item of that kind), else the kind's own name (DESIGN.md 5). Pure, for the tests.
 */
export function keyItems(legend: readonly { label: string; color: string }[] | undefined, lessonId?: string): { kind: (typeof KINDS)[number]['kind']; label: string }[] {
  return KINDS.map((k) => ({
    kind: k.kind,
    label: legend?.find((l) => kindOfColour(l.color) === k.kind)?.label ?? (k.kind === 'failed' && lessonId ? FAILED_NAME[lessonId] : undefined) ?? k.label,
  }))
}

/**
 * The failed kind's name for a system whose legend names the other kinds but not that one (DESIGN.md 3: each topic
 * names the message kinds for its system; Caching's failed message is a read that never comes back).
 */
export const FAILED_NAME: Record<string, string> = { caching: 'Failed read' }

/** The key of live steps: all five kinds, by the topic's own names where it has them. */
export function TopicKey() {
  const lessonId = useAppStore((s) => s.lessonId)
  const legend = getLesson(lessonId)?.scene.sim?.legend
  return keyItems(legend, lessonId ?? undefined).map((k) => <KeyItem key={k.kind} kind={k.kind} label={k.label} />)
}

/** The key of narrated steps (Idea, Examples, Real system): the five kinds by their own names, as 02 and 15 draw it. */
export function KindKey() {
  return KINDS.map((k) => <KeyItem key={k.kind} kind={k.kind} label={k.label} />)
}

/** Whether the key, drawn in full, is wider than the room the key line leaves it beside the view controls. */
export const keyCompact = (full: number, room: number) => full > room + 0.5

/**
 * The key line at the foot of the stage: the key, 3D or Sequence when asked for, and the view controls. The view
 * controls keep a fixed column at the right end (DESIGN.md 4: zoom, Fit, full screen, never pushed out); the key takes
 * what is left. When a topic's names are too long for that room, the key folds to its five shapes (each named in its
 * tooltip) and a Key button opens the names, as the phone's Key does.
 */
export function KeyLine({ Key = TopicKey, sequence, actions }: { Key?: FC; sequence?: boolean; actions?: ReactNode }) {
  const { diagramOnly } = useExplain()
  const inSequence = useAppStore((s) => s.stageView === 'sequence') && sequence
  const room = useRef<HTMLDivElement>(null)
  const measure = useRef<HTMLDivElement>(null)
  const [compact, setCompact] = useState(false)
  useLayoutEffect(() => {
    const box = room.current
    const full = measure.current
    if (!box || !full) return
    const check = () => setCompact(keyCompact(full.scrollWidth, box.clientWidth))
    check()
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(check) : undefined
    ro?.observe(box)
    ro?.observe(full)
    return () => ro?.disconnect()
  }, [Key])
  return (
    <>
      <div className={cls('keys', compact && 'is-compact')} ref={room}>
        <div className="keys-in">
          <Key />
        </div>
        <div className="keys-measure" ref={measure} aria-hidden>
          <Key />
        </div>
        {compact && (
          <details className="key-more">
            <summary className="btn is-s is-quiet">Key</summary>
            <div className="key-pop" role="group" aria-label="Key">
              <Key />
            </div>
          </details>
        )}
      </div>
      <div className="view" role="group" aria-label="View">
        {sequence && !diagramOnly && <SceneModeSeg />}
        {actions}
        <ViewControls camera={!diagramOnly && !inSequence} />
      </div>
    </>
  )
}
